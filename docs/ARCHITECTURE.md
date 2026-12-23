# Architecture

```
Browser (React client pages)
  -> /api/*  one catch-all route, src/app/api/[...path]/route.ts
     -> src/server/api.ts        route table, host/origin guard, zod validation, errors
        -> repo.ts               SQL over node:sqlite (db.ts holds migrations)
        -> ai/features.ts        builds records, calls the model, verifies output
           -> ai/client.ts       Anthropic SDK, structured outputs, error mapping
```

`src/lib` is shared with the browser (types, date helpers, calendar and mail links). `src/server` is server only.

## API

Success is `{ "data": ... }`; failure is `{ "error": { "code", "message", "details"? } }`.
Writes need `Content-Type: application/json` when they carry a body.

| Method and path | Purpose |
|---|---|
| `GET /api/status` | Model settings and integration state |
| `POST /api/login`, `POST /api/logout` | Password sessions (only when `APP_PASSWORD` is set) |
| `POST /api/import/ics` | Create meetings from a calendar file |
| `POST /api/meetings/:id/ask` | Answer a question from the records |
| `GET /api/google/connect`, `GET /api/google/callback`, `POST /api/google/disconnect` | Google sign-in |
| `POST /api/google/calendar/import` | Import the next 30 days |
| `POST /api/meetings/:id/google/event`, `.../google/draft` | Save to Google Calendar, create a Gmail draft |
| `GET /api/meetings?q=` , `POST /api/meetings` | List/search, create |
| `GET`/`PATCH`/`DELETE /api/meetings/:id` | Full detail, edit, delete |
| `POST`/`PUT /api/meetings/:id/brief` | Generate, edit (only unchanged lines keep a source label) |
| `GET /api/export` | Download all data as JSON |
| `POST`/`PUT /api/meetings/:id/agenda` | Generate, save |
| `GET /api/meetings/:id/export?format=md|ics` | Download agenda or calendar file |
| `PUT /api/meetings/:id/notes`, `POST .../summary` | Save notes, summarise and extract |
| `POST`/`PUT /api/meetings/:id/email` | Draft, save |
| `POST /api/meetings/:id/actions` | Add action |
| `GET /api/actions?status=open|done`, `PATCH`/`DELETE /api/actions/:id` | Track actions |
| `GET`/`POST /api/participants`, `GET`/`PATCH`/`DELETE /api/participants/:id` | Profiles |
| `POST /api/participants/:id/insights` | Summary and topics |

## Data

`participants`, `meetings`, `meeting_participants`, `briefs`, `agenda_items`, `notes`, `decisions`,
`action_items`, `emails`, `connections` (OAuth refresh token). Child rows cascade when a meeting is deleted. Schema changes are appended to
`MIGRATIONS` in `src/server/db.ts` and tracked with `PRAGMA user_version`.

## AI design

- Prompts live in `ai/prompts.ts`; output shapes in `ai/schemas.ts` (zod, sent as structured output).
- User data is wrapped in `<records>` and declared to be data, not instructions. The model has no tools, and
  nothing it returns is executed or sent anywhere.
- "Previous discussions" come from up to five earlier meetings that share a participant.
- Server checks after generation: quote verification, agenda minutes scaled to the meeting length, owners and
  assignees restricted to real participants.
- Regenerating a summary replaces decisions and untouched AI actions. Actions you added, edited or completed stay. Changing an AI action's owner, date or status keeps it labelled as AI wording; only new wording counts as your own record.

## Integrations

`src/server/google.ts` is the whole Google connection: authorisation code flow with PKCE and a single-use
`state`, scopes `calendar.events` and `gmail.compose`, refresh token in `connections`, access token held in
memory, responses validated with zod. `integrations.ts` reports `connected: true` only while a token is stored;
a token Google rejects is deleted. `GOOGLE_BASE_URL` points every call at a stand-in for tests.

Zoom, Meet and Teams meeting creation is not built; each needs its own app registration. Video links are
stored and recognised only.

## Times

A meeting stores a wall-clock date and time plus an optional IANA zone. `src/lib/time.ts` converts to an
instant for calendar files, Google events and "is it past". Without a zone the time means the reader's own.
