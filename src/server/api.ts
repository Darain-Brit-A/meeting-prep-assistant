import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { aiConfig } from './ai/client';
import * as ai from './ai/features';
import * as auth from './auth';
import { getDb } from './db';
import { AppError } from './errors';
import { agendaIcs, agendaText } from './export';
import * as google from './google';
import { importIcs } from './import';
import { integrations } from './integrations';
import * as repo from './repo';
import * as S from './schemas';

interface Context {
  db: DatabaseSync;
  /** How the browser addressed this app, e.g. http://localhost:3000. */
  origin: string;
  request: Request;
  id: number;
  query: URLSearchParams;
  body: <T>(schema: z.ZodType<T>) => Promise<T>;
}
type Handler = (context: Context) => unknown;

const file = (content: string, type: string, name: string) =>
  new Response(content, {
    headers: {
      'Content-Type': `${type}; charset=utf-8`,
      'Content-Disposition': `attachment; filename="${name}"`,
    },
  });

const running = new Set<string>();

/** A second identical generation while one is in flight would be billed twice and race to save. */
const exclusive = (name: string, run: Handler): Handler => async (context) => {
  const key = `${name}:${context.id}`;
  if (running.has(key)) throw new AppError(409, 'AI_BUSY', 'This is already being generated. Wait for it to finish.');
  running.add(key);
  try {
    return await run(context);
  } finally {
    running.delete(key);
  }
};

const routes: Record<string, Handler> = {
  'POST login': async ({ request, body }) => auth.login(request, (await body(S.loginPost)).password),
  'POST logout': ({ request }) => auth.logout(request),

  'GET status': ({ db }) => {
    const { model, effort, credential } = aiConfig();
    return { ai: { model, effort, credential }, integrations: integrations(db), passwordRequired: auth.passwordRequired() };
  },

  'GET export': ({ db }) =>
    file(
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          participants: repo.listParticipants(db),
          meetings: repo.listMeetings(db).map((m) => repo.getMeetingDetail(db, m.id)),
        },
        null,
        2,
      ),
      'application/json',
      'meeting-prep-data.json',
    ),

  'GET google/connect': ({ origin, request }) => {
    // A GET skips the cross-site check below, and this one starts something.
    if (request.headers.get('sec-fetch-site') === 'cross-site') {
      throw new AppError(403, 'FORBIDDEN_ORIGIN', 'Cross-site requests are not allowed.');
    }
    return Response.redirect(google.consentUrl(origin), 302);
  },
  'GET google/callback': async ({ db, origin, query }) => {
    const ok = await google.finishSignIn(db, query.get('state') ?? '', query.get('code') ?? '');
    return Response.redirect(`${origin}/integrations?google=${ok ? 'connected' : 'failed'}`, 302);
  },
  'POST google/disconnect': ({ db }) => google.disconnect(db),
  'POST google/calendar/import': exclusive('google-import', ({ db }) => google.importCalendar(db)),
  'POST meetings/:id/google/event': exclusive('google-event', ({ db, id }) => google.saveEvent(db, id)),
  'POST meetings/:id/google/draft': exclusive('google-draft', ({ db, id }) => google.createDraft(db, id)),

  'POST import/ics': async ({ db, body }) => importIcs(db, (await body(S.icsImport)).content),

  'GET meetings': ({ db, query }) => repo.listMeetings(db, query.get('q') ?? ''),
  'POST meetings': async ({ db, body }) => repo.createMeeting(db, await body(S.meetingCreate)),
  'GET meetings/:id': ({ db, id }) => repo.getMeetingDetail(db, id),
  'PATCH meetings/:id': async ({ db, id, body }) => repo.updateMeeting(db, id, await body(S.meetingUpdate)),
  'DELETE meetings/:id': ({ db, id }) => repo.deleteMeeting(db, id),

  'POST meetings/:id/brief': exclusive('brief', ({ db, id }) => ai.generateBrief(db, id)),
  'PUT meetings/:id/brief': async ({ db, id, body }) => repo.editBrief(db, id, (await body(S.briefPut)).content),
  'POST meetings/:id/agenda': exclusive('agenda', ({ db, id }) => ai.generateAgenda(db, id)),
  'PUT meetings/:id/agenda': async ({ db, id, body }) => {
    repo.getMeeting(db, id);
    repo.saveAgenda(db, id, (await body(S.agendaPut)).items);
    return repo.getAgenda(db, id);
  },
  'GET meetings/:id/export': ({ db, id, query }) => {
    const meeting = repo.getMeetingDetail(db, id);
    return query.get('format') === 'ics'
      ? file(agendaIcs(meeting), 'text/calendar', `meeting-${id}.ics`)
      : file(agendaText(meeting), 'text/markdown', `agenda-${id}.md`);
  },
  'PUT meetings/:id/notes': async ({ db, id, body }) => {
    repo.getMeeting(db, id);
    const { notes, transcript } = await body(S.notesPut);
    repo.saveNotes(db, id, notes, transcript);
    return repo.getNotes(db, id);
  },
  'POST meetings/:id/ask': async (context) => {
    const { question } = await context.body(S.askPost);
    return exclusive('ask', ({ db, id }) => ai.answerQuestion(db, id, question))(context);
  },
  'POST meetings/:id/summary': exclusive('summary', ({ db, id }) => ai.generateSummary(db, id)),
  'POST meetings/:id/email': exclusive('email', ({ db, id }) => ai.generateEmail(db, id)),
  'PUT meetings/:id/email': async ({ db, id, body }) => {
    repo.getMeeting(db, id);
    repo.saveEmail(db, id, await body(S.emailPut));
    return repo.getEmail(db, id);
  },
  'POST meetings/:id/actions': async ({ db, id, body }) => repo.createAction(db, id, await body(S.actionCreate)),

  'GET actions': ({ db, query }) => repo.listActions(db, { status: query.get('status') ?? undefined }),
  'PATCH actions/:id': async ({ db, id, body }) => repo.updateAction(db, id, await body(S.actionUpdate)),
  'DELETE actions/:id': ({ db, id }) => repo.deleteAction(db, id),

  'GET participants': ({ db }) => repo.listParticipants(db),
  'POST participants': async ({ db, body }) => repo.createParticipant(db, await body(S.participantCreate)),
  'GET participants/:id': ({ db, id }) => repo.getParticipant(db, id),
  'PATCH participants/:id': async ({ db, id, body }) =>
    repo.updateParticipant(db, id, await body(S.participantUpdate)),
  'DELETE participants/:id': ({ db, id }) => repo.deleteParticipant(db, id),
  'POST participants/:id/insights': exclusive('insights', ({ db, id }) => ai.generateInsights(db, id)),
};

/**
 * With or without a password, only requests addressed to a local host name are answered
 * (blocks DNS rebinding) and refuses cross-site writes (blocks CSRF).
 */
function assertLocalRequest(request: Request) {
  const host = request.headers.get('host') ?? new URL(request.url).host;
  const name = host.replace(/:\d+$/, '').toLowerCase();
  const extra = (process.env.ALLOWED_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
  if (!['localhost', '127.0.0.1', '[::1]', ...extra].includes(name)) {
    throw new AppError(403, 'FORBIDDEN_HOST', 'This host name is not allowed. Add it to ALLOWED_HOSTS.');
  }
  if (request.method === 'GET') return;
  const origin = request.headers.get('origin');
  // A sandboxed or file page sends the origin "null", which is not a URL.
  const foreign = origin !== null && (!URL.canParse(origin) || new URL(origin).host !== host);
  if (request.headers.get('sec-fetch-site') === 'cross-site' || foreign) {
    throw new AppError(403, 'FORBIDDEN_ORIGIN', 'Cross-site requests are not allowed.');
  }
}

/** Comfortably above the largest valid request (a 400,000 character transcript plus notes). */
const MAX_BODY_BYTES = 4_000_000;

/** Counts bytes as they arrive, so a huge body is dropped instead of being held in memory. */
async function readText(request: Request): Promise<string> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of (request.body as unknown as AsyncIterable<Uint8Array> | null) ?? []) {
    size += chunk.byteLength;
    if (size > MAX_BODY_BYTES) throw new AppError(413, 'TOO_LARGE', 'That is too large to save. Split it into parts.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  if (!request.headers.get('content-type')?.includes('application/json')) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send JSON.');
  }
  const text = await readText(request);
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new AppError(400, 'BAD_JSON', 'The request body is not valid JSON.');
  }
  const result = schema.safeParse(raw);
  if (result.success) return result.data;
  const [issue] = result.error.issues;
  const field = issue.path.join('.');
  throw new AppError(422, 'VALIDATION_ERROR', field ? `${field}: ${issue.message}` : issue.message,
    z.flattenError(result.error));
}

export async function handleApi(request: Request): Promise<Response> {
  try {
    assertLocalRequest(request);
    const url = new URL(request.url);
    const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
    let id = 0;
    if (parts.length > 1 && /^\d{1,15}$/.test(parts[1])) {
      id = Number(parts[1]);
      parts[1] = ':id';
    }
    const route = `${request.method} ${parts.join('/')}`;
    if (route !== 'POST login' && !auth.signedIn(request)) {
      throw new AppError(401, 'SIGN_IN', 'Sign in to continue.');
    }
    const handler = routes[route];
    if (!handler) throw new AppError(404, 'NOT_FOUND', 'No such endpoint.');
    const result = await handler({
      db: getDb(), request, id, query: url.searchParams,
      // Behind an HTTPS proxy the browser's address differs in scheme from what the server sees.
      origin: `${request.headers.get('x-forwarded-proto') === 'https' ? 'https:' : url.protocol}//${request.headers.get('host') ?? url.host}`, body: (schema) => readBody(request, schema),
    });
    if (result instanceof Response) return result; // file downloads
    return Response.json({ data: result ?? null }, { status: request.method === 'POST' ? 201 : 200 });
  } catch (error) {
    if (error instanceof AppError) {
      return Response.json(
        { error: { code: error.code, message: error.message, details: error.details } },
        { status: error.status },
      );
    }
    console.error(error);
    return Response.json(
      { error: { code: 'INTERNAL', message: 'Something went wrong on the server.' } },
      { status: 500 },
    );
  }
}
