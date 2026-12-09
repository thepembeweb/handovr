import { artifactSynthesisSchema } from "@handovr/contracts";
import { z } from "zod";
import { zodToJsonSchema } from "zod-to-json-schema";
import { supportedDiscoveryModel } from "./model-adapter.js";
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

const usage = z.object({
  input_tokens: z.number().int().min(0).max(1_000_000),
  output_tokens: z.number().int().min(0).max(artifactLimits.outputTokens),
  input_tokens_details: z
    .object({ cached_tokens: z.number().int().nonnegative() })
    .optional(),
});
const envelope = z.object({
  status: z.literal("completed"),
  output: z.tuple([
    z.object({
      type: z.literal("message"),
      role: z.literal("assistant"),
      content: z.tuple([
        z.object({
          type: z.literal("output_text"),
          text: z.string().min(1).max(artifactLimits.responseBytes),
        }),
      ]),
    }),
  ]),
});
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

export function openAiArtifactModel(
  settings: {
    apiKey: string;
    timeoutMs?: number | undefined;
    outputTokens?: number | undefined;
  },
  transport: typeof fetch = fetch,
): ArtifactGenerationModel {
  return {
    modelId: supportedDiscoveryModel,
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
        const response = await transport(
          "https://api.openai.com/v1/responses",
          {
            method: "POST",
            redirect: "error",
            signal,
            headers: {
              authorization: "Bearer " + settings.apiKey,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              model: supportedDiscoveryModel,
              store: false,
              tools: [],
              instructions: artifactInstructions,
              input: [{ role: "user", content: context.json }],
              max_output_tokens:
                settings.outputTokens ?? artifactLimits.outputTokens,
              text: {
                format: {
                  type: "json_schema",
                  name: "knowledge_artifacts",
                  strict: true,
                  schema: wireSchema,
                },
              },
            }),
          },
        );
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
        const usageFields = z
          .object({ usage: usage.optional() })
          .safeParse(payload);
        const counts = usageFields.success && usageFields.data.usage;
        const cached = counts
          ? Math.min(
              counts.input_tokens,
              counts.input_tokens_details?.cached_tokens ?? 0,
            )
          : 0;
        const accounting = counts
          ? {
              inputTokens: counts.input_tokens,
              outputTokens: counts.output_tokens,
              estimatedMicroUsd:
                (counts.input_tokens - cached) * 0.4 +
                cached * 0.1 +
                1.6 * counts.output_tokens,
            }
          : undefined;
        const parsed = envelope.safeParse(payload);
        if (!parsed.success)
          return {
            ok: false,
            code: "invalid_output",
            responseConfirmed: true,
            usage: accounting,
          };
        let proposal: unknown;
        try {
          proposal = JSON.parse(parsed.data.output[0].content[0].text);
        } catch {
          return {
            ok: false,
            code: "invalid_output",
            responseConfirmed: true,
            usage: accounting,
          };
        }
        const validated = wireProposal.safeParse(proposal);
        return validated.success
          ? {
              ok: true,
              proposal: canonicalWire(validated.data),
              usage: accounting,
            }
          : {
              ok: false,
              code: "invalid_output",
              responseConfirmed: true,
              usage: accounting,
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
