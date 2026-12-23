import { nextDate } from '@/lib/time';
import { describe, expect, it } from 'vitest';
import { gmailComposeUrl, googleCalendarUrl, toIcs, videoPlatform } from '@/lib/links';
import { isPast, monthGrid } from '@/lib/format';
import type { Meeting, Participant } from '@/lib/types';
import { fitDurations, findQuote, matchParticipant } from '@/server/ai/features';
import { openDatabase } from '@/server/db';

const meeting: Meeting = {
  id: 7, title: 'Plan; review, ship', date: '2030-03-31', time: '23:30', durationMinutes: 60,
  objective: 'é'.repeat(100), timezone: '', context: '', location: '', videoUrl: 'https://us02web.zoom.us/j/1', status: 'scheduled',
};

describe('links', () => {
  it('rolls over midnight and escapes and folds calendar text', () => {
    const ics = toIcs(meeting, meeting.objective);
    expect(ics).toContain('DTEND:20300401T003000');
    expect(ics).toContain('SUMMARY:Plan\\; review\\, ship');
    for (const line of ics.split('\r\n')) expect(Buffer.byteLength(line)).toBeLessThanOrEqual(75);
    expect(googleCalendarUrl(meeting)).toContain('dates=20300331T233000%2F20300401T003000');
  });
  it('recognises video platforms by host only', () => {
    expect(videoPlatform(meeting.videoUrl)).toBe('Zoom');
    expect(videoPlatform('https://zoom.us.evil.example/x')).toBe('Video call');
  });
  it('encodes email drafts', () => {
    const url = new URL(gmailComposeUrl({ recipients: 'a@x.com', subject: 'Q&A', body: 'line 1\nline 2' }));
    expect(url.searchParams.get('su')).toBe('Q&A');
    expect(url.searchParams.get('body')).toBe('line 1\nline 2');
  });
});

describe('helpers', () => {
  it('builds Monday-first weeks', () => {
    const grid = monthGrid(2030, 3);
    expect(grid[0]).toBe('2030-04-01');
    expect(grid.length % 7).toBe(0);
  });
  it('treats finished or closed meetings as past', () => {
    const now = new Date('2030-04-02T00:00:00');
    expect(isPast(meeting, now)).toBe(true);
    expect(isPast({ ...meeting, date: '2030-04-03' }, now)).toBe(false);
    expect(isPast({ ...meeting, date: '2030-04-03', status: 'cancelled' }, now)).toBe(true);
  });
  it('fits durations exactly, even when there are more items than minutes', () => {
    const items = Array.from({ length: 8 }, (_, i) => ({ title: `${i}`, description: '', owner: '', durationMinutes: i }));
    expect(fitDurations(items, 45).reduce((s, i) => s + i.durationMinutes, 0)).toBe(45);
    expect(fitDurations(items, 5).map((i) => i.durationMinutes)).toEqual([1, 1, 1, 1, 1]);
  });
  it('pre-fills a date whose time has not passed yet', () => {
    const now = new Date('2030-12-31T12:00:00Z');
    expect(nextDate('2030-12-31', '13:00', 'UTC', now)).toBe('2030-12-31');
    expect(nextDate('2030-12-31', '10:00', 'UTC', now)).toBe('2031-01-01');
    expect(nextDate('2030-12-31', '17:00', 'Asia/Kolkata', now)).toBe('2031-01-01');
  });
  it('shows the whole sentence a quote came from', () => {
    expect(findQuote('Ship  on FRIDAY', ['Agreed. We ship on friday. Then rest.'])).toBe('We ship on friday.');
    expect(findQuote('CTO', ['CTO'])).toBe('CTO');
    expect(findQuote('the budget for next year', ['Items:\nSam presents the budget for next year on Monday\nLunch'])).toBe(
      'Sam presents the budget for next year on Monday',
    );
  });
  it('rejects a quote that cuts a "not" off its sentence', () => {
    for (const record of [
      'We have not approved the budget.',
      "We haven't approved the budget.",
      'We never approved the budget.',
      'The board unapproved the budget.',
    ]) {
      expect(findQuote('approved the budget', [record]), record).toBe('');
    }
    expect(findQuote('not approved the budget', ['We have not approved the budget.'])).toBe('We have not approved the budget.');
    expect(findQuote('approved the budget', ['We have not approved the budget.', 'Board approved the budget.'])).toBe(
      'Board approved the budget.',
    );
  });
  it('ignores fragments too short to mean anything', () => {
    expect(findQuote('with', ['A long note with words'])).toBe('');
    expect(findQuote('', ['anything'])).toBe('');
  });
  it('matches assignees strictly', () => {
    const people = [{ id: 1, name: 'Sam Lee' }, { id: 2, name: 'Sam Roy' }] as Participant[];
    expect(matchParticipant('Sam', people)).toBeNull();
    expect(matchParticipant('sam roy', people)?.id).toBe(2);
  });
  it('migrates a database file only once', () => {
    const db = openDatabase(':memory:');
    expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(3);
  });
});
