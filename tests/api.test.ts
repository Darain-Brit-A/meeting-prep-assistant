import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ActionItem, AgendaItem, Brief, MeetingDetail, MeetingSummary, Participant } from '@/lib/types';
import { handleApi } from '@/server/api';
import { openDatabase, setDb } from '@/server/db';
import { startFakeAnthropic } from './fake-anthropic.mjs';

let fake: { url: string; close: () => void; state: { mode: string | number; requests: Record<string, never>[] } };

beforeAll(async () => {
  fake = await startFakeAnthropic();
  process.env.ANTHROPIC_BASE_URL = fake.url;
  process.env.ANTHROPIC_API_KEY = 'test-key';
  delete process.env.ANTHROPIC_AUTH_TOKEN;
});
afterAll(() => fake.close());
beforeEach(() => {
  setDb(openDatabase(':memory:'));
  fake.state.mode = 'ok';
  fake.state.requests.length = 0;
});

async function call<T = never>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const response = await handleApi(
    new Request(`http://localhost:3000/api/${path}`, {
      method,
      headers: { host: 'localhost:3000', ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? (method === 'GET' ? undefined : '') : typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
  const text = await response.text();
  const json = response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : null;
  return { status: response.status, data: json?.data as T, error: json?.error as { code: string; message: string }, text };
}

async function seed() {
  const ada = (await call<Participant>('POST', 'participants', {
    name: 'Ada Lovelace', email: 'ada@example.com', jobTitle: 'CTO', background: 'Leads the platform team.',
  })).data;
  const meeting = (await call<MeetingDetail>('POST', 'meetings', {
    title: 'Roadmap review', date: '2030-01-10', time: '14:00', durationMinutes: 45,
    objective: 'Agree the Q1 roadmap', participantIds: [ada.id],
  })).data;
  return { ada, meeting };
}

describe('meetings', () => {
  it('creates, edits, searches and deletes', async () => {
    const { meeting } = await seed();
    expect(meeting.participants.map((p) => p.name)).toEqual(['Ada Lovelace']);

    const edited = await call<MeetingDetail>('PATCH', `meetings/${meeting.id}`, {
      title: 'Roadmap decision', videoUrl: 'https://meet.google.com/abc-defg-hij',
    });
    expect(edited.data).toMatchObject({ title: 'Roadmap decision', durationMinutes: 45, objective: 'Agree the Q1 roadmap' });
    expect(edited.data.participants).toHaveLength(1);

    expect((await call<MeetingSummary[]>('GET', 'meetings?q=lovelace')).data).toHaveLength(1);
    expect((await call<MeetingSummary[]>('GET', 'meetings?q=%25')).data).toHaveLength(0);

    expect((await call('DELETE', `meetings/${meeting.id}`)).status).toBe(200);
    expect((await call('GET', `meetings/${meeting.id}`)).status).toBe(404);
  });

  it('rejects invalid input without saving it', async () => {
    const base = { title: 'x', date: '2030-02-30', time: '10:00' };
    expect((await call('POST', 'meetings', base)).status).toBe(422);
    expect((await call('POST', 'meetings', { ...base, date: '2030-02-01', videoUrl: 'javascript:alert(1)' })).status).toBe(422);
    expect((await call('POST', 'meetings', { ...base, date: '2030-02-01', participantIds: [99] })).status).toBe(422);
    expect((await call('POST', 'meetings', '{oops')).error.code).toBe('BAD_JSON');
    expect((await call<MeetingSummary[]>('GET', 'meetings')).data).toEqual([]);
  });

  it('refuses cross-site writes and unknown hosts', async () => {
    expect((await call('POST', 'participants', { name: 'Eve' }, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await call('GET', 'participants', undefined, { host: 'evil.example' })).status).toBe(403);
    expect((await call('POST', 'participants', { name: 'Ok' }, { origin: 'http://localhost:3000' })).status).toBe(201);
  });
});

describe('AI brief and participants', () => {
  it('keeps the "from your records" label only for quotes that exist', async () => {
    const { meeting } = await seed();
    const brief = await call<Brief>('POST', `meetings/${meeting.id}/brief`);
    expect(brief.status).toBe(201);
    expect(brief.data.content.purpose.basis).toBe('provided');
    expect(brief.data.content.background[0]).toMatchObject({ basis: 'suggested', evidence: '' });
    expect(brief.data.content.previousDiscussions).toEqual([]);
    const [summary] = (await call<MeetingSummary[]>('GET', 'meetings')).data;
    expect(summary.readiness.brief).toBe(true);
  });

  it('includes earlier meetings with the same people', async () => {
    const { ada } = await seed();
    const past = (await call<MeetingDetail>('POST', 'meetings', { title: 'Kickoff', date: '2029-01-01', time: '09:00', participantIds: [ada.id] })).data;
    await call('PUT', `meetings/${past.id}/notes`, { notes: 'We agreed to revisit hiring.', transcript: '' });
    const [, next] = (await call<MeetingSummary[]>('GET', 'meetings')).data;
    const brief = await call<Brief>('POST', `meetings/${next.id}/brief`);
    expect(brief.data.content.previousDiscussions[0].text).toContain('revisit hiring');
  });

  it('asks for context instead of inventing it', async () => {
    const meeting = (await call<MeetingDetail>('POST', 'meetings', { title: 'Blank', date: '2030-01-01', time: '09:00' })).data;
    expect((await call('POST', `meetings/${meeting.id}/brief`)).error.code).toBe('NEEDS_CONTEXT');
    const person = (await call<Participant>('POST', 'participants', { name: 'Unknown Person' })).data;
    expect((await call('POST', `participants/${person.id}/insights`)).error.code).toBe('NEEDS_CONTEXT');
    expect(fake.state.requests).toHaveLength(0);
  });

  it('drops unsupported statements about a person and clears stale insights', async () => {
    const { ada } = await seed();
    const result = await call<Participant>('POST', `participants/${ada.id}/insights`);
    expect(result.data.insights?.summary).toHaveLength(1);
    expect(result.data.insights?.topics).toHaveLength(1);
    const changed = await call<Participant>('PATCH', `participants/${ada.id}`, { jobTitle: 'CEO' });
    expect(changed.data.insights).toBeNull();
  });
});

describe('agenda', () => {
  it('generates an agenda that fills the meeting, then saves edits and exports', async () => {
    const { meeting } = await seed();
    const agenda = await call<AgendaItem[]>('POST', `meetings/${meeting.id}/agenda`);
    expect(agenda.data.reduce((sum, i) => sum + i.durationMinutes, 0)).toBe(45);
    expect(agenda.data.map((i) => i.owner)).toEqual(['Ada Lovelace', '', '']);

    const items = [{ title: 'Only item', durationMinutes: 45 }];
    expect((await call<AgendaItem[]>('PUT', `meetings/${meeting.id}/agenda`, { items })).data).toHaveLength(1);
    expect((await call('GET', `meetings/${meeting.id}/export`)).text).toContain('14:00 to 14:45 (45 min): Only item');
    expect((await call('GET', `meetings/${meeting.id}/export?format=ics`)).text).toContain('DTSTART:20300110T140000');
  });
});

describe('notes, actions and follow-up', () => {
  const transcript = 'Ada will send the revised proposal by 15 January.';

  it('summarises, assigns, and preserves the user\'s work on regeneration', async () => {
    const { ada, meeting } = await seed();
    expect((await call('POST', `meetings/${meeting.id}/summary`)).error.code).toBe('NEEDS_CONTEXT');
    await call('PUT', `meetings/${meeting.id}/notes`, { notes: transcript, transcript });

    const first = (await call<MeetingDetail>('POST', `meetings/${meeting.id}/summary`)).data;
    expect(first.notes.summary).toContain('agreed');
    expect(first.decisions).toHaveLength(1);
    const [send, book] = first.actions;
    expect(send).toMatchObject({ assigneeId: ada.id, dueDate: '2030-01-15', evidence: transcript, source: 'ai' });
    expect(book).toMatchObject({ assigneeId: null, dueDate: '', evidence: '' });

    await call('PATCH', `actions/${send.id}`, { status: 'done' });
    await call('POST', `meetings/${meeting.id}/actions`, { description: 'My own task' });
    const second = (await call<MeetingDetail>('POST', `meetings/${meeting.id}/summary`)).data;
    expect(second.actions.map((a) => a.description).sort()).toEqual(
      ['My own task', '[fake] Book the next review', '[fake] Send the revised proposal'],
    );
    expect((await call<ActionItem[]>('GET', 'actions?status=open')).data).toHaveLength(2);

    await call('DELETE', `actions/${send.id}`);
    expect((await call<ActionItem[]>('GET', 'actions')).data).toHaveLength(2);
  });

  it('drafts an editable email', async () => {
    const { meeting } = await seed();
    expect((await call('POST', `meetings/${meeting.id}/email`)).error.code).toBe('NEEDS_CONTEXT');
    await call('PUT', `meetings/${meeting.id}/notes`, { notes: 'Good discussion.', transcript: '' });
    const draft = await call<{ recipients: string; subject: string }>('POST', `meetings/${meeting.id}/email`);
    expect(draft.data).toMatchObject({ recipients: 'ada@example.com', subject: '[fake] Follow-up' });
    await call('PUT', `meetings/${meeting.id}/email`, { recipients: 'ada@example.com', subject: 'Edited', body: 'Hi' });
    expect((await call<MeetingDetail>('GET', `meetings/${meeting.id}`)).data.email?.subject).toBe('Edited');
  });
});

describe('AI failures', () => {
  it.each([
    [401, 'AI_AUTH'], [404, 'AI_MODEL'], [429, 'AI_RATE_LIMIT'], [500, 'AI_ERROR'],
    ['refusal', 'AI_REFUSED'], ['truncated', 'AI_TRUNCATED'], ['garbage', 'AI_BAD_RESPONSE'],
  ])('maps %s to %s and saves nothing', async (mode, code) => {
    const { meeting } = await seed();
    fake.state.mode = mode;
    expect((await call('POST', `meetings/${meeting.id}/brief`)).error.code).toBe(code);
    expect((await call<MeetingDetail>('GET', `meetings/${meeting.id}`)).data.brief).toBeNull();
  });

  it('sends the configured model and effort', async () => {
    const { meeting } = await seed();
    await call('POST', `meetings/${meeting.id}/brief`);
    expect(fake.state.requests[0]).toMatchObject({
      model: 'claude-opus-5-6', fallbacks: 'default', output_config: { effort: 'medium' },
    });
  });
});

describe('status', () => {
  it('never claims an integration is connected or leaks the key', async () => {
    const result = await call<{ integrations: { connected: boolean }[] }>('GET', 'status');
    expect(result.data.integrations.every((i) => !i.connected)).toBe(true);
    expect(result.text).not.toContain('test-key');
  });
});
