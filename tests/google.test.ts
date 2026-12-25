import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { MeetingDetail, Status } from '@/lib/types';
import { handleApi } from '@/server/api';
import { openDatabase, setDb } from '@/server/db';
import { startFakeGoogle } from './fake-google.mjs';
import { call } from './helpers';

interface Sent { method: string; path: string; body: string }
let fake: { url: string; close: () => void; state: { requests: Sent[]; events: object[]; expired: boolean; deleted: boolean; revokeFails?: boolean } };
beforeAll(async () => {
  fake = await startFakeGoogle();
  Object.assign(process.env, { GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'secret', GOOGLE_BASE_URL: fake.url });
});
afterAll(() => {
  fake.close();
  delete process.env.GOOGLE_CLIENT_ID;
  delete process.env.GOOGLE_CLIENT_SECRET;
  delete process.env.GOOGLE_BASE_URL;
});
beforeEach(() => {
  setDb(openDatabase(':memory:'));
  Object.assign(fake.state, { requests: [], events: [], expired: false, deleted: false, revokeFails: false });
});

const get = (path: string) => handleApi(new Request(`http://localhost:3000/api/${path}`, { headers: { host: 'localhost:3000' } }));
const connected = async () => (await call<Status>('GET', 'status')).data.integrations.find((i) => i.id === 'gmail')!.connected;

async function connect() {
  const start = await get('google/connect');
  const consent = new URL(start.headers.get('location')!);
  await get(`google/callback?code=abc&state=${consent.searchParams.get('state')}`);
  return consent;
}

const create = async () =>
  (await call<MeetingDetail>('POST', 'meetings', { title: 'Réview', date: '2030-01-01', time: '09:00', timezone: 'Europe/Paris' })).data;

describe('Google sign in', () => {
  it('asks for narrow scopes with PKCE and stores the grant only for a matching state', async () => {
    const consent = await connect();
    expect(consent.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/google/callback');
    expect(consent.searchParams.get('code_challenge_method')).toBe('S256');
    expect(consent.searchParams.get('scope')!.split(' ')).toEqual([
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/gmail.compose',
    ]);
    expect(await connected()).toBe(true);
    expect((await call('GET', 'export')).text).not.toContain('refresh-1');
  });

  it('ignores a callback nobody started', async () => {
    const response = await get('google/callback?code=abc&state=forged');
    expect(response.headers.get('location')).toContain('google=failed');
    expect(fake.state.requests).toHaveLength(0);
    expect(await connected()).toBe(false);
  });

  it('says when Google did not confirm that access was revoked', async () => {
    await connect();
    expect((await call('POST', 'google/disconnect', {})).data).toEqual({ revoked: true });
    await connect();
    fake.state.revokeFails = true;
    expect((await call('POST', 'google/disconnect', {})).data).toEqual({ revoked: false });
    expect(await connected()).toBe(false);
  });

  it('refuses to start a sign-in for another website', async () => {
    const response = await handleApi(new Request('http://localhost:3000/api/google/connect', {
      headers: { host: 'localhost:3000', 'sec-fetch-site': 'cross-site' },
    }));
    expect(response.status).toBe(403);
  });

  it('keeps only the newest sign-ins in progress', async () => {
    const start = async () => new URL((await get('google/connect')).headers.get('location')!).searchParams.get('state');
    const first = await start();
    for (let i = 0; i < 20; i++) await start();
    expect((await get(`google/callback?code=abc&state=${first}`)).headers.get('location')).toContain('google=failed');
  });

  it('forgets the grant on disconnect or when Google has revoked it', async () => {
    await connect();
    await call('POST', 'google/disconnect', {});
    expect(await connected()).toBe(false);
    await connect();
    fake.state.expired = true;
    const result = await call('POST', 'google/calendar/import', {});
    expect(result.error.code).toBe('GOOGLE_RECONNECT');
    expect(await connected()).toBe(false);
  });
});

describe('Google actions', () => {
  it('imports upcoming events once', async () => {
    await connect();
    fake.state.events = [
      { id: 'g1', summary: 'Kickoff', start: { dateTime: '2030-02-01T10:00:00+01:00', timeZone: 'Europe/Paris' }, end: { dateTime: '2030-02-01T11:00:00+01:00' }, attendees: [{ email: 'kim@example.com', displayName: 'Kim' }] },
      { id: 'g2', status: 'cancelled' },
    ];
    expect((await call('POST', 'google/calendar/import', {})).data).toMatchObject({ created: 1 });
    expect((await call('POST', 'google/calendar/import', {})).data).toMatchObject({ created: 0, skipped: 1 });
    expect((await call<MeetingDetail>('GET', 'meetings/1')).data).toMatchObject({ time: '10:00', timezone: 'Europe/Paris', durationMinutes: 60 });
  });

  it('imports a description full of unclosed tags without stalling', async () => {
    await connect();
    fake.state.events = [{ id: 'g1', description: '<'.repeat(100_000), start: { dateTime: '2030-02-01T10:00:00Z' } }];
    const started = performance.now();
    await call('POST', 'google/calendar/import', {});
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('imports every page of a busy calendar', async () => {
    await connect();
    fake.state.events = Array.from({ length: 130 }, (_, i) => ({ id: `e${i}`, start: { dateTime: '2030-02-01T10:00:00Z' } }));
    expect((await call('POST', 'google/calendar/import', {})).data).toMatchObject({ created: 130 });
  });

  it('creates a Gmail draft without letting a subject add headers', async () => {
    await connect();
    const meeting = await create();
    expect((await call('POST', `meetings/${meeting.id}/google/draft`, {})).error.code).toBe('NO_DRAFT');
    await call('PUT', `meetings/${meeting.id}/email`, { recipients: 'a@example.com', subject: 'Hi\r\nBcc: evil@example.com', body: 'Body ✓' });
    await call('POST', `meetings/${meeting.id}/google/draft`, {});
    const sent = fake.state.requests.find((r: Sent) => r.path.endsWith('/drafts'))!;
    const mime = Buffer.from(JSON.parse(sent.body).message.raw, 'base64url').toString();
    expect(mime.split('\r\n').filter((line) => /^bcc:/i.test(line))).toEqual([]);
    expect(mime).toContain('To: a@example.com\r\n');
    expect(fake.state.requests.some((r: Sent) => r.path.endsWith('/send'))).toBe(false);
  });

  it('adds a meeting to the calendar once, then updates it, inviting nobody', async () => {
    await connect();
    const meeting = await create();
    await call('POST', `meetings/${meeting.id}/google/event`, {});
    await call('POST', `meetings/${meeting.id}/google/event`, {});
    const writes = fake.state.requests.filter((r: Sent) => r.path.includes('/events'));
    expect(writes.map((r: Sent) => r.method)).toEqual(['POST', 'PATCH']);
    expect(JSON.parse(writes[0].body)).toMatchObject({ start: { dateTime: '2030-01-01T08:00:00.000Z', timeZone: 'Europe/Paris' } });
    expect(JSON.parse(writes[0].body).attendees).toBeUndefined();
  });

  it('creates the event again if it was deleted in Google', async () => {
    await connect();
    const meeting = await create();
    await call('POST', `meetings/${meeting.id}/google/event`, {});
    fake.state.deleted = true;
    expect((await call('POST', `meetings/${meeting.id}/google/event`, {})).status).toBe(201);
    const writes = fake.state.requests.filter((r: Sent) => r.path.includes('/events'));
    expect(writes.map((r: Sent) => r.method)).toEqual(['POST', 'PATCH', 'POST']);
  });

  it('does not import an event already brought in from a calendar file', async () => {
    await connect();
    await call('POST', 'import/ics', { content: ['BEGIN:VEVENT', 'UID:same@google.com', 'DTSTART:20300201T090000Z', 'END:VEVENT'].join('\r\n') });
    fake.state.events = [{ id: 'g1', iCalUID: 'same@google.com', start: { dateTime: '2030-02-01T09:00:00Z' } }];
    expect((await call('POST', 'google/calendar/import', {})).data).toMatchObject({ created: 0 });
  });
});
