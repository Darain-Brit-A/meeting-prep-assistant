import type { AgendaItem, MeetingDetail } from '@/lib/types';
import { toIcs } from '@/lib/links';
import { inertMarkdown } from '@/lib/markdown';
import { clockAfter } from '@/lib/time';

/** Markdown by default. `text` changes how outside words are written; calendar files take them as they are. */
export function agendaText(meeting: MeetingDetail, text = inertMarkdown): string {
  let elapsed = 0;
  const rows = meeting.agenda.map((item: AgendaItem) => {
    const from = clockAfter(meeting.time, elapsed);
    elapsed += item.durationMinutes;
    const owner = item.owner ? `, ${text(item.owner)}` : '';
    const detail = item.description ? `\n  ${text(item.description)}` : '';
    return `- ${from} to ${clockAfter(meeting.time, elapsed)} (${item.durationMinutes} min${owner}): ${text(item.title)}${detail}`;
  });
  return [
    `# Agenda: ${text(meeting.title)}`,
    `${meeting.date} at ${meeting.time}, ${meeting.durationMinutes} minutes`,
    meeting.location ? `Location: ${text(meeting.location)}` : null,
    meeting.videoUrl ? `Video: ${text(meeting.videoUrl)}` : null,
    meeting.objective ? `\nObjective: ${text(meeting.objective)}` : null,
    '',
    ...rows,
    '',
  ].filter((line) => line !== null).join('\n');
}

export const agendaIcs = (meeting: MeetingDetail) =>
  toIcs(meeting, meeting.agenda.length ? agendaText(meeting, (value) => value) : meeting.objective);
