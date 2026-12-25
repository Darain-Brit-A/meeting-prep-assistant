import { createHash, randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import type { IcsEvent } from '@/lib/ics';
import { isTimeZone, zonedToUtc } from '@/lib/time';
import { AppError } from './errors';
import { importEvents } from './import';
import * as repo from './repo';

/** Calendar events (read and add) and Gmail drafts. Nothing here ever sends mail. */
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/gmail.compose',
];

const HOSTS = {
  consent: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  revoke: 'https://oauth2.googleapis.com/revoke',
  calendar: 'https://www.googleapis.com/calendar/v3/calendars/primary/events',
  drafts: 'https://gmail.googleapis.com/gmail/v1/users/me/drafts',
};

/** GOOGLE_BASE_URL redirects every call to a stand-in server, for tests. */
const endpoint = (name: keyof typeof HOSTS) =>
  process.env.GOOGLE_BASE_URL ? process.env.GOOGLE_BASE_URL + new URL(HOSTS[name]).pathname : HOSTS[name];

export const googleConfigured = () => Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);

const storedToken = (db: DatabaseSync) =>
  (db.prepare("SELECT secret FROM connections WHERE provider = 'google'").get() as { secret: string } | undefined)?.secret;

export const googleConnected = (db: DatabaseSync) => googleConfigured() && Boolean(storedToken(db));

const forget = (db: DatabaseSync) => db.prepare("DELETE FROM connections WHERE provider = 'google'").run();

/** Sign-ins in progress: state -> what is needed to finish one. */
const pending = new Map<string, { verifier: string; redirectUri: string; expires: number }>();
const access = new WeakMap<DatabaseSync, { token: string; expires: number; refresh: string }>();

function requireConfig() {
  if (!googleConfigured()) {
    throw new AppError(503, 'GOOGLE_NOT_CONFIGURED', 'Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local first.');
  }
  return { client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET! };
}

export function consentUrl(origin: string): string {
  const { client_id } = requireConfig();
  const state = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  const redirectUri = `${origin}/api/google/callback`;
  // Any page can make the browser ask for this, so only the newest few are kept.
  while (pending.size >= 20) pending.delete(pending.keys().next().value!);
  pending.set(state, { verifier, redirectUri, expires: Date.now() + 10 * 60_000 });
  return `${endpoint('consent')}?${new URLSearchParams({
    client_id,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: SCOPES.join(' '),
    state,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent',
  })}`;
}

const tokenSchema = z.object({ access_token: z.string(), expires_in: z.number(), refresh_token: z.string().optional() });

async function send(url: string, init: RequestInit) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new AppError(502, 'GOOGLE_UNREACHABLE', 'Could not reach Google. Check your connection and retry.');
  }
}

const requestToken = (fields: Record<string, string>) =>
  send(endpoint('token'), { method: 'POST', body: new URLSearchParams({ ...requireConfig(), ...fields }) });

/** True when the sign-in completed. An unknown or reused state is refused. */
export async function finishSignIn(db: DatabaseSync, state: string, code: string): Promise<boolean> {
  const started = pending.get(state);
  pending.delete(state);
  if (!started || started.expires < Date.now() || !code) return false;
  const response = await requestToken({
    grant_type: 'authorization_code', code, redirect_uri: started.redirectUri, code_verifier: started.verifier,
  });
  if (!response.ok) return false;
  const token = tokenSchema.parse(await response.json());
  if (!token.refresh_token) return false;
  db.prepare(
    `INSERT INTO connections (provider, secret) VALUES ('google', ?)
     ON CONFLICT (provider) DO UPDATE SET secret = excluded.secret, updated_at = datetime('now')`,
  ).run(token.refresh_token);
  return true;
}

export async function disconnect(db: DatabaseSync) {
  const refresh = storedToken(db);
  forget(db);
  access.delete(db);
  if (!refresh) return { revoked: true };
  // The local copy is already gone. Google answers 400 for a token that no longer works.
  const revoked = await send(endpoint('revoke'), { method: 'POST', body: new URLSearchParams({ token: refresh }) })
    .then((response) => response.ok || response.status === 400, () => false);
  return { revoked };
}

const reconnect = () => new AppError(409, 'GOOGLE_RECONNECT', 'Google access has ended. Connect your account again in Settings.');

async function accessToken(db: DatabaseSync): Promise<string> {
  requireConfig();
  const refresh = storedToken(db);
  if (!refresh) throw reconnect();
  const cached = access.get(db);
  if (cached && cached.refresh === refresh && cached.expires > Date.now()) return cached.token;
  const response = await requestToken({ grant_type: 'refresh_token', refresh_token: refresh });
  if (response.status === 400 || response.status === 401) {
    forget(db);
    throw reconnect();
  }
  if (!response.ok) throw new AppError(502, 'GOOGLE_ERROR', `Google returned an error (${response.status}).`);
  const token = tokenSchema.parse(await response.json());
  access.set(db, { token: token.access_token, expires: Date.now() + (token.expires_in - 60) * 1000, refresh });
  return token.access_token;
}

async function google<T>(db: DatabaseSync, url: string, schema: z.ZodType<T>, method = 'GET', body?: unknown): Promise<T> {
  const response = await send(url, {
    method,
    headers: { authorization: `Bearer ${await accessToken(db)}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401) {
    access.delete(db);
    throw reconnect();
  }
  if (response.status === 404 || response.status === 410) {
    throw new AppError(502, 'GOOGLE_GONE', 'Google could not find that item.');
  }
  if (!response.ok) {
    throw new AppError(502, 'GOOGLE_ERROR',
      response.status === 403 ? 'Google refused. Check that the Calendar and Gmail APIs are enabled for your project.'
        : `Google returned an error (${response.status}).`);
  }
  return schema.parse(await response.json());
}

const when = z.object({ date: z.string().optional(), dateTime: z.string().optional(), timeZone: z.string().optional() });
const eventSchema = z.object({
  id: z.string(),
  iCalUID: z.string().optional(),
  status: z.string().optional(),
  summary: z.string().optional(),
  description: z.string().optional(),
  location: z.string().optional(),
  hangoutLink: z.string().optional(),
  start: when.optional(),
  end: when.optional(),
  recurringEventId: z.string().optional(),
  attendees: z.array(z.object({
    email: z.string().optional(), displayName: z.string().optional(), resource: z.boolean().optional(), self: z.boolean().optional(),
  })).optional(),
});

/** Wall-clock date and time of an instant in a zone. */
function wallClock(instant: Date, timeZone: string) {
  const text = new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short', timeStyle: 'short' }).format(instant);
  const [date, time] = text.split(' ');
  return { date, time };
}

function toIcsEvent(e: z.infer<typeof eventSchema>): IcsEvent | null {
  if (e.status === 'cancelled' || !e.start) return null;
  const zone = isTimeZone(e.start.timeZone ?? '') ? e.start.timeZone! : 'UTC';
  const starts = e.start.dateTime ? new Date(e.start.dateTime) : null;
  if (!starts && !e.start.date) return null;
  const at = starts ? wallClock(starts, zone) : { date: e.start.date!, time: '09:00' };
  const length = starts && e.end?.dateTime ? Math.round((Date.parse(e.end.dateTime) - starts.getTime()) / 60_000) : 30;
  const description = (e.description ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^<>]+>/g, '');
  return {
    uid: `google:${e.id}`,
    title: e.summary?.trim() || 'Untitled meeting',
    ...at,
    timezone: starts ? zone : '',
    durationMinutes: Math.min(1440, Math.max(5, length)),
    description,
    location: e.location ?? '',
    videoUrl: e.hangoutLink ?? '',
    recurring: Boolean(e.recurringEventId),
    attendees: (e.attendees ?? [])
      .filter((a) => a.email && !a.resource && !a.self)
      .map((a) => ({ email: a.email!, name: a.displayName?.trim() || a.email!.split('@')[0] })),
  };
}

/** The next 30 days of the primary calendar. */
export async function importCalendar(db: DatabaseSync) {
  const query = new URLSearchParams({
    timeMin: new Date().toISOString(),
    timeMax: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '100',
  });
  const page = z.object({ items: z.array(eventSchema).default([]), nextPageToken: z.string().optional() });
  const items: z.infer<typeof eventSchema>[] = [];
  // Ten pages is far beyond any real month, and stops a runaway loop.
  for (let count = 0; count < 10; count++) {
    const next = await google(db, `${endpoint('calendar')}?${query}`, page);
    items.push(...next.items);
    if (!next.nextPageToken) break;
    query.set('pageToken', next.nextPageToken);
  }
  // Events this app added to Google Calendar are already meetings here.
  const own = new Set(db.prepare("SELECT google_event_id AS id FROM meetings WHERE google_event_id <> ''").all().map((r) => r.id));
  // A one-off event may already be here from an .ics file, which knows it by its iCalendar UID.
  const inFile = db.prepare('SELECT 1 FROM meetings WHERE external_id = ?');
  const events = items
    .filter((e) => !own.has(e.id) && !(e.iCalUID && !e.recurringEventId && inFile.get(e.iCalUID)))
    .map(toIcsEvent)
    .filter((e) => e !== null);
  return importEvents(db, events);
}

/** Creates the event, or updates the one created before. No guests are added, so Google emails nobody. */
export async function saveEvent(db: DatabaseSync, meetingId: number) {
  const meeting = repo.getMeeting(db, meetingId);
  const zone = meeting.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const start = zonedToUtc(meeting.date, meeting.time, zone);
  const moment = (date: Date) => ({ dateTime: date.toISOString(), timeZone: zone });
  const row = db.prepare('SELECT google_event_id AS id FROM meetings WHERE id = ?').get(meetingId) as { id: string };
  const write = (existing: string) => google(
    db,
    `${endpoint('calendar')}${existing ? `/${encodeURIComponent(existing)}` : ''}?sendUpdates=none`,
    z.object({ id: z.string(), htmlLink: z.string().optional() }),
    existing ? 'PATCH' : 'POST',
    {
      summary: meeting.title,
      description: [meeting.objective, meeting.videoUrl].filter(Boolean).join('\n\n'),
      location: meeting.location,
      start: moment(start),
      end: moment(new Date(start.getTime() + meeting.durationMinutes * 60_000)),
    },
  );
  const saved = await write(row.id).catch((error) => {
    // Deleted in Google Calendar since it was saved: make it again.
    if (row.id && error instanceof AppError && error.code === 'GOOGLE_GONE') return write('');
    throw error;
  });
  db.prepare('UPDATE meetings SET google_event_id = ? WHERE id = ?').run(saved.id, meetingId);
  return { link: saved.htmlLink ?? '' };
}

const header = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();
const encodedWord = (value: string) =>
  /^[\x20-\x7e]*$/.test(value) ? value : `=?UTF-8?B?${Buffer.from(value).toString('base64')}?=`;

export async function createDraft(db: DatabaseSync, meetingId: number) {
  repo.getMeeting(db, meetingId);
  const email = repo.getEmail(db, meetingId);
  if (!email) throw new AppError(422, 'NO_DRAFT', 'Save the follow-up email first.');
  const mime = [
    `To: ${header(email.recipients)}`,
    `Subject: ${encodedWord(header(email.subject))}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(email.body).toString('base64').replace(/.{76}/g, '$&\r\n'),
  ].join('\r\n');
  await google(db, endpoint('drafts'), z.object({ id: z.string() }), 'POST', {
    message: { raw: Buffer.from(mime).toString('base64url') },
  });
  return { created: true };
}
