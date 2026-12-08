import type { KnowledgeClaim } from "@handovr/contracts";

export function claimStatusAfterReview(
  action: "approve" | "edit" | "reject" | "request_clarification",
): KnowledgeClaim["reviewStatus"] {
  switch (action) {
    case "approve":
      return "approved";
    case "edit":
      return "draft";
    case "reject":
      return "rejected";
    case "request_clarification":
      return "clarification_requested";
  }
}
