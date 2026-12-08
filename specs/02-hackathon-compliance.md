# Hackathon compliance and submission strategy
HND-COMP-001 | Proposed | 2026-12-08

## Sources
Reviewed 2026-12-08:
- https://twilio.devpost.com/
- https://twilio.devpost.com/rules
- https://twilio.devpost.com/resources
- https://twilio.devpost.com/details/faqs

## Entry
Track 1 Voice AI Agent. Official deadline 2027-01-25 17:00 PST (2027-01-26 03:00 SAST); internal target Jan 20. Scheduled winners Feb 19. Owner confirms registration and eligibility; retain evidence and recheck ownership and sponsor restrictions before entry. Use only original work and correctly licensed dependencies. Do not reuse employer IP or real enterprise data. Confirm new-work rules against original project history before submission.

## Compliance matrix
- Live interactive call using eligible Twilio integration: Conversation Relay proposed; M1 live evidence.
- Public repository with recognized open-source license visible on repository page: release owner to approve MIT or alternative and switch private repository to public after secret scan. Currently private; do not publish credentials.
- English description, instructions, real call footage; public YouTube video strictly under 180 seconds.
- Working dial-in number and judge login/testing instructions; free unrestricted judge access through judging. Dedicated synthetic environment, renewable test invitation, no personal accounts or paid subscription; ensure budgets do not accidentally exclude judges.
- Optional architecture diagram: include.
- Freeze submitted repo/app/video after deadline; preserve immutable release SHA and deployment. Further feature work in separate fork until winners announced. Recheck official rules and FAQ before release.
- Owner confirms $20 Twilio promotional credit, account and South African call availability; monitor actual charges and judge-access budget.

## Judging strategy
Five equal criteria: implementation (real calls, latency, interruptions), design (natural turn-taking and evidence UI), impact (knowledge continuity), innovation (adaptive gap/exception discovery rather than Q&A), presentation (live call plus artifacts). Demonstrate one coherent scenario; quantify measured performance only.

## Demo storyboard (170s)
0–12 live call already connected; 12–30 problem and setup context; 30–85 interviewer uncovers exception, caller interrupts/corrects, interviewer follows up; 85–125 actual persisted transcript, workflow and rule with evidence; 125–145 contradiction/gap and reviewer action; 145–160 architecture and Twilio; 160–170 value and close. Use actual call footage, truthful edits, synthetic participants/data, no unlicensed music. If artifact generation is edited for time label elapsed time. No fabricated audio.
## Release evidence checklist
Registration, eligibility check, license and dependency notices, secret scan, public repo URL, immutable SHA, hosted app, live phone number, judge credentials delivered through submission instructions, live acceptance logs, evaluation report, video URL/runtime, description and architecture, funding/uptime through judging, release owner signoff. All pending.


## Infrastructure decision amendment — 2026-12-08
See [06 Infrastructure decisions](06-infrastructure-decisions.md) for the controlling Neon/Vercel architecture and owner-confirmed provisioning status. Interview duration targets are conditional on M1 verified function limits; no permanent worker or in-memory authoritative state on Vercel. No provider deployment or end-to-end call acceptance is implied.
