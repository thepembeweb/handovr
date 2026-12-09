import {
  estimateOpenAiMicroUsd,
  type resolveOpenAiProfile,
} from "@handovr/contracts";
import type { DiscoveryUsage } from "@handovr/discovery/runtime";
import { z } from "zod";

type Profile = ReturnType<typeof resolveOpenAiProfile>;
const count = z.number().int().nonnegative().safe();
const usageEnvelope = z.object({
  usage: z.object({
    input_tokens: count,
    output_tokens: count,
    input_tokens_details: z.object({ cached_tokens: count }).nullish(),
    output_tokens_details: z.object({ reasoning_tokens: count }).nullish(),
  }),
});

export function readOpenAiUsage(
  payload: unknown,
  profile: Profile,
  outputCeiling: number,
): DiscoveryUsage | undefined {
  const usage = usageEnvelope.safeParse(payload).data?.usage;
  if (
    !usage ||
    usage.output_tokens > outputCeiling ||
    usage.input_tokens + usage.output_tokens > profile.model.contextTokens
  )
    return;
  const cached = usage.input_tokens_details?.cached_tokens;
  const reasoning = usage.output_tokens_details?.reasoning_tokens;
  if (
    (cached ?? 0) > usage.input_tokens ||
    (reasoning ?? 0) > usage.output_tokens
  )
    return;
  return {
    inputTokens: usage.input_tokens,
    outputTokens: usage.output_tokens,
    ...(cached === undefined ? {} : { cachedInputTokens: cached }),
    ...(reasoning === undefined ? {} : { reasoningTokens: reasoning }),
    estimatedMicroUsd: estimateOpenAiMicroUsd(
      profile.modelId,
      usage.input_tokens,
      usage.output_tokens,
      cached,
    ),
  };
}

export function openAiStructuredEnvelope(maxTextLength: number) {
  const message = z.object({
    type: z.literal("message"),
    role: z.literal("assistant"),
    status: z.literal("completed").optional(),
    phase: z.literal("final_answer").nullish(),
    content: z.tuple([
      z.object({
        type: z.literal("output_text"),
        text: z.string().min(1).max(maxTextLength),
      }),
    ]),
  });
  const reasoning = z.object({
    // Discard the rest of the item at the provider boundary.
    type: z.literal("reasoning"),
  });
  const envelope = z.object({
    status: z.literal("completed"),
    output: z.array(z.discriminatedUnion("type", [message, reasoning])),
  });

  return (payload: unknown, profile: Profile): string | undefined => {
    const output = envelope.safeParse(payload).data?.output;
    if (!output) return;
    if (profile.model.reasoning === null && output.length !== 1) return;
    const messages = output.filter((item) => item.type === "message");
    if (messages.length !== 1) return;
    return messages[0]?.content[0].text;
  };
}

export function openAiProfileRequestOptions(profile: Profile) {
  return profile.reasoningEffort === undefined
    ? {}
    : { reasoning: { effort: profile.reasoningEffort } };
}
