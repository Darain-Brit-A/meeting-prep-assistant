# Meeting Prep Assistant

A local workspace for preparing meetings: AI briefs, participant profiles, timed agendas, notes and
transcript summaries, action items, follow-up emails, questions about past meetings, calendar import,
optional Google Calendar and Gmail drafts, and optional password protection.

## Quick start

Requires Node.js 24 or newer (it uses the built-in `node:sqlite`; no database server, no native modules).

```
npm install
cp .env.example .env.local      # PowerShell: Copy-Item .env.example .env.local
npm run dev                     # http://localhost:3000
```

### Connect the AI

Everything except the AI buttons works without this. Use one of:

- `ant auth login` (browser sign-in to the Claude Console; [install the CLI](https://platform.claude.com/docs/en/cli-sdks-libraries/cli/quickstart)), or
- uncomment and set `ANTHROPIC_API_KEY` in `.env.local`.

Keep the key line commented out if you use the sign-in. Restart the app after changing it.
API usage is billed to your Console organisation. The default model, Claude Opus 5.6, requires 30-day data retention.

### Try it without a key

`npm run fake-ai` starts a stand-in for the API that returns text clearly marked `[fake]`. In a second terminal:

```powershell
$env:ANTHROPIC_BASE_URL='http://127.0.0.1:4010'; $env:ANTHROPIC_API_KEY='fake'; $env:DATABASE_PATH='./data/demo.db'; npm run dev
```

## Using it

1. **New meeting**: title, time, objective, background, location or video link, participants.
2. **Brief**: purpose, background, previous discussions, talking points, questions, challenges, outcomes, next steps. Editable and downloadable; lines you change lose their source label.
3. **Participants**: record what you know; get a summary and suggested topics.
4. **Agenda**: generate, edit, reorder, then export as Markdown or `.ics`.
5. **Notes**: paste notes or a transcript, or upload a `.txt`, `.vtt` or `.srt` file; extract a summary, decisions and action items.
6. **Follow-up**: track actions and draft an email. Open it in Gmail or your mail app; the app never sends anything.

7. **Ask**: ask a question about a meeting and its history. Quotes are checked against your records; nothing is saved.

On **Calendar**, **Import .ics** adds meetings and guests from an exported calendar or invitation. Events already
imported are skipped, and cancelled ones are left out. Repeating events come in once, on their first date.

**Schedule follow-up** on a meeting starts a new one with the same people. **Settings** downloads all your data as JSON.

The Workspace, Calendar, History and Action items pages give the overview.

### How to read AI output

- **Highlighted** words are copied from what you typed (at least 12 characters, or a whole field). The server
  confirms they occur there; earlier AI summaries do not count. The sentence beside a quote is still AI wording,
  so check that it follows. The whole sentence
  around a quote is shown, and a quote that leaves a "not", "never" or similar behind in that sentence is
  refused (English only; a denial in the next sentence is not caught).
- **Dotted underline** marks a suggestion.
- **Previous discussions** are listed only when quoted from the notes, transcript or your own actions of an
  earlier meeting. Very long ones are shortened to 40,000 characters each, mostly keeping the end.
- Participant summaries keep only points backed by a real quote. The app never looks people up.
- Decisions and actions without a matching quote are flagged "check it".

## Google Calendar and Gmail (optional)

1. In [Google Cloud Console](https://console.cloud.google.com/), create a project and enable the Google Calendar
   API and the Gmail API.
2. Set up the OAuth consent screen and add yourself as a test user.
3. Create an OAuth client of type **Desktop app**.
4. Put its ID and secret in `.env.local` as `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, restart, then choose
   **Connect Google** in Settings.

You can then import the next 30 days (at most 1,000 events), save a meeting to your calendar (no guests are added,
so nobody is emailed) and put a saved follow-up in your Gmail drafts. The app never sends mail, although Google's
`gmail.compose` permission would technically allow it. **Disconnect** removes and revokes the sign-in.
While the consent screen is in testing mode, Google ends the sign-in after about a week; connect again.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | | API credential (server only) |
| `AI_MODEL` | `claude-opus-5-6` | Any Claude model with structured outputs |
| `AI_EFFORT` | `medium` | `low` to `max`, or `none` for models without effort (e.g. Haiku 4.5) |
| `AI_MAX_TOKENS` | `16000` | Output limit per request |
| `AI_FALLBACKS` | `on` | Server-side refusal fallbacks on supported models |
| `APP_PASSWORD` | | Require this password before any data is shown |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | | Enables the Google connection |
| `DATABASE_PATH` | `./data/meetings.db` | SQLite file. Back it up by copying it while the app is stopped |
| `ALLOWED_HOSTS` | | Extra host names allowed to call the API |

## Scripts

`npm test`, `npm run test:e2e`, `npm run lint`, `npm run typecheck`, `npm run build`, `npm start`.

`test:e2e` drives the built app in your installed Chrome against the fake API and an in-memory database.

## Security and privacy

- The server listens on 127.0.0.1 only. There is no password unless you set `APP_PASSWORD`. It is one shared
  password, not user accounts: sessions last seven days, signing out ends all of them, and ten wrong guesses block sign-in for 15 minutes.
  To reach the app over a network, also put it behind HTTPS and list the host name in `ALLOWED_HOSTS`.
- The Google sign-in token is stored unencrypted in the database. It is not part of the data download.
- API requests with another host name or from another site are refused.
- A Content-Security-Policy is set, request bodies are capped at 4 MB, and one AI generation per item runs at a time.
- Data is stored unencrypted in the SQLite file.
- Generating sends the relevant meeting, participant and note text to the Anthropic API.

## Limitations

- The Google connection is tested against a stand-in, not yet against a real Google account.
- Google sync is on demand, not automatic. Zoom, Teams and other video platforms are not connected.
- Invitations that use Windows time zone names (some Outlook files) are read as your local time.
- Built for one person's workload: lists are not paginated.
- The automated tests use fake services, so they do not judge the quality of real model output.
