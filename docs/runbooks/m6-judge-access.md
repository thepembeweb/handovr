# M6 judge testing instructions

**Draft. Access is pending.** Complete this page with the verified release details before delivering it through the authorized judging channel. Use the credentials supplied in the private portion of the official testing instructions.

| Detail                                      | Placeholder                                                |
| ------------------------------------------- | ---------------------------------------------------------- |
| Studio sign-in                              | `[VERIFIED_STUDIO_URL]`                                    |
| Dial-in                                     | `[VERIFIED_JUDGE_DIAL_IN_WITH_COUNTRY_CODE]`               |
| No-cost calling route and supported regions | `[VERIFIED_FREE_CALLING_ROUTE_AND_REGIONS]`                |
| Dedicated sign-in                           | `[DEDICATED_JUDGE_LOGIN_DELIVERED_PRIVATELY]`              |
| Interview limit and invite expiry           | `[VERIFIED_CALL_LIMIT]` and the expiry displayed in Studio |
| Accessibility and support                   | `[JUDGE_SUPPORT_CONTACT]`, `[SUPPORT_HOURS_AND_TIMEZONE]`  |

Keep access free through **16 February 2027 at 17:00 PST / 17 February at 03:00 SAST**. Test the dial-in from judge-relevant origins, including any carrier or international charges, and provide a verified free route. [Official rules](https://twilio.devpost.com/rules)

## Try the interview

1. Sign in to Studio and open **Supplier onboarding — synthetic**. Use the Business Process Discovery profile and the fictional participant already set up for this account. Inspect the pre-seeded completed example before making a call if you want to see the expected artifacts.
2. Create or open a fresh eligible interview and issue a short-lived one-time invitation. Use the expiry shown in Studio. Dial the verified number and enter the code using the phone keypad. Keep the code private. For an expired invite, issue a replacement if Studio allows it. For a consumed invite attached to a completed or ineligible interview, create a fresh interview and issue a new invite. Contact support if the fresh flow fails.
3. Listen to the AI and transcription disclosure. Consent with the disclosed controls if you want to continue. Decline or end the call if you prefer. Use fictional information throughout and follow the caller's consent and stop choices.
4. Role-play the fictional subject matter expert. Describe a requester submitting a supplier request, an SAP duplicate check, Finance verification, an emergency exception requiring Finance and Procurement approval, and emergency approval expiring after 30 days. Answer “I don't know” if asked who enforces expiry. Ask to end when ready.
5. Open the completed interview in Studio. Inspect consent and status, knowledge document, business rules, process workflow, knowledge graph, knowledge gap report, and interview summary, including the transcript once the generation job publishes. Open a rule's claim and jump to the source turn. Look for the unanswered expiry ownership question.
6. Use the claim review view to record a decision or request clarification. If the resulting change requires regeneration, authorize it explicitly in the regeneration view. Inspect the latest artifacts and their previous version, then check the interview trace for discovery and generation status.

## Troubleshooting and accessibility

Use a clean browser session if login fails. Confirm the interview is eligible and use a fresh code if the code is expired, consumed, or locked. If dialing fails, use the published support route and report the region and local time without sending credentials, codes, or personal caller data. If generation is still running, check the trace and return once the job completes. For a failure or uncertain publication, send a redacted symptom and time to support. Avoid repeated calls or repeated regeneration while an attempt is unresolved.

Keep the draft's steps usable with keyboard navigation, visible focus, readable zoom, and screen-reader labels. Check that transcripts and text views explain visual workflow and graph content. Supply an English-captioned video and a seeded Studio walkthrough for judges who prefer a text-based review. Confirm accessible free live testing with the organizer if any judge cannot use the standard dial-in.

## Independent verification before delivery

- Provision a dedicated manager under separate authorization, check it owns only the synthetic project and can view only its scoped evidence, and exclude operator roles, production data, and unrelated interviews.
- From a fresh browser, use the exact draft instructions to test login, session expiry/logout, pre-seeded artifacts, evidence, claim review, and history. Verify an independent account cannot access the project.
- Verify invitation issuance, expiry/replacement, one-time consumption, disclosure, consent and eligible closure. Test the approved region and free calling route. Confirm one bounded generation, optional regeneration, trace access and support response. Use approved test windows and funding.
- Record the deployment identity, date, region, measured call cap, result, support schedule and renewal plan in owner-approved evidence. Confirm the official testing-instructions delivery channel before inserting dedicated credentials. Public repository, video and fixtures retain placeholders. [Judging operations](../release/judging-operations-plan.md)
