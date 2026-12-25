import { beforeEach, describe, expect, it } from 'vitest';
import type { MeetingDetail, Participant } from '@/lib/types';
import { parseIcs } from '@/lib/ics';
import { toIcs } from '@/lib/links';
import { zonedToUtc } from '@/lib/time';
import { openDatabase, setDb } from '@/server/db';
import { call } from './helpers';

beforeEach(() => setDb(openDatabase(':memory:')));

const event = (extra: string) =>
  ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', extra, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');

const invite = event([
  'UID:abc-123',
  'SUMMARY:Budget\\, Q2',
  'DTSTART;TZID=Asia/Kolkata:20300110T140000',
  'DTEND;TZID=Asia/Kolkata:20300110T150000',
  'DESCRIPTION:Line one\\nJoin https://meet.google.com/abc-defg-hij',
  'ATTENDEE;CN="Lee, Sam";ROLE=REQ-PARTICIPANT:mailto:sam@exam',
  ' ple.com',
  'BEGIN:VALARM',
  'DESCRIPTION:reminder',
  'END:VALARM',
].join('\r\n'));

describe('time zones', () => {
  it('converts wall time to UTC, across daylight saving', () => {
    expect(zonedToUtc('2030-01-10', '14:00', 'Asia/Kolkata').toISOString()).toBe('2030-01-10T08:30:00.000Z');
    expect(zonedToUtc('2030-07-10', '09:00', 'America/New_York').toISOString()).toBe('2030-07-10T13:00:00.000Z');
    expect(zonedToUtc('2030-01-10', '09:00', 'America/New_York').toISOString()).toBe('2030-01-10T14:00:00.000Z');
  });

  it('writes UTC into calendar files only when the zone is known', () => {
    const meeting = { id: 1, title: 't', date: '2030-01-10', time: '14:00', durationMinutes: 30, location: '', videoUrl: '' };
    expect(toIcs({ ...meeting, timezone: 'Asia/Kolkata' }, '')).toContain('DTSTART:20300110T083000Z');
    expect(toIcs({ ...meeting, timezone: '' }, '')).toContain('DTSTART:20300110T140000\r\n');
  });

  it('rejects a zone that does not exist', async () => {
    const result = await call('POST', 'meetings', { title: 't', date: '2030-01-01', time: '09:00', timezone: 'Mars/Base' });
    expect(result.status).toBe(422);
  });
});

describe('calendar import', () => {
  it('reads an invitation, unfolding lines and ignoring alarms', () => {
    expect(parseIcs(invite)).toEqual([{
      uid: 'abc-123', title: 'Budget, Q2', date: '2030-01-10', time: '14:00', timezone: 'Asia/Kolkata',
      durationMinutes: 60, description: 'Line one\nJoin https://meet.google.com/abc-defg-hij', location: '',
      videoUrl: 'https://meet.google.com/abc-defg-hij', recurring: false,
      attendees: [{ name: 'Lee, Sam', email: 'sam@example.com' }],
    }]);
  });

  it('handles UTC, all-day and unknown zones', () => {
    const [utc] = parseIcs(event('DTSTART:20300101T100000Z\r\nDURATION:PT1H30M'));
    expect(utc).toMatchObject({ time: '10:00', timezone: 'UTC', durationMinutes: 90, title: 'Untitled meeting' });
    const [day] = parseIcs(event('DTSTART;VALUE=DATE:20300101\r\nRRULE:FREQ=WEEKLY'));
    expect(day).toMatchObject({ time: '09:00', durationMinutes: 30, recurring: true });
    const [windows] = parseIcs(event('DTSTART;TZID=India Standard Time:20300101T100000'));
    expect(windows.timezone).toBe('');
  });

  it('creates meetings and people once, matching people by email', async () => {
    await call('POST', 'participants', { name: 'Samantha', email: 'SAM@example.com' });
    const first = await call<{ created: number; skipped: number }>('POST', 'import/ics', { content: invite });
    expect(first.data).toMatchObject({ created: 1, skipped: 0 });
    expect((await call<{ skipped: number }>('POST', 'import/ics', { content: invite })).data.skipped).toBe(1);
    const meeting = (await call<MeetingDetail>('GET', 'meetings/1')).data;
    expect(meeting).toMatchObject({ context: expect.stringContaining('Line one'), timezone: 'Asia/Kolkata' });
    expect((await call<Participant[]>('GET', 'participants')).data.map((p) => p.name)).toEqual(['Samantha']);
  });

  it('counts entries it cannot read apart from ones already imported', async () => {
    const content = `${invite}\r\nBEGIN:VEVENT\r\nUID:broken\r\nDTSTART:not-a-date\r\nEND:VEVENT`;
    expect((await call('POST', 'import/ics', { content })).data).toMatchObject({ created: 1, skipped: 0, unreadable: 1 });
    expect((await call('POST', 'import/ics', { content })).data).toMatchObject({ created: 0, skipped: 1, unreadable: 1 });
  });

  it('says when every entry is unreadable', async () => {
    const content = 'BEGIN:VEVENT\r\nDTSTART:not-a-date\r\nEND:VEVENT';
    expect((await call('POST', 'import/ics', { content })).error.code).toBe('UNREADABLE_EVENTS');
  });

  it('leaves out events that were cancelled', async () => {
    const content = `${invite}\r\n${event('UID:off\r\nSTATUS:CANCELLED\r\nDTSTART:20300101T100000Z')}`;
    expect((await call('POST', 'import/ics', { content })).data).toMatchObject({ created: 1, unreadable: 0 });
  });

  it('says when a file holds no events', async () => {
    expect((await call('POST', 'import/ics', { content: 'hello' })).error.code).toBe('NO_EVENTS');
  });
});

describe('calendar files with bad entries', () => {
  it('imports the good events and skips the impossible ones', async () => {
    const content = [
      'BEGIN:VEVENT', 'UID:bad', 'DTSTART:20301399T100000', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:good', 'DTSTART:20300101T100000', 'ATTENDEE:mailto:@nowhere', 'END:VEVENT',
    ].join('\r\n');
    const { data } = await call('POST', 'import/ics', { content });
    expect(data).toMatchObject({ created: 1, skipped: 0, unreadable: 1 });
  });
});
