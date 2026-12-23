import type { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { aiConfig } from './ai/client';
import * as ai from './ai/features';
import { getDb } from './db';
import { AppError } from './errors';
import { agendaIcs, agendaText } from './export';
import { integrations } from './integrations';
import * as repo from './repo';
import * as S from './schemas';

interface Context {
  db: DatabaseSync;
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

const routes: Record<string, Handler> = {
  'GET status': () => {
    const { model, effort, credential } = aiConfig();
    return { ai: { model, effort, credential }, integrations: integrations() };
  },

  'GET meetings': ({ db, query }) => repo.listMeetings(db, query.get('q') ?? ''),
  'POST meetings': async ({ db, body }) => repo.createMeeting(db, await body(S.meetingCreate)),
  'GET meetings/:id': ({ db, id }) => repo.getMeetingDetail(db, id),
  'PATCH meetings/:id': async ({ db, id, body }) => repo.updateMeeting(db, id, await body(S.meetingUpdate)),
  'DELETE meetings/:id': ({ db, id }) => repo.deleteMeeting(db, id),

  'POST meetings/:id/brief': ({ db, id }) => ai.generateBrief(db, id),
  'POST meetings/:id/agenda': ({ db, id }) => ai.generateAgenda(db, id),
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
  'POST meetings/:id/summary': ({ db, id }) => ai.generateSummary(db, id),
  'POST meetings/:id/email': ({ db, id }) => ai.generateEmail(db, id),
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
  'POST participants/:id/insights': ({ db, id }) => ai.generateInsights(db, id),
};

/**
 * The app has no login, so it only answers requests addressed to a local host name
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
  if (request.headers.get('sec-fetch-site') === 'cross-site' || (origin && new URL(origin).host !== host)) {
    throw new AppError(403, 'FORBIDDEN_ORIGIN', 'Cross-site requests are not allowed.');
  }
}

async function readBody<T>(request: Request, schema: z.ZodType<T>): Promise<T> {
  if (!request.headers.get('content-type')?.includes('application/json')) {
    throw new AppError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Send JSON.');
  }
  const raw = await request.json().catch(() => {
    throw new AppError(400, 'BAD_JSON', 'The request body is not valid JSON.');
  });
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
    const handler = routes[`${request.method} ${parts.join('/')}`];
    if (!handler) throw new AppError(404, 'NOT_FOUND', 'No such endpoint.');
    const result = await handler({
      db: getDb(), id, query: url.searchParams, body: (schema) => readBody(request, schema),
    });
    if (result instanceof Response) return result;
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
