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
