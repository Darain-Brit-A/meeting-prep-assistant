import { createHmac, scryptSync } from 'node:crypto';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { briefToText } from '@/components/brief-panel';
import { parseIcs } from '@/lib/ics';
import { toIcs } from '@/lib/links';
import { plainTranscript } from '@/lib/transcript';
import type { BriefContent, MeetingDetail } from '@/lib/types';
import { records } from '@/server/ai/prompts';
import { handleApi } from '@/server/api';
import { resetLoginLimit } from '@/server/auth';
import { openDatabase, setDb } from '@/server/db';
import { agendaIcs, agendaText } from '@/server/export';
import { call } from './helpers';

beforeEach(() => {
  setDb(openDatabase(':memory:'));
  resetLoginLimit();
});
afterEach(() => delete process.env.APP_PASSWORD);

/** Text from outside is parsed on the server's only thread, so a slow pattern stops the whole app. */
const quickly = (run: () => unknown) => {
  const started = performance.now();
  run();
  expect(performance.now() - started).toBeLessThan(500);
};

const event = (...lines: string[]) => ['BEGIN:VEVENT', 'DTSTART:20300101T100000Z', ...lines, 'END:VEVENT'].join('\r\n');

describe('hostile text does not stall the app', () => {
  it('reads a calendar line with many empty quoted parameters', () => {
    quickly(() => parseIcs(event(`X-A${';a=""'.repeat(24)}`)));
  });

  it('searches a long description for a video link', () => {
    quickly(() => parseIcs(event(`DESCRIPTION:${'https://'.repeat(30_000)}`)));
  });

  it('cleans a caption file full of unclosed tags', () => {
    quickly(() => plainTranscript(`WEBVTT\n\n00:00.000 --> 00:01.000\n${'<'.repeat(100_000)}\n<v${' '.repeat(100_000)}`));
  });

  it('defuses a transcript with a very long run of spaces', () => {
    quickly(() => records(`<${' '.repeat(100_000)}`));
  });
});

describe('imported calendar files', () => {
  const video = (text: string) => parseIcs(event(`DESCRIPTION:${text}`))[0].videoUrl;

  it('offers to join only a link on a video platform', () => {
    expect(video('https://attacker.example/zoom.us/j/1')).toBe('');
    expect(video('https://zoom.us.attacker.example/j/1')).toBe('');
    expect(video('https://attacker.example/x then https://acme.zoom.us/j/1')).toBe('https://acme.zoom.us/j/1');
  });

  it('cannot add calendar properties with a lone carriage return', () => {
    const ics = toIcs({ id: 1, title: 'A\rATTENDEE:x', date: '2030-01-01', time: '09:00', timezone: '', durationMinutes: 30, location: '', videoUrl: '' }, '');
    expect(ics).toContain('SUMMARY:A\\nATTENDEE:x');
  });
});

describe('downloaded Markdown', () => {
  const hostile = '![x](https://attacker.example/p) <img src=x>';
  const inert = '!\\[x\\](https://attacker.example/p) \\<img src=x\\>';
  const meeting = {
    id: 1, title: hostile, date: '2030-01-01', time: '09:00', timezone: '', durationMinutes: 30, location: hostile, videoUrl: '', objective: hostile,
    agenda: [{ title: hostile, description: hostile, durationMinutes: 30, owner: hostile }],
  } as unknown as MeetingDetail;

  it('keeps links and HTML inert in the agenda', () => {
    expect(agendaText(meeting)).not.toContain(hostile);
    expect(agendaText(meeting)).toContain(inert);
  });

  it('leaves the calendar file as plain text', () => {
    expect(agendaIcs(meeting).replace(/\r\n /g, '')).not.toContain('\\\\[');
  });

  it('keeps links and HTML inert in the brief', () => {
    const item = { text: hostile, basis: 'provided' as const, evidence: hostile };
    const content = { purpose: item, background: [], previousDiscussions: [], talkingPoints: [], questions: [], challenges: [], desiredOutcomes: [], nextSteps: [] } as unknown as BriefContent;
    const text = briefToText(hostile, content);
    expect(text).not.toContain(hostile);
    expect(text).toContain(inert);
  });
});

describe('sessions', () => {
  const PASSWORD = 'correct horse battery';
  const signIn = async () => (await handleApi(new Request('http://localhost:3000/api/login', {
    method: 'POST', headers: { host: 'localhost:3000', 'content-type': 'application/json' }, body: JSON.stringify({ password: PASSWORD }),
  }))).headers.get('set-cookie')!.split(';')[0];

  it('ends a copied cookie when the owner signs out', async () => {
    process.env.APP_PASSWORD = PASSWORD;
    const cookie = await signIn();
    await call('POST', 'logout', {}, { cookie });
    expect((await call('GET', 'meetings', undefined, { cookie })).status).toBe(401);
    expect((await call('GET', 'meetings', undefined, { cookie: await signIn() })).status).toBe(200);
  });

  it('cannot be used to test password guesses elsewhere', async () => {
    process.env.APP_PASSWORD = PASSWORD;
    const [expires, signature] = (await signIn()).split('=')[1].split('.');
    const guessed = createHmac('sha256', scryptSync(PASSWORD, 'meeting-prep-session', 32)).update(expires).digest('base64url');
    expect(signature).not.toBe(guessed);
  });
});

// Windows has no owner-only mode bits to check.
describe.skipIf(process.platform === 'win32')('database file', () => {
  it('can be read by its owner only', () => {
    const root = mkdtempSync(join(tmpdir(), 'mpa-'));
    const path = join(root, 'data', 'meetings.db');
    const db = openDatabase(path);
    for (const file of [path, `${path}-wal`]) expect(statSync(file).mode & 0o077, file).toBe(0);
    expect(statSync(join(root, 'data')).mode & 0o077).toBe(0);
    db.close();
    rmSync(root, { recursive: true });
  });
});
