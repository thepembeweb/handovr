import {
  lunaArtifactProfile,
  miniDiscoveryProfile,
  type OpenAiProfileId,
} from "@handovr/contracts";

export const releaseModelPilot = {
  maximumMicroUsd: 51_000,
  discovery: {
    profileId: miniDiscoveryProfile,
    inputTokenLimit: 5_000,
    outputTokenLimit: 2_200,
    deadlineMs: 6_500,
    reserveMicroUsd: 16_000,
  },
  artifact: {
    profileId: lunaArtifactProfile,
    inputTokenLimit: 110_000,
    outputTokenLimit: 8_000,
    deadlineMs: 120_000,
    reserveMicroUsd: 35_000,
  },
} as const;

export function releaseModelPilotSlot(profileId: OpenAiProfileId) {
  if (profileId === releaseModelPilot.discovery.profileId)
    return releaseModelPilot.discovery;
  if (profileId === releaseModelPilot.artifact.profileId)
    return releaseModelPilot.artifact;
  return undefined;
}
