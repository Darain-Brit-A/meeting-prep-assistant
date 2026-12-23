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
`action_items`, `emails`. Child rows cascade when a meeting is deleted. Schema changes are appended to
`MIGRATIONS` in `src/server/db.ts` and tracked with `PRAGMA user_version`.

## AI design

- Prompts live in `ai/prompts.ts`; output shapes in `ai/schemas.ts` (zod, sent as structured output).
- User data is wrapped in `<records>` and declared to be data, not instructions. The model has no tools, and
  nothing it returns is executed or sent anywhere.
- "Previous discussions" come from up to five earlier meetings that share a participant.
- Server checks after generation: quote verification, agenda minutes scaled to the meeting length, owners and
  assignees restricted to real participants.
- Regenerating a summary replaces decisions and untouched AI actions. Actions you added, edited or completed stay.

## Integrations

`src/server/integrations.ts` reports each service's state. Today every one is `connected: false` and offers
hand-offs that need no account access (`src/lib/links.ts`).

To add real sync:

1. Register an OAuth client; keep its ID and secret in server environment variables.
2. Add connect and callback routes with a `state` check; store tokens server side (encrypt them).
3. Request narrow scopes (Calendar events; Gmail drafts).
4. Report `connected: true` only while a stored token works.
5. Zoom, Meet and Teams meeting creation needs each platform's own app registration.
