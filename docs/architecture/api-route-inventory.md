# API route inventory

## M0 implemented

- `GET /health`
- `GET /api/v1/info`

## Planned MVP routes

Authentication:

- `POST /api/auth/login`
- `POST /api/auth/logout`

Projects:

- `GET /api/projects`
- `POST /api/projects`
- `GET /api/projects/:projectId`
- `GET /api/projects/:projectId/interviews`
- `GET /api/projects/:projectId/claims`
- `GET /api/projects/:projectId/discovery`
- `GET /api/projects/:projectId/artifacts`

Interviews:

- `GET /api/interviews/:interviewId`
- `GET /api/interviews/:interviewId/transcript`
- `POST /api/interviews/:interviewId/regenerate`
- `GET /api/interviews/:interviewId/trace`

Review:

- `POST /api/claims/:claimId/review`
- `GET /api/artifacts/:artifactId`

Voice:

- `POST /api/voice/inbound`
- `POST /api/voice/status`
- `WS /api/voice/stream`

M0 intentionally does not implement placeholder mutation routes or misleading success responses.

## M1 implemented when voice is enabled

- POST /api/voice/inbound
- POST /api/voice/admission
- POST /api/voice/consent
- POST /api/voice/status
- POST /api/voice/end
- WSS /api/voice/stream
- GET /api/internal/voice-dispatch (bearer authenticated)

The voice paths use Twilio signatures. The operator CLI creates synthetic
interviews and invites without exposing a public creation route.
