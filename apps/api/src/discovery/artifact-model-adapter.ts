import {
  artifactSynthesisSchema,
  legacyArtifactProfile,
  resolveOpenAiProfile,
  type OpenAiProfileId,
} from "@handovr/contracts";
import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import {
  openAiProfileRequestOptions,
  openAiStructuredEnvelope,
  readOpenAiResponseAccounting,
  type OpenAiPricingObserver,
  resolveOpenAiTransport,
} from "./openai-responses.js";
import {
  artifactInstructions,
  artifactLimits,
  type ArtifactGenerationModel,
  type ArtifactModelResult,
} from "./artifact-context.js";

const { document, workflow } = artifactSynthesisSchema.shape;
const section = document.shape.sections.element;
const workflowEdge = workflow.shape.edges.element;
const wireProposal = artifactSynthesisSchema.extend({
  document: document.extend({
    sections: z
      .array(
        section.extend({
          uncertainty: section.shape.uncertainty.unwrap().nullable(),
        }),
      )
      .min(1)
      .max(48),
  }),
  workflow: workflow.extend({
    edges: z
      .array(
        workflowEdge.extend({
          condition: workflowEdge.shape.condition.unwrap().nullable(),
        }),
      )
      .max(96),
  }),
});
const wireSchema = zodToJsonSchema(wireProposal, {
  target: "openAi",
  $refStrategy: "none",
});
delete wireSchema.$schema;

const readProposalText = openAiStructuredEnvelope(artifactLimits.responseBytes);
function canonicalWire(value: z.infer<typeof wireProposal>) {
  return {
    ...value,
    document: {
      ...value.document,
      sections: value.document.sections.map(({ uncertainty, ...section }) => ({
        ...section,
        ...(uncertainty === null ? {} : { uncertainty }),
      })),
    },
    workflow: {
      ...value.workflow,
      edges: value.workflow.edges.map(({ condition, ...edge }) => ({
        ...edge,
        ...(condition === null ? {} : { condition }),
      })),
    },
  };
}

async function readBoundedResponse(response: Response): Promise<unknown> {
  const reader = response.body?.getReader();
  if (!reader) return undefined;
  let total = 0;
  const chunks: Uint8Array[] = [];
  try {
    for (;;) {
      const body = await reader.read();
      if (body.done) break;
      total += body.value.byteLength;
      if (total > artifactLimits.responseBytes) {
        await reader.cancel().catch(() => undefined);
        return undefined;
      }
      chunks.push(body.value);
    }
    return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown;
  } finally {
    reader.releaseLock();
  }
}

export function artifactRequestBody(
  context: Parameters<ArtifactGenerationModel["generate"]>[0],
  profile: ReturnType<typeof resolveOpenAiProfile>,
  outputCeiling: number = artifactLimits.outputTokens,
) {
  return JSON.stringify({
    model: profile.modelId,
    store: false,
    tools: [],
    instructions: artifactInstructions,
    input: [{ role: "user", content: context.json }],
    max_output_tokens: outputCeiling,
    ...openAiProfileRequestOptions(profile),
    text: {
      format: {
        type: "json_schema",
        name: "knowledge_artifacts",
        strict: true,
        schema: wireSchema,
      },
    },
  });
}

export function openAiArtifactModel(
  settings: {
    apiKey: string;
    profile?: OpenAiProfileId | undefined;
    timeoutMs?: number | undefined;
    outputTokens?: number | undefined;
  },
  transport?: typeof fetch,
  observePricing?: OpenAiPricingObserver,
): ArtifactGenerationModel {
  const profile = resolveOpenAiProfile(
    "artifact",
    settings.profile === undefined ? legacyArtifactProfile : settings.profile,
  );
  const send = resolveOpenAiTransport(profile.id, transport);
  const outputCeiling = settings.outputTokens ?? artifactLimits.outputTokens;
  return {
    modelId: profile.modelId,
    modelProfileId: profile.id,
    async generate(context, cancellation) {
      const timeout = AbortSignal.timeout(
        settings.timeoutMs ?? artifactLimits.providerMs,
      );
      const signal = AbortSignal.any([cancellation, timeout]);
      const aborted = (): ArtifactModelResult => ({
        ok: false,
        code: cancellation.aborted ? "cancelled" : "timeout",
        responseConfirmed: false,
      });
      if (signal.aborted) return aborted();
      let confirmed = false;
      try {
        const response = await send("https://api.openai.com/v1/responses", {
          method: "POST",
          redirect: "error",
          signal,
          headers: {
            authorization: "Bearer " + settings.apiKey,
            "content-type": "application/json",
          },
          body: artifactRequestBody(context, profile, outputCeiling),
        });
        if (signal.aborted) return aborted();
        if (!response.ok) {
          void response.body?.cancel().catch(() => undefined);
          return {
            ok: false,
            code:
              response.status === 429 ? "rate_limit" : "provider_unavailable",
            responseConfirmed: true,
          };
        }
        const payload = await readBoundedResponse(response);
        if (signal.aborted) return aborted();
        confirmed = true;
        const { usage, accounting, acceptsMetadata } =
          readOpenAiResponseAccounting(
            payload,
            profile,
            outputCeiling,
            observePricing,
          );
        const metadata = { usage, accounting };
        const content = readProposalText(payload, profile);
        if (!acceptsMetadata || content === undefined)
          return {
            ok: false,
            code: "invalid_output",
            responseConfirmed: true,
            ...metadata,
          };
        let proposal: unknown;
        try {
          proposal = JSON.parse(content);
        } catch {
          return {
            ok: false,
            code: "invalid_output",
            responseConfirmed: true,
            ...metadata,
          };
        }
        const validated = wireProposal.safeParse(proposal);
        return validated.success
          ? {
              ok: true,
              proposal: canonicalWire(validated.data),
              ...metadata,
            }
          : {
              ok: false,
              code: "invalid_output",
              responseConfirmed: true,
              ...metadata,
            };
      } catch (error) {
        if (signal.aborted) return aborted();
        return {
          ok: false,
          code:
            error instanceof SyntaxError
              ? "invalid_output"
              : "provider_unavailable",
          responseConfirmed: confirmed || error instanceof SyntaxError,
        };
      }
    },
  };
}
