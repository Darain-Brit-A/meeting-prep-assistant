export function isTimeZone(zone: string): boolean {
  if (!zone) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/** Minutes the zone is ahead of UTC at that instant. */
function offsetAt(instant: number, zone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit',
    }).formatToParts(instant).map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return Math.round((wall - instant) / 60_000);
}

/** A wall-clock date and time in `zone` as an instant. An empty zone means this computer's. */
export function zonedToUtc(date: string, time: string, zone: string): Date {
  if (!zone) return new Date(`${date}T${time}:00`);
  const wall = Date.parse(`${date}T${time}:00Z`);
  // Second pass corrects the guess when it lands on the other side of a daylight saving change.
  const guess = wall - offsetAt(wall, zone) * 60_000;
  return new Date(wall - offsetAt(guess, zone) * 60_000);
}

/** The clock time `minutes` after `start` ("HH:MM"), wrapping at midnight. */
export function clockAfter(start: string, minutes: number): string {
  const [h, m] = start.split(':').map(Number);
  const total = (h * 60 + m + minutes) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

/** `today`, or the first day after it on which `time` in `zone` is still to come. */
export function nextDate(today: string, time: string, zone: string, now = new Date()): string {
  let date = today;
  // Two days covers any gap between this computer's date and the meeting's time zone.
  for (let day = 0; day < 2 && zonedToUtc(date, time, zone) <= now; day++) {
    date = new Date(Date.parse(`${date}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  }
  return date;
}
