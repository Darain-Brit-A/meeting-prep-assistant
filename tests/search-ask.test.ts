import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Answer, MeetingDetail, MeetingSummary } from '@/lib/types';
import { plainTranscript } from '@/lib/transcript';
import { openDatabase, setDb } from '@/server/db';
import { startFakeAnthropic } from './fake-anthropic.mjs';
import { call } from './helpers';

let fake: Awaited<ReturnType<typeof startFakeAnthropic>>;
beforeAll(async () => {
  fake = await startFakeAnthropic();
  process.env.ANTHROPIC_BASE_URL = fake.url;
  process.env.ANTHROPIC_API_KEY = 'test-key';
});
afterAll(() => fake.close());
beforeEach(() => setDb(openDatabase(':memory:')));

const create = async () =>
  (await call<MeetingDetail>('POST', 'meetings', { title: 'Planning', date: '2030-01-01', time: '09:00' })).data;

describe('transcript files', () => {
  it('drops WebVTT headers, cue numbers and timings but keeps the speaker', () => {
    const vtt = 'WEBVTT\r\n\r\n1\r\n00:00:01.000 --> 00:00:04.000\r\n<v Sam Lee>We ship on Friday.</v>\r\n\r\nNOTE internal\r\n\r\n2\r\n00:00:05.000 --> 00:00:06.000\r\n<v Sam Lee>Agreed?</v>\r\n';
    expect(plainTranscript(vtt)).toBe('Sam Lee: We ship on Friday.\nSam Lee: Agreed?');
  });

  it('handles SRT timings and leaves ordinary text alone', () => {
    expect(plainTranscript('1\n00:00:01,000 --> 00:00:02,500\nHello <i>there</i>\n')).toBe('Hello there');
    expect(plainTranscript('Budget:\n\n2030\n<none> yet')).toBe('Budget:\n\n2030\n<none> yet');
  });
});

describe('search', () => {
  it('finds words in notes, transcripts and actions', async () => {
    const meeting = await create();
    await call('PUT', `meetings/${meeting.id}/notes`, { notes: 'Discussed the pangolin budget', transcript: 'narwhal' });
    await call('POST', `meetings/${meeting.id}/actions`, { description: 'Order the axolotl' });
    for (const word of ['pangolin', 'narwhal', 'axolotl']) {
      expect((await call<MeetingSummary[]>('GET', `meetings?q=${word}`)).data).toHaveLength(1);
    }
    expect((await call<MeetingSummary[]>('GET', 'meetings?q=%25')).data).toHaveLength(0);
  });
});

describe('asking about a meeting', () => {
  it('returns only quotes that are really in the records', async () => {
    const meeting = await create();
    await call('PUT', `meetings/${meeting.id}/notes`, { notes: 'We ship the release on Friday.', transcript: '' });
    const { data } = await call<Answer>('POST', `meetings/${meeting.id}/ask`, { question: 'When do we ship?' });
    expect(data.quotes).toEqual(['We ship the release on Friday.']);
    expect(data.answer).toContain('[fake]');
  });

  it('refuses an empty question', async () => {
    const meeting = await create();
    expect((await call('POST', `meetings/${meeting.id}/ask`, { question: ' ' })).status).toBe(422);
  });
});
