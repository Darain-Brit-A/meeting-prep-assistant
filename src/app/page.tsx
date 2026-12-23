'use client';

import Link from 'next/link';
import { MeetingRow, ReadinessMeter } from '@/components/meeting-row';
import { Empty, ErrorNote, Loading, PageHead } from '@/components/ui';
import { useApi } from '@/lib/api-client';
import { formatDate, formatTime, isPast, todayIso } from '@/lib/format';
import type { ActionItem, MeetingSummary } from '@/lib/types';

export default function Workspace() {
  const meetings = useApi<MeetingSummary[]>('meetings');
  const actions = useApi<ActionItem[]>('actions?status=open');
  const upcoming = meetings.data?.filter((m) => !isPast(m)) ?? [];
  const [next, ...later] = upcoming;
  const briefs = upcoming.filter((m) => m.briefPurpose);

  return (
    <>
      <PageHead title="Workspace" sub={formatDate(todayIso(), { weekday: 'long', day: 'numeric', month: 'long' })} />
      <ErrorNote message={meetings.error || actions.error} />
      {!meetings.data ? !meetings.error && <Loading /> : !next ? (
        <Empty title="No upcoming meetings">
          {!meetings.data.length && (
            <ol>
              <li>Add the people you are meeting, with what you know about them.</li>
              <li>Create the meeting with an objective and background.</li>
              <li>Generate the brief and agenda. Afterwards, paste your notes to get actions and a follow-up.</li>
            </ol>
          )}
          <Link className="button primary" href="/meetings/new">Create a meeting</Link>
        </Empty>
      ) : (
        <section className="next">
          <div>
            <p>Next up, {formatDate(next.date)} at {formatTime(next)}</p>
            <h2><Link href={`/meetings/${next.id}`}>{next.title}</Link></h2>
            <p>{next.participantNames.join(', ') || 'No participants yet'}</p>
          </div>
          <div>
            <ReadinessMeter readiness={next.readiness} />
            <Link className="button secondary" href={`/meetings/${next.id}`}>
              {next.readiness.brief ? 'Review the brief' : 'Prepare'}
            </Link>
          </div>
        </section>
      )}

      <div className="columns">
        <section>
          <h2>Coming up</h2>
          {later.length ? <ul className="list">{later.slice(0, 8).map((m) => <MeetingRow key={m.id} meeting={m} />)}</ul>
            : <p className="muted">Nothing else scheduled.</p>}
          <h2>AI briefs</h2>
          {briefs.length ? (
            <div className="cards">
              {briefs.slice(0, 4).map((m) => (
                <Link key={m.id} href={`/meetings/${m.id}`} className="card brief-card">
                  <strong>{m.title}</strong>
                  <span>{m.briefPurpose}</span>
                  <small className="muted">{formatDate(m.date)}</small>
                </Link>
              ))}
            </div>
          ) : <p className="muted">Briefs for upcoming meetings appear here once generated.</p>}
        </section>
        <aside>
          <h2>Outstanding actions</h2>
          {actions.data?.length ? (
            <ul className="list">
              {actions.data.slice(0, 7).map((a) => (
                <li key={a.id} className="mini">
                  <Link href={`/meetings/${a.meetingId}?tab=follow-up`}>{a.description}</Link>
                  <small className={a.dueDate && a.dueDate < todayIso() ? 'warn' : 'muted'}>
                    {a.assigneeName || 'Unassigned'}{a.dueDate && `, due ${formatDate(a.dueDate, { day: 'numeric', month: 'short' })}`}
                  </small>
                </li>
              ))}
            </ul>
          ) : <p className="muted">{actions.data ? 'Nothing outstanding.' : ''}</p>}
          <Link href="/actions">All action items</Link>
        </aside>
      </div>
    </>
  );
}
