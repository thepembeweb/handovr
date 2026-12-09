import {
  analyzeTurnResultSchema,
  applyTurnChangesInputSchema,
  conversationTurnSchema,
  consentRecordSchema,
  discoveryStateSchema,
  domainIdSchema,
  interviewSchema,
  knowledgeClaimSchema,
  knowledgeGapSchema,
  potentialContradictionSchema,
  projectSchema,
  timestampSchema,
  type ApplyTurnChangesInput,
  type ConversationTurn,
  type DiscoveryState,
  type KnowledgeClaim,
  type KnowledgeGap,
  type PotentialContradiction,
  type Project,
} from "@handovr/contracts";
import { z } from "zod";
import { calculateCoverage, DiscoveryDomainError } from "./coverage.js";
import { validateClaimEvidence, validateSourceTurns } from "./evidence.js";
import { assertInterviewDiscoveryAllowed } from "./lifecycle.js";

type Interview = z.infer<typeof interviewSchema>;

export interface AuthoritativeTurnContext {
  project: Project;
  interview: Interview;
  currentTurnId: string;
  idempotencyKey: string;
  turns: readonly ConversationTurn[];
  claims: readonly KnowledgeClaim[];
  gaps: readonly KnowledgeGap[];
  contradictions: readonly PotentialContradiction[];
  discovery: DiscoveryState;
}

export interface TurnPreparationDependencies {
  now(): string;
  generateId(prefix: "claim" | "gap" | "contradiction"): string;
}

export interface TurnApplicationData {
  input: ApplyTurnChangesInput;
  expectedDiscoveryRevision: number;
  expectedClaimRevisions: { id: string; revision: number }[];
  expectedGapRevisions: { id: string; revision: number }[];
  expectedContradictions: PotentialContradiction[];
  expectedTurns: ConversationTurn[];
  expectedConsentRecord: z.infer<typeof consentRecordSchema>;
  uncommittedConfirmations: string[];
}

const issuer = Object.freeze({});

class IssuedTurnApplication {
  #data: TurnApplicationData;

  constructor(key: object, data: TurnApplicationData) {
    if (key !== issuer)
      throw new Error("Turn application was not issued by the domain");
    this.#data = structuredClone(data);
    Object.freeze(this);
  }
  read(): TurnApplicationData {
    return structuredClone(this.#data);
  }
}
Object.freeze(IssuedTurnApplication.prototype);
Object.freeze(IssuedTurnApplication);

export type ValidatedTurnApplication = IssuedTurnApplication;

function validateDiscoveryEvidence(
  scope: { projectId: string; interviewId: string },
  ids: readonly string[],
  turns: readonly ConversationTurn[],
  consentedAt: string,
): void {
  validateSourceTurns(scope, ids, turns);
  const consentTime = Date.parse(consentedAt);
  if (!Number.isFinite(consentTime))
    throw new Error("Invalid consent timestamp");
  for (const id of ids) {
    const turn = turns.find((candidate) => candidate.id === id);
    const turnTime = turn ? Date.parse(turn.timestamp) : Number.NaN;
    if (!Number.isFinite(turnTime))
      throw new Error("Invalid discovery evidence timestamp");
    if (turnTime < consentTime)
      throw new Error("Discovery evidence predates consent");
  }
}

function validateAssessmentEvidenceTiming(
  scope: { projectId: string; interviewId: string },
  assessments: DiscoveryState["assessments"],
  turns: readonly ConversationTurn[],
  consentedAt: string,
): void {
  for (const assessment of assessments) {
    if (assessment.evidenceTurnIds.length > 0)
      validateDiscoveryEvidence(
        scope,
        assessment.evidenceTurnIds,
        turns,
        consentedAt,
      );
  }
}

export function readValidatedTurnApplication(
  command: ValidatedTurnApplication,
): TurnApplicationData {
  if (!(command instanceof IssuedTurnApplication))
    throw new Error("Turn application was not issued by the domain");
  return IssuedTurnApplication.prototype.read.call(command);
}

export function validateTurnApplicationPreconditions(
  command: ValidatedTurnApplication,
  current: AuthoritativeTurnContext,
): void {
  const data = readValidatedTurnApplication(command);
  const consent = assertInterviewDiscoveryAllowed(current.interview);
  if (JSON.stringify(consent) !== JSON.stringify(data.expectedConsentRecord))
    throw new Error("Turn application consent conflict");
  const currentTurns = z.array(conversationTurnSchema).parse(current.turns);
  const currentContradictions = z
    .array(potentialContradictionSchema)
    .parse(current.contradictions);
  const matches = (
    expected: readonly { id: string; revision: number }[],
    actual: readonly { id: string; revision: number }[],
  ): boolean =>
    expected.length === actual.length &&
    expected.every(
      (item) =>
        actual.filter(
          (candidate) =>
            candidate.id === item.id && candidate.revision === item.revision,
        ).length === 1,
    );
  if (
    current.project.id !== data.input.projectId ||
    current.interview.id !== data.input.interviewId ||
    current.interview.projectId !== data.input.projectId ||
    current.interview.revision !== data.input.expectedInterviewRevision ||
    current.currentTurnId !== data.input.turnId ||
    current.idempotencyKey !== data.input.idempotencyKey ||
    current.discovery.projectId !== data.input.projectId ||
    current.discovery.interviewId !== data.input.interviewId ||
    current.discovery.revision !== data.expectedDiscoveryRevision ||
    !matches(data.expectedClaimRevisions, current.claims) ||
    !matches(data.expectedGapRevisions, current.gaps) ||
    currentTurns.length !== data.expectedTurns.length ||
    data.expectedTurns.some((turn) => {
      const candidates = currentTurns.filter((item) => item.id === turn.id);
      return (
        candidates.length !== 1 ||
        JSON.stringify(candidates[0]) !== JSON.stringify(turn)
      );
    }) ||
    currentContradictions.length !== data.expectedContradictions.length ||
    data.expectedContradictions.some((item) => {
      const candidates = currentContradictions.filter(
        (candidate) => candidate.id === item.id,
      );
      return (
        candidates.length !== 1 ||
        JSON.stringify(candidates[0]) !== JSON.stringify(item)
      );
    })
  )
    throw new Error("Turn application precondition conflict");
  const scope = {
    projectId: data.input.projectId,
    interviewId: data.input.interviewId,
  };
  validateDiscoveryEvidence(
    scope,
    [data.input.turnId],
    currentTurns,
    consent.consentedAt,
  );
  for (const claim of data.input.changes.claims) {
    validateClaimEvidence(claim, [...current.turns], claim.revision);
    validateDiscoveryEvidence(
      scope,
      claim.sourceTurnIds,
      currentTurns,
      consent.consentedAt,
    );
  }
  const claims = [...current.claims, ...data.input.changes.claims];
  const referenced = [
    ...data.input.changes.gaps.flatMap((gap) => [
      ...gap.relatedClaimIds,
      ...gap.resolvingClaimIds,
    ]),
    ...data.input.changes.contradictions.flatMap((item) => item.claimIds),
    ...data.uncommittedConfirmations,
  ];
  for (const id of referenced) {
    const matches = claims.filter((claim) => claim.id === id);
    const claim = matches[0];
    if (
      matches.length !== 1 ||
      !claim ||
      claim.projectId !== scope.projectId ||
      claim.interviewId !== scope.interviewId ||
      claim.reviewStatus === "rejected" ||
      claims.some((item) => item.supersedesClaimId === id)
    )
      throw new Error("Turn application claim conflict");
    validateClaimEvidence(claim, [...current.turns], claim.revision);
    validateDiscoveryEvidence(
      scope,
      claim.sourceTurnIds,
      currentTurns,
      consent.consentedAt,
    );
  }
  validateAssessmentEvidenceTiming(
    scope,
    data.input.changes.discovery.assessments,
    currentTurns,
    consent.consentedAt,
  );
  if (
    calculateCoverage(data.input.changes.discovery, current.turns) !==
    data.input.changes.discovery.coverageScore
  )
    throw new Error("Turn application coverage conflict");
}

export function validateAuthoritativeTurnContext(
  context: AuthoritativeTurnContext,
) {
  const project = projectSchema.parse(context.project);
  const interview = interviewSchema.parse(context.interview);
  const consent = assertInterviewDiscoveryAllowed(interview);
  const turns = z.array(conversationTurnSchema).parse(context.turns);
  const claims = z.array(knowledgeClaimSchema).parse(context.claims);
  const gaps = z.array(knowledgeGapSchema).parse(context.gaps);
  const contradictions = z
    .array(potentialContradictionSchema)
    .parse(context.contradictions);
  const discovery = discoveryStateSchema.parse(context.discovery);
  const scope = { projectId: project.id, interviewId: interview.id };
  if (
    interview.projectId !== project.id ||
    [discovery, ...turns, ...claims, ...gaps, ...contradictions].some(
      (record) =>
        record.projectId !== scope.projectId ||
        record.interviewId !== scope.interviewId,
    )
  )
    throw new DiscoveryDomainError(
      "INVALID_SCOPE",
      "Inconsistent authoritative scope",
    );
  for (const records of [turns, claims, gaps, contradictions]) {
    if (new Set(records.map((record) => record.id)).size !== records.length)
      throw new Error("Ambiguous authoritative identifiers");
  }
  for (const record of [...gaps, ...contradictions]) {
    const ids =
      "claimIds" in record
        ? record.claimIds
        : [...record.relatedClaimIds, ...record.resolvingClaimIds];
    if (ids.some((id) => !claims.some((claim) => claim.id === id)))
      throw new Error("Invalid authoritative claim reference");
    if ("claimIds" in record && new Set(ids).size !== ids.length)
      throw new Error("Ambiguous authoritative contradiction");
  }
  validateDiscoveryEvidence(
    scope,
    [context.currentTurnId],
    turns,
    consent.consentedAt,
  );
  validateAssessmentEvidenceTiming(
    scope,
    discovery.assessments,
    turns,
    consent.consentedAt,
  );
  return {
    ...context,
    project,
    interview,
    turns,
    claims,
    gaps,
    contradictions,
    discovery,
  };
}

export function discoveryGapKey(
  dimensionId: string,
  description: string,
): string {
  return (
    dimensionId +
    ":" +
    description
      .normalize("NFKC")
      .trim()
      .toLowerCase()
      .replace(/[.!?]+$/u, "")
      .replace(/\s+/g, " ")
  );
}

export function prepareValidatedTurnChanges(
  rawProposal: unknown,
  context: AuthoritativeTurnContext,
  dependencies: TurnPreparationDependencies,
): ValidatedTurnApplication {
  const proposal = analyzeTurnResultSchema.parse(rawProposal);
  const { project, interview, turns, claims, gaps, contradictions, discovery } =
    validateAuthoritativeTurnContext(context);
  const consent = assertInterviewDiscoveryAllowed(interview);
  const scope = { projectId: project.id, interviewId: interview.id };
  calculateCoverage(discovery, turns);
  const now = timestampSchema.parse(dependencies.now());
  const reserved = new Set(
    [...turns, ...claims, ...gaps, ...contradictions].map(
      (record) => record.id,
    ),
  );
  const nextId = (prefix: "claim" | "gap" | "contradiction"): string => {
    const id = domainIdSchema.parse(dependencies.generateId(prefix));
    if (!id.startsWith(`${prefix}:`) || reserved.has(id))
      throw new Error("Invalid or duplicate generated identifier");
    reserved.add(id);
    return id;
  };
  const refMap = new Map<string, string>();
  const newClaims = proposal.newClaims.map((item) => {
    validateDiscoveryEvidence(
      scope,
      item.sourceTurnIds,
      turns,
      consent.consentedAt,
    );
    const id = nextId("claim");
    refMap.set(item.proposalRef, id);
    return knowledgeClaimSchema.parse({
      id,
      ...scope,
      type: item.type,
      statement: item.statement,
      sourceTurnIds: item.sourceTurnIds,
      confidence: item.confidence,
      uncertainty: item.uncertainty,
      reviewStatus: "draft",
      revision: 0,
      createdAt: now,
      updatedAt: now,
    });
  });
  const availableClaims = [...claims, ...newClaims];
  const resolve = (refs: readonly string[]): string[] => {
    const resolved = refs.map((ref) => {
      const id = ref.startsWith("proposal:") ? refMap.get(ref) : ref;
      const claim = availableClaims.find((item) => item.id === id);
      if (
        !id ||
        !claim ||
        claim.reviewStatus === "rejected" ||
        availableClaims.some((item) => item.supersedesClaimId === id)
      )
        throw new DiscoveryDomainError(
          "INVALID_CLAIM_REFERENCE",
          `Invalid claim reference: ${ref}`,
        );
      validateClaimEvidence(claim, turns, claim.revision);
      validateDiscoveryEvidence(
        scope,
        claim.sourceTurnIds,
        turns,
        consent.consentedAt,
      );
      return id;
    });
    if (new Set(resolved).size !== resolved.length)
      throw new DiscoveryDomainError(
        "INVALID_CLAIM_REFERENCE",
        "Duplicate claim reference",
      );
    return resolved;
  };
  resolve(proposal.confirmedClaimIds);
  const knownGaps = new Set(
    gaps
      .filter((gap) => gap.status === "open")
      .map((gap) => discoveryGapKey(gap.dimensionId, gap.description)),
  );
  const newGaps = proposal.newGaps.flatMap((item) => {
    const relatedClaimIds = resolve(item.relatedClaimRefs);
    const key = discoveryGapKey(item.dimensionId, item.description);
    if (knownGaps.has(key)) return [];
    knownGaps.add(key);
    return [
      knowledgeGapSchema.parse({
        id: nextId("gap"),
        ...scope,
        dimensionId: item.dimensionId,
        description: item.description,
        followUpQuestion: item.followUpQuestion,
        priority: item.suggestedPriority,
        relatedClaimIds,
        resolvingClaimIds: [],
        status: "open",
        revision: 0,
        createdAt: now,
        updatedAt: now,
      }),
    ];
  });
  if (
    new Set(proposal.resolvedGaps.map((item) => item.gapId)).size !==
    proposal.resolvedGaps.length
  )
    throw new Error("Duplicate gap resolution");
  const resolvedGaps = proposal.resolvedGaps.map((item) => {
    const gap = gaps.find((candidate) => candidate.id === item.gapId);
    if (!gap || gap.status !== "open")
      throw new Error("Invalid gap resolution target");
    return knowledgeGapSchema.parse({
      ...gap,
      resolvingClaimIds: resolve(item.supportingClaimRefs),
      status: "resolved",
      revision: gap.revision + 1,
      updatedAt: now,
    });
  });
  const contradictionKey = (ids: readonly string[]) =>
    [...ids].sort().join("|");
  const knownContradictions = new Set(
    contradictions
      .filter((item) => item.resolutionStatus === "open")
      .map((item) => contradictionKey(item.claimIds)),
  );
  const newContradictions = proposal.potentialContradictions.flatMap((item) => {
    const claimIds = resolve(item.claimRefs);
    const key = contradictionKey(claimIds);
    if (knownContradictions.has(key)) return [];
    knownContradictions.add(key);
    return [
      potentialContradictionSchema.parse({
        id: nextId("contradiction"),
        ...scope,
        claimIds,
        description: item.description,
        resolutionStatus: "open",
        createdAt: now,
        updatedAt: now,
      }),
    ];
  });
  if (
    new Set(proposal.coverageUpdates.map((item) => item.dimensionId)).size !==
    proposal.coverageUpdates.length
  )
    throw new Error("Duplicate coverage update");
  const assessments = discovery.assessments
    .filter(
      (item) =>
        !proposal.coverageUpdates.some(
          (update) => update.dimensionId === item.dimensionId,
        ),
    )
    .concat(proposal.coverageUpdates);
  const coverageScore = calculateCoverage({ ...scope, assessments }, turns);
  validateAssessmentEvidenceTiming(
    scope,
    assessments,
    turns,
    consent.consentedAt,
  );
  const updatedDiscovery = discoveryStateSchema.parse({
    ...discovery,
    assessments,
    coverageScore,
    revision: discovery.revision + 1,
    updatedAt: now,
  });
  const input = applyTurnChangesInputSchema.parse({
    ...scope,
    turnId: context.currentTurnId,
    idempotencyKey: context.idempotencyKey,
    expectedInterviewRevision: interview.revision,
    changes: {
      claims: newClaims,
      gaps: [...newGaps, ...resolvedGaps],
      contradictions: newContradictions,
      discovery: updatedDiscovery,
    },
  });
  return new IssuedTurnApplication(issuer, {
    input,
    expectedDiscoveryRevision: discovery.revision,
    expectedClaimRevisions: claims.map(({ id, revision }) => ({
      id,
      revision,
    })),
    expectedGapRevisions: gaps.map(({ id, revision }) => ({ id, revision })),
    expectedContradictions: contradictions,
    expectedTurns: turns,
    expectedConsentRecord: consent,
    uncommittedConfirmations: proposal.confirmedClaimIds,
  });
}
