import Link from 'next/link';
import { formatDate, formatTime } from '@/lib/format';
import type { MeetingSummary, Readiness } from '@/lib/types';

const STEPS: [keyof Readiness, string][] = [
  ['objective', 'Objective'], ['participants', 'People'], ['brief', 'Brief'], ['agenda', 'Agenda'],
];

export function ReadinessMeter({ readiness }: { readiness: Readiness }) {
  const missing = STEPS.filter(([key]) => !readiness[key]).map(([, label]) => label.toLowerCase());
  return (
    <div className="readiness">
      <span className="meter" aria-hidden>
        {STEPS.map(([key]) => <i key={key} className={readiness[key] ? 'done' : ''} />)}
      </span>
      <span>{missing.length ? `Needs ${missing.join(', ')}` : 'Ready'}</span>
    </div>
  );
}

export function MeetingRow({ meeting, showReadiness = true }: { meeting: MeetingSummary; showReadiness?: boolean }) {
  return (
    <li className="meeting-row">
      <div className="when">
        <strong>{formatDate(meeting.date, { day: 'numeric', month: 'short' })}</strong>
        <span>{formatTime(meeting)}</span>
      </div>
      <div className="what">
        <Link href={`/meetings/${meeting.id}`}>{meeting.title}</Link>
        <p>
          {meeting.participantNames.join(', ') || 'No participants yet'}
          {meeting.status !== 'scheduled' && <em className="status">{meeting.status}</em>}
        </p>
      </div>
      {showReadiness && <ReadinessMeter readiness={meeting.readiness} />}
    </li>
  );
}
