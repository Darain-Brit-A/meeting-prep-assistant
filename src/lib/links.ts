import { zonedToUtc } from './time';
import type { EmailDraft, Meeting } from './types';

const VIDEO_PLATFORMS: [RegExp, string][] = [
  [/(^|\.)zoom\.us$/, 'Zoom'],
  [/^meet\.google\.com$/, 'Google Meet'],
  [/(^|\.)teams\.(microsoft|live)\.com$/, 'Microsoft Teams'],
  [/(^|\.)webex\.com$/, 'Webex'],
];

export function videoPlatform(url: string): string {
  if (!URL.canParse(url)) return '';
  const host = new URL(url).hostname;
  return VIDEO_PLATFORMS.find(([pattern]) => pattern.test(host))?.[1] ?? 'Video call';
}

type When = Pick<Meeting, 'date' | 'time' | 'timezone'>;

/** UTC (with a Z) when the zone is known, otherwise a "floating" local time. */
const stamp = ({ date, time, timezone }: When, addMinutes = 0) => {
  const value = timezone ? zonedToUtc(date, time, timezone) : new Date(`${date}T${time}:00Z`);
  value.setUTCMinutes(value.getUTCMinutes() + addMinutes);
  const text = value.toISOString().replace(/[-:]|\.\d{3}Z/g, '');
  return timezone ? `${text}Z` : text;
};

/** Opens Google Calendar's own "new event" form. Nothing is sent without the user saving it. */
export function googleCalendarUrl(m: Meeting): string {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: m.title,
    dates: `${stamp(m)}/${stamp(m, m.durationMinutes)}`,
    details: [m.objective, m.videoUrl].filter(Boolean).join('\n\n'),
    location: m.location || m.videoUrl,
  });
  return `https://calendar.google.com/calendar/render?${params}`;
}

export function gmailComposeUrl(email: EmailDraft): string {
  const params = new URLSearchParams({ view: 'cm', fs: '1', to: email.recipients, su: email.subject, body: email.body });
  return `https://mail.google.com/mail/?${params}`;
}

export function mailtoUrl(email: EmailDraft): string {
  const query = `subject=${encodeURIComponent(email.subject)}&body=${encodeURIComponent(email.body)}`;
  return `mailto:${encodeURIComponent(email.recipients)}?${query}`;
}

const icsText = (value: string) => value.replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([;,])/g, '\\$1');

/** RFC 5545 limits content lines to 75 octets. */
function fold(line: string): string {
  const out: string[] = [];
  let current = '';
  for (const char of line) {
    if (new TextEncoder().encode(current + char).length > 75) {
      out.push(current);
      current = ' ';
    }
    current += char;
  }
  return [...out, current].join('\r\n');
}

type IcsMeeting = When & Pick<Meeting, 'id' | 'title' | 'durationMinutes' | 'location' | 'videoUrl'>;

export function toIcs(m: IcsMeeting, description: string): string {
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Meeting Prep Assistant//EN', 'BEGIN:VEVENT',
    `UID:meeting-${m.id}@meeting-prep-assistant`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d{3}/g, '')}`,
    `DTSTART:${stamp(m)}`,
    `DTEND:${stamp(m, m.durationMinutes)}`,
    `SUMMARY:${icsText(m.title)}`,
    `DESCRIPTION:${icsText(description)}`,
    `LOCATION:${icsText(m.location || m.videoUrl)}`,
    'END:VEVENT', 'END:VCALENDAR', '',
  ].map(fold).join('\r\n');
}
