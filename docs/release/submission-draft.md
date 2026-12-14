# Devpost submission draft

This private draft is ready for content review. Fill the official fields only after approving the exact release, open-source repository, genuine video and judge access. Exact signed-in form labels and additional fields still need verification. [Competition requirements](competition-requirements.md)

## Project and tagline

**Handovr**

Turn expert conversations into structured organizational knowledge.

## Short description

Handovr is a voice-first handover tool that interviews subject matter experts by phone and turns the conversation into evidence-linked workflows, business rules and documentation for review in Studio.

## Inspiration

A handover checklist can capture the normal path and miss the exception that matters. The people who do the work usually know which approval applies, what happens when a check fails, and where an ownership question is still open. We built Handovr so the person taking over can use that knowledge and check where it came from.

## What it does

A knowledge manager creates a project and issues a short-lived interview invitation in Handovr Studio. The expert calls in, hears the AI and transcription disclosure, and gives consent. Handovr asks contextual follow-ups as the expert describes their process, then uses completed interview turns as evidence for structured drafts.

Studio presents a knowledge document, business rules, a process workflow, a knowledge graph, a gap report and an interview summary with transcript access. A reviewer can follow a claim to its source, record a decision and explicitly regenerate affected drafts while retaining history. In the fictional supplier-onboarding walkthrough, a manager can trace a verification rule to the expert’s words and see what still needs clarification.

## How we built it

We chose **Track 1 — The Voice AI Agent**. Twilio Voice and Conversation Relay connect the caller to a Node.js and Fastify application. Signed webhooks handle admission and consent, and a WebSocket carries the admitted conversation. LangGraph orchestrates adaptive discovery. OpenAI adapters return structured proposals that Handovr validates with Zod and applies through TypeScript application policies. PostgreSQL through Neon stores scoped evidence, claim revisions and jobs. React and Vite power Studio, and the release architecture uses Vercel with bounded artifact dispatch. [Architecture](../architecture/overview.md)

## Challenges

A caller can ask to stop while model work is in flight. Handovr records closure durably and fences late updates. Keeping each artifact tied to exact claim revisions and source turns also lets Studio show the evidence that supported a draft, even when a later review changes it.

## Accomplishments

The integrated local Studio journey exercised invitation, admission, consent, contextual discovery, six artifact views, source-turn navigation, review and retained version history using scripted provider transport. Fill in the actual Twilio journey, contextual follow-up and same-interview publication evidence once the frozen release capture has passed independent review. [Demonstration production plan](M6-J-002-demonstration-production-plan.md)

## What’s next

Complete release verification, capture the genuine walkthrough and confirm funded, free access for judging. Beyond this entry we’re interested in additional discovery profiles and ways for teams to review knowledge across multiple interviews.

## Testing and links

- Studio and dedicated testing instructions: `[VERIFIED_STUDIO_URL]` and `[APPROVED_JUDGE_INSTRUCTIONS]`.
- Project’s Twilio number and verified free route: `[VERIFIED_PROJECT_PHONE]` and `[VERIFIED_FREE_CALLING_ROUTE]`.
- Testing help: `[JUDGE_SUPPORT_CONTACT]`.
- Public source and frozen release: `[PUBLIC_REPOSITORY_URL]` and `[FROZEN_SOURCE_SHA]`.
- Public YouTube demonstration: `[VERIFIED_PUBLIC_YOUTUBE_URL]`.
- Optional architecture: `[PUBLIC_ARCHITECTURE_LINK]`.

Use the [fictional judge scenario](M6-J-002-synthetic-interview-scenario.md#judge-test-guide--future-authorized-access) and [operational judge access plan](M6-J-001-judge-access-plan.md) to fill the testing field. Deliver dedicated login details through the approved official testing instructions after confirming their visibility. Add the owner-verified material changes during the event if the project predates it, and any disclosures required by the signed-in form. Use only approved public assets and evidence.
