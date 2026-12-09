import { z } from "zod";
import { domainIdSchema, timestampSchema, revisionSchema } from "./common.js";
import { participantSchema } from "./identity.js";
import { projectSchema } from "./projects.js";
import { interviewStatusSchema, consentStatusSchema } from "./interviews.js";
import { consentRecordSchema } from "./identity.js";
import { conversationTurnSchema } from "./conversation.js";
import { claimTypeSchema, knowledgeClaimSchema } from "./claims.js";
import {
  discoveryCompletionAssessmentSchema,
  discoveryStateSchema,
} from "./discovery.js";
import { knowledgeGapSchema, potentialContradictionSchema } from "./gaps.js";
import {
  artifactSchema,
  generationLimitationSchema,
  reviewStatusSchema,
} from "./artifacts.js";
import { claimReviewAuditEventSchema } from "./review.js";
import { jobStatusSchema } from "./jobs.js";

const count = z.number().int().nonnegative().safe();
const requestId = z.string().uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
export const studioUsernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{2,63}$/);
export const studioLoginSchema = z
  .object({
    username: studioUsernameSchema,
    password: z.string().min(1).max(128),
  })
  .strict();
export const studioSessionSchema = z.object({
  username: studioUsernameSchema,
  userId: domainIdSchema,
  expiresAt: timestampSchema,
  csrfToken: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});
export type StudioSession = z.infer<typeof studioSessionSchema>;
export const studioErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    correlationId: z.string(),
    fields: z.array(z.string()).optional(),
  }),
});
export const studioOkSchema = z.object({ ok: z.literal(true) });
export const studioPageSchema = z
  .object({
    after: domainIdSchema.optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export const studioSequencePageSchema = z
  .object({
    after: z.coerce.number().int().min(0).max(2147483647).default(0),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
export const studioOffsetPageSchema = studioSequencePageSchema.extend({
  after: z.coerce.number().int().min(0).max(10000).default(0),
});
export const studioCreateProjectSchema = z
  .object({
    requestId,
    name: text(160),
    objective: text(2000),
    discoveryProfileId: z.literal("business-process-v1"),
  })
  .strict();
export const studioAddParticipantSchema = z
  .object({
    requestId,
    displayName: text(120),
  })
  .strict();
export const studioCreateInterviewSchema = z
  .object({
    requestId,
    participantId: domainIdSchema,
    durationSeconds: z.number().int().min(1).max(1800),
  })
  .strict();
export const studioDeleteProjectSchema = z
  .object({
    confirmation: domainIdSchema,
    expectedRevision: revisionSchema,
  })
  .strict();
export const studioInvitationSchema = z.object({
  interviewId: domainIdSchema,
  code: z.string().regex(/^\d{12}$/),
  expiresAt: timestampSchema,
  phone: z.string(),
  durationSeconds: count,
});
export const studioRevisionRequestSchema = z
  .object({ expectedRevision: revisionSchema })
  .strict();

export const studioGenerationSchema = z.object({
  id: domainIdSchema,
  status: jobStatusSchema,
  attempt: count,
  failure: z.string().nullable(),
  availableAt: timestampSchema,
  updatedAt: timestampSchema,
  discoveryRevision: revisionSchema,
  reviewRevision: revisionSchema,
  publication: z.enum(["committed", "uncertain", "rejected"]).optional(),
});
export const studioInterviewSchema = z.object({
  id: domainIdSchema,
  projectId: domainIdSchema,
  participantId: domainIdSchema,
  participantName: z.string().nullable(),
  status: interviewStatusSchema,
  consentStatus: consentStatusSchema,
  disclosureVersion: z.string().optional(),
  consentRecord: consentRecordSchema.optional(),
  withdrawnAt: timestampSchema.optional(),
  sourceAvailable: z.boolean(),
  startedAt: timestampSchema.optional(),
  endedAt: timestampSchema.optional(),
  terminationReason: z.string().optional(),
  invitationStatus: z.enum([
    "not_issued",
    "ready",
    "expired",
    "consumed",
    "locked",
  ]),
  invitationExpiresAt: timestampSchema.optional(),
  durationSeconds: count,
  revision: revisionSchema,
  reviewRevision: revisionSchema,
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
  coverage: z.number().min(0).max(100).nullable(),
  generation: studioGenerationSchema.nullable(),
});
export type StudioInterview = z.infer<typeof studioInterviewSchema>;
export const studioProjectSchema = projectSchema.omit({ participants: true });
export const studioInterviewPageSchema = z.object({
  items: z.array(studioInterviewSchema),
  after: domainIdSchema.nullable(),
});
export const studioProjectDetailSchema = z.object({
  project: studioProjectSchema,
  participantPage: z.object({
    items: z.array(participantSchema),
    after: domainIdSchema.nullable(),
  }),
  interviewPage: z.object({
    items: z.array(studioInterviewSchema),
    after: domainIdSchema.nullable(),
  }),
  maxDurationSeconds: count,
});
export const studioProjectsSchema = z.object({
  items: z.array(
    studioProjectSchema.extend({
      latestInterview: studioInterviewSchema.nullable(),
      needsReview: z.boolean(),
    }),
  ),
  after: domainIdSchema.nullable(),
});
export const studioDashboardSchema = z.object({
  projects: count,
  awaiting: count,
  active: count,
  completed: count,
  review: count,
  gaps: count,
  published: count,
  activity: z.array(
    z.object({
      projectId: domainIdSchema,
      projectName: z.string(),
      interviewId: domainIdSchema.nullable(),
      at: timestampSchema,
      label: z.string(),
    }),
  ),
});
export const studioDiscoverySchema = z.object({
  state: discoveryStateSchema.nullable(),
  completion: discoveryCompletionAssessmentSchema.nullable(),
  closureReason: z.string().nullable(),
  targetCoverage: count,
  eligibleClaims: count,
  openGaps: count,
  criticalGaps: count,
  openContradictions: count,
  after: count.nullable(),
  gaps: z.array(knowledgeGapSchema),
  contradictions: z.array(potentialContradictionSchema),
});
export const studioTranscriptSchema = z.object({
  items: z.array(conversationTurnSchema),
  after: count.nullable(),
});
export const studioTurnSchema = z.object({
  turn: conversationTurnSchema,
  claims: z.array(
    knowledgeClaimSchema.pick({
      id: true,
      statement: true,
      revision: true,
      reviewStatus: true,
    }),
  ),
});
export const studioClaimSchema = z.object({
  claim: knowledgeClaimSchema,
  superseded: z.boolean(),
  replacementId: domainIdSchema.optional(),
});
export const studioClaimsSchema = z.object({
  items: z.array(studioClaimSchema),
  after: domainIdSchema.nullable(),
});
export const studioEvidenceSchema = z.object({
  claim: knowledgeClaimSchema,
  latest: studioClaimSchema,
  audit: claimReviewAuditEventSchema.nullable(),
  turns: z.array(conversationTurnSchema),
});
const reviewFields = {
  expectedRevision: revisionSchema,
  explanation: z.string().trim().max(2000).optional(),
};
export const studioReviewSchema = z.discriminatedUnion("action", [
  z.object({ ...reviewFields, action: z.literal("approve") }).strict(),
  z
    .object({
      ...reviewFields,
      action: z.literal("edit"),
      editedValue: z
        .object({
          statement: text(4000),
          type: claimTypeSchema.optional(),
          sourceTurnIds: z.array(domainIdSchema).min(1).max(100).optional(),
          uncertainty: z.string().max(1000).optional(),
        })
        .strict(),
    })
    .strict(),
  z.object({ ...reviewFields, action: z.literal("reject") }).strict(),
  z
    .object({ ...reviewFields, action: z.literal("request_clarification") })
    .strict(),
]);
export const studioReviewResultSchema = z.object({
  claim: knowledgeClaimSchema,
  auditEvent: claimReviewAuditEventSchema,
  staleArtifactIds: z.array(domainIdSchema),
});

export const studioArtifactKindSchema = z.enum([
  "knowledge_document",
  "business_rules",
  "process_workflow",
  "knowledge_graph",
  "knowledge_gap_report",
  "interview_summary",
]);
export const studioArtifactMetadataSchema = z.object({
  id: domainIdSchema,
  type: studioArtifactKindSchema,
  version: count,
  createdAt: timestampSchema,
  reviewStatus: reviewStatusSchema,
  limitations: z.array(generationLimitationSchema),
  discoveryRevision: revisionSchema.nullable(),
  reviewRevision: revisionSchema.nullable(),
});
export const studioArtifactHistoryQuerySchema = z
  .object({
    kind: studioArtifactKindSchema,
    before: z.coerce.number().int().min(1).max(2147483648).optional(),
  })
  .strict();
export const studioArtifactsSchema = z.object({
  items: z.array(studioArtifactMetadataSchema),
  before: count.nullable(),
});
export const studioArtifactSchema = z.object({
  artifact: artifactSchema,
  current: z.boolean(),
});
export const studioRegenerateSchema = z
  .object({
    discoveryRevision: revisionSchema,
    reviewRevision: revisionSchema,
    sourceSequence: count,
    previousJobId: domainIdSchema,
  })
  .strict();
export const studioRegenerationSchema = z.object({
  enabled: z.boolean(),
  items: z.array(
    studioRegenerateSchema.extend({
      status: z.enum([
        "awaiting_authorization",
        "authorized",
        "superseded",
        "withdrawn",
      ]),
      jobId: domainIdSchema.nullable(),
      authorizedAt: timestampSchema.nullable(),
    }),
  ),
});
export const studioJobIdSchema = z.object({ jobId: domainIdSchema });

const traceField = z.union([
  z.string().max(160),
  z.number(),
  z.boolean(),
  z.null(),
]);
export const studioTraceSchema = z.object({
  discovery: z.array(
    z.object({
      turnId: domainIdSchema,
      stage: z.string(),
      elapsedMs: z.number().nonnegative().nullable(),
      recordedAt: timestampSchema,
      metadata: z.record(traceField),
    }),
  ),
  after: count.nullable(),
  generation: z.array(studioGenerationSchema),
});
export const studioExecutionSchema = z.array(
  z.object({
    status: jobStatusSchema,
    attempt: count.nullable(),
    failure: z.string().nullable(),
    discoveryRevision: revisionSchema,
    reviewRevision: revisionSchema,
    sourceSequence: count,
    reservationAt: timestampSchema.nullable(),
    trace: z.record(traceField),
  }),
);
