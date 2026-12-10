import { parseArgs } from "node:util";
import {
  legacyArtifactProfile,
  legacyDiscoveryProfile,
  openAiReleaseReadiness,
  resolveOpenAiProfile,
} from "@handovr/contracts";
import { openAiDeploymentSchema } from "../src/voice/settings.ts";

try {
  const { values } = parseArgs({
    options: { "verified-since": { type: "string" } },
  });
  const config = openAiDeploymentSchema.parse(process.env);
  const today = new Date().toISOString().slice(0, 10);
  const supportThrough = "2027-02-17";
  const profiles = [
    resolveOpenAiProfile(
      "discovery",
      config.OPENAI_DISCOVERY_PROFILE ?? legacyDiscoveryProfile,
    ),
    resolveOpenAiProfile(
      "artifact",
      config.OPENAI_ARTIFACT_PROFILE ?? legacyArtifactProfile,
    ),
  ].map((profile) => ({
    workload: profile.workload,
    profile: profile.id,
    model: profile.modelId,
    lifecycle: profile.model.lifecycle,
    ...openAiReleaseReadiness(profile, {
      today,
      supportThrough,
      verifiedSince: values["verified-since"],
    }),
  }));
  console.log(JSON.stringify({ today, supportThrough, profiles }, null, 2));
  if (profiles.some(({ ready }) => !ready)) process.exitCode = 1;
} catch {
  console.error(
    "Invalid release profile configuration or lifecycle observation date.",
  );
  process.exitCode = 1;
}
