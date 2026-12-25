import { isTimeZone } from './time';

export interface IcsEvent {
  uid: string;
  title: string;
  date: string;
  time: string;
  timezone: string;
  durationMinutes: number;
  description: string;
  location: string;
  videoUrl: string;
  recurring: boolean;
  cancelled?: boolean;
  attendees: { name: string; email: string }[];
}

const unescape = (value: string) => value.replace(/\\([\\;,nN])/g, (_, c: string) => (c.toLowerCase() === 'n' ? '\n' : c));

/** `NAME;PARAM="a:b";OTHER=c:value` — colons inside quoted parameters are not the separator. */
function parseLine(line: string) {
  const match = line.match(/^([A-Za-z0-9-]+)((?:;[^=;:]+=(?:"[^"]*"|[^;:]*))*):(.*)$/);
  if (!match) return null;
  const params: Record<string, string> = {};
  for (const [, key, quoted, plain] of match[2].matchAll(/;([^=;:]+)=(?:"([^"]*)"|([^;:]*))/g)) {
    params[key.toUpperCase()] = quoted ?? plain;
  }
  return { name: match[1].toUpperCase(), params, value: match[3] };
}

function parseStart(value: string, params: Record<string, string>) {
  const match = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{2}(Z)?)?$/);
  if (!match) return null;
  const [, y, m, d, hh, mm, z] = match;
  return {
    date: `${y}-${m}-${d}`,
    time: hh ? `${hh}:${mm}` : '09:00',
    // Outlook can send Windows zone names; those are left as "local time".
    timezone: z ? 'UTC' : isTimeZone(params.TZID ?? '') ? params.TZID : '',
    wall: Date.UTC(+y, +m - 1, +d, +(hh ?? 9), +(mm ?? 0)),
    allDay: !hh,
  };
}

const durationMinutes = (value: string) => {
  const m = value.match(/^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/);
  return m ? (+(m[1] ?? 0) * 7 + +(m[2] ?? 0)) * 1440 + +(m[3] ?? 0) * 60 + +(m[4] ?? 0) : 0;
};

const VIDEO_LINK = /https:\/\/[^\s<>"]*(?:zoom\.us|meet\.google\.com|teams\.microsoft\.com|teams\.live\.com|webex\.com)\/[^\s<>"]*/i;

export function parseIcs(content: string): IcsEvent[] {
  const lines = content.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const events: IcsEvent[] = [];
  let props: NonNullable<ReturnType<typeof parseLine>>[] | null = null;
  let nested = 0;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') props = [];
    else if (!props) continue;
    else if (line.startsWith('BEGIN:')) nested++;
    else if (line.startsWith('END:') && line !== 'END:VEVENT') nested--;
    else if (line === 'END:VEVENT') {
      const first = (name: string) => props!.find((p) => p.name === name);
      const startProp = first('DTSTART');
      const start = startProp && parseStart(startProp.value, startProp.params);
      if (start) {
        const endProp = first('DTEND');
        const end = endProp && parseStart(endProp.value, endProp.params);
        const length = end && !start.allDay ? (end.wall - start.wall) / 60_000 : durationMinutes(first('DURATION')?.value ?? '');
        const description = unescape(first('DESCRIPTION')?.value ?? '');
        const location = unescape(first('LOCATION')?.value ?? '');
        const url = first('URL')?.value ?? '';
        events.push({
          uid: first('UID')?.value ?? '',
          title: unescape(first('SUMMARY')?.value ?? '').trim() || 'Untitled meeting',
          date: start.date,
          time: start.time,
          timezone: start.timezone,
          durationMinutes: length > 0 ? Math.min(1440, Math.max(5, Math.round(length))) : 30,
          description,
          location,
          videoUrl: `${url} ${location} ${description}`.match(VIDEO_LINK)?.[0] ?? '',
          recurring: Boolean(first('RRULE')),
          ...(first('STATUS')?.value.toUpperCase() === 'CANCELLED' && { cancelled: true }),
          attendees: props
            .filter((p) => p.name === 'ATTENDEE' && /^mailto:/i.test(p.value) && p.params.CUTYPE !== 'RESOURCE')
            .map((p) => {
              const email = p.value.slice(7).trim();
              return { name: (p.params.CN ?? '').trim() || email.split('@')[0], email };
            }),
        });
      }
      props = null;
    } else if (!nested) {
      const parsed = parseLine(line);
      if (parsed) props.push(parsed);
    }
  }
  return events;
}
