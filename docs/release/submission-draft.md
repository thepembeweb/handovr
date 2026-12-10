# Devpost submission draft

Use only after verifying the exact deployed candidate, public licensed repository, video and testing details. Replace brackets through the official release process after approval.

## Project and tagline

**Handovr**

**Human expertise. Captured.**

## Short description

Handovr interviews subject matter experts by phone, turns their answers into evidence-linked business knowledge, and gives knowledge managers a place to review it.

## Inspiration

A handover checklist can capture the normal path and miss the exception that matters. The people who do the work often know which rule applies, which two teams really approve a shortcut, and which step has no owner. We built Handovr to turn that conversation into material the next person can verify and maintain.

## What it does

A Knowledge Manager creates a project and issues a short-lived interview invitation. The expert calls in, hears the AI and transcription disclosure, and gives consent. The interviewer asks focused follow-ups as the expert describes the process. The application uses completed interview turns as evidence, records gaps and flags potential contradictions.

Studio presents a knowledge document, business rules, a process workflow, a knowledge graph, a knowledge gap report, and an interview summary, including the transcript. A reviewer can follow a claim to its source, record a decision, and explicitly regenerate after a change while retaining history. In the fictional supplier-onboarding scenario, the interview can capture a dual approval and a 30-day expiry while leaving enforcement ownership open.

## How we built it

We chose **Track 1 — The Voice AI Agent** and integrated Twilio Conversation Relay for real-time speech recognition, speech synthesis and turn-taking. Signed webhooks handle admission and consent. The WebSocket connects the admitted call to a Fastify application. LangGraph orchestrates adaptive discovery and OpenAI adapters supply structured proposals. TypeScript and Zod enforce typed boundaries. Application policies control transactional changes, and Neon PostgreSQL stores scoped evidence, revisions and jobs. A React and Vite Studio runs on Vercel, with bounded dispatch for artifact generation. [Architecture](../architecture/overview.md)

## Challenges, accomplishments and lessons

A caller may stop while model work is in flight. We made closure durable and fenced late proposals and publication attempts. We also kept each draft tied to exact claim revisions and source turns so later review and regeneration retain traceability. The main lesson was that schema and provenance checks can verify structure and authority, while people still decide whether the evidence supports a claim.

The scripted journey exercises admission, consent, discovery, artifact publication, human review, regeneration and history with disposable PostgreSQL. Controlled staging added scoped admission and consent evidence. Integrated live overlap, audible response timing, silence closure, and real-model quality remain release gates in this draft. Update this section only with accepted evidence for the frozen release.

## What's next

Complete workload-specific model selection and human quality review, verify the live telephone and support paths on the release candidate, and fund judge access. Possible later work includes longer interview continuity, additional discovery profiles and knowledge reconciliation across experts.

## Testing and links

- Use Studio at `[VERIFIED_STUDIO_URL]` and `[VERIFIED_JUDGE_DIAL_IN]`.
- Use the free route and support contact at `[VERIFIED_FREE_CALLING_ROUTE]` and `[JUDGE_SUPPORT_CONTACT]`.
- Read the testing instructions at `[APPROVED_JUDGE_INSTRUCTIONS]`. Dedicated login details delivered through the authorized official testing instructions.
- Find the public repository and exact source at `[PUBLIC_REPOSITORY_URL]`, `[FROZEN_SOURCE_SHA]`.
- Watch the public YouTube video at `[VERIFIED_PUBLIC_YOUTUBE_URL]`.
- See the architecture at `[PUBLIC_ARCHITECTURE_LINK]`.

Use the [judge-access draft](../runbooks/m6-judge-access.md) to fill the testing field. Before finalizing, add the owner-verified description of material changes during the event if the original project predates it, any required disclosures from the form, and only approved evidence or assets. Keep credentials and private operational material out of any publicly visible fields.
