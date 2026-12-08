export const BUSINESS_PROCESS_PROFILE_VERSION = "1";
export const businessProcessDiscoveryProfile = {
  id: "business-process-v1",
  version: BUSINESS_PROCESS_PROFILE_VERSION,
  dimensions: [
    { id: "purpose", weight: 5 },
    { id: "trigger", weight: 5 },
    { id: "inputs", weight: 5 },
    { id: "outputs", weight: 5 },
    { id: "activities", weight: 15 },
    { id: "actors", weight: 10 },
    { id: "decisions", weight: 10 },
    { id: "rules", weight: 15 },
    { id: "exceptions", weight: 15 },
    { id: "dependencies", weight: 5 },
    { id: "controls", weight: 5 },
    { id: "ownership", weight: 5 },
  ],
} as const;

export type DiscoveryDimensionId =
  (typeof businessProcessDiscoveryProfile.dimensions)[number]["id"];

for (const dimension of businessProcessDiscoveryProfile.dimensions) {
  Object.freeze(dimension);
}
Object.freeze(businessProcessDiscoveryProfile.dimensions);
Object.freeze(businessProcessDiscoveryProfile);
