import { zonedToUtc } from './time';

export const todayIso = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};

export const formatDate = (iso: string, options: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) =>
  new Date(`${iso}T12:00:00`).toLocaleDateString(undefined, options);

export function isPast(
  meeting: { date: string; time: string; timezone?: string; durationMinutes: number; status: string },
  now = new Date(),
) {
  if (meeting.status !== 'scheduled') return true;
  const start = zonedToUtc(meeting.date, meeting.time, meeting.timezone ?? '').getTime();
  return start + meeting.durationMinutes * 60_000 < now.getTime();
}

/** Weeks of a month, Monday first, padded with neighbouring days. Month is 0-based. */
export function monthGrid(year: number, month: number): string[] {
  const first = new Date(Date.UTC(year, month, 1));
  const lead = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells = Math.ceil((lead + days) / 7) * 7;
  return Array.from({ length: cells }, (_, i) =>
    new Date(Date.UTC(year, month, 1 - lead + i)).toISOString().slice(0, 10),
  );
}

export const localZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** "14:00", plus the zone when the meeting was set in a different one. */
export const formatTime = (m: { time: string; timezone: string }) =>
  m.timezone && m.timezone !== localZone() ? `${m.time} (${m.timezone.replace(/_/g, ' ')})` : m.time;
