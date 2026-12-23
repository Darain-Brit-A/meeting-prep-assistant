import type { AgendaItem, MeetingDetail } from '@/lib/types';
import { toIcs } from '@/lib/links';

const clock = (start: string, offset: number) => {
  const [h, m] = start.split(':').map(Number);
  const total = (h * 60 + m + offset) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

export function agendaText(meeting: MeetingDetail): string {
  let elapsed = 0;
  const rows = meeting.agenda.map((item: AgendaItem) => {
    const from = clock(meeting.time, elapsed);
    elapsed += item.durationMinutes;
    const owner = item.owner ? `, ${item.owner}` : '';
    const detail = item.description ? `\n  ${item.description}` : '';
    return `- ${from} to ${clock(meeting.time, elapsed)} (${item.durationMinutes} min${owner}): ${item.title}${detail}`;
  });
  return [
    `# Agenda: ${meeting.title}`,
    `${meeting.date} at ${meeting.time}, ${meeting.durationMinutes} minutes`,
    meeting.location ? `Location: ${meeting.location}` : null,
    meeting.videoUrl ? `Video: ${meeting.videoUrl}` : null,
    meeting.objective ? `\nObjective: ${meeting.objective}` : null,
    '',
    ...rows,
    '',
  ].filter((line) => line !== null).join('\n');
}

export const agendaIcs = (meeting: MeetingDetail) =>
  toIcs(meeting, meeting.agenda.length ? agendaText(meeting) : meeting.objective);
