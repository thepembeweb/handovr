# Handovr — Hackathon demo video
HND-DEMO-001 | v1.0 | 2026-12-08 | Planning baseline

## Objective
Demonstrate a real Twilio telephone interview that discovers previously undocumented business knowledge and produces structured, evidence-linked, human-reviewable artifacts. Target video runtime 170 seconds (2:50); hard submission gate strictly under 180 seconds, including titles and credits. Sources: https://twilio.devpost.com/rules and https://twilio.devpost.com/details/faqs. Recheck current official rules before submission.

## Storyboard
| Video time | Content | Evidence |
|---|---|---|
| 0:00–0:15 | Open with real inbound call to Handovr | Actual call footage and audible adaptive response |
| 0:15–0:30 | Explain institutional knowledge loss and project objective | Brief product introduction |
| 0:30–1:25 | Show focused supplier onboarding interview | Follow-up on emergency exception, dual approval, 30-day expiry and unknown monitoring ownership |
| 1:25–2:05 | Show generated document, business rules, workflow and knowledge graph | Actual persisted artifacts with claim and transcript references |
| 2:05–2:25 | Show knowledge gap and human validation | Click source evidence, review a claim, show persisted review |
| 2:25–2:40 | Explain architecture | Twilio Conversation Relay, Vercel, LangGraph/OpenAI, Neon PostgreSQL |
| 2:40–2:50 | Business impact and close | Human expertise. Captured. |

## Live interview scope
Target a focused 2–3 minute demo interview using synthetic supplier onboarding facts; this is a proposed demo target, not a universal product limit or competition requirement. The video may cut nonessential waits and portions of the real call; label elapsed processing time when edited. Do not imply the full interview fits within the on-screen interview segment. The recording must show actual integrated behavior, not a staged mock presented as live. AI/transcription disclosure and consent must occur before discovery, even if abbreviated in the video. Do not invent evidence, coach the agent with hidden answers, or hardcode scenario-specific discovery behavior. Keep generic transfer tests.

## Vercel implications
A short demonstration reduces exposure to function duration limits but does not prove deployment compatibility. M1 must verify actual plan/runtime, persistent WSS, signed Twilio admission, interruption behavior, graceful termination with a safety margin and durable state. Broader interview duration remains governed by spec 06; no silent reduction of general MVP scope. Do not assume automatic WebSocket reconnection. The judge-accessible app and number must remain usable throughout judging, independent of the video.

## Production and submission gates
- Real deployed call using the provisioned Twilio number; valid consent, adaptive follow-up and gap discovery.
- Actual Neon-persisted artifacts and evidence links; human review persisted.
- Synthetic data only; redact credentials, invite codes, personal details and logs. Obtain participant consent for publication of demo footage.
- English narration/captions; readable UI; public YouTube video; no unlicensed assets.
- Verify final exported runtime <180 seconds; target 170 seconds. Check audio clarity, captions, links and judge access.
- Include public licensed repository, deployed app, dial-in instructions, judge credentials via appropriate submission channel, architecture and release SHA.
- Recheck official rules, record release evidence and freeze submitted version as required.
- Internal release target 2027-01-20. Official deadline and other competition constraints remain governed by spec 02.

## Relationship to other specifications
This document refines the storyboard in spec 02 and the demo planning in spec 01. Spec 06 controls infrastructure and interview duration safety; spec 04 controls implementation milestones. No live acceptance or video production has been completed by this planning commit.
