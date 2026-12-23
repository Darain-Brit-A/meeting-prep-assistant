'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, type KeyboardEvent } from 'react';
import { AgendaPanel } from '@/components/agenda-panel';
import { AskPanel } from '@/components/ask-panel';
import { BriefPanel } from '@/components/brief-panel';
import { FollowUpPanel } from '@/components/followup-panel';
import { NotesPanel } from '@/components/notes-panel';
import { PersonCard } from '@/components/person-card';
import { Button, Empty, ErrorNote, Loading, PageHead } from '@/components/ui';
import { api, errorText, useAction, useApi } from '@/lib/api-client';
import { formatDate, formatTime } from '@/lib/format';
import { googleCalendarUrl, videoPlatform } from '@/lib/links';
import type { MeetingDetail, Status } from '@/lib/types';

const TABS = [['brief', 'Brief'], ['people', 'Participants'], ['agenda', 'Agenda'], ['notes', 'Notes'], ['follow-up', 'Follow-up'], ['ask', 'Ask']];

export default function MeetingPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [meeting, setMeeting] = useState<MeetingDetail>();
  const [loadError, setLoadError] = useState('');
  const [tab, setTab] = useState('brief');
  const remove = useAction();
  const calendar = useAction();
  const [calendarLink, setCalendarLink] = useState<string>();
  const status = useApi<Status>('status');
  const google = status.data?.integrations.find((i) => i.id === 'gmail')?.connected ?? false;

  const reload = useCallback(
    () => api<MeetingDetail>(`meetings/${id}`).then(
      (data) => {
        setMeeting(data);
        setLoadError('');
      },
      (e) => setLoadError(errorText(e)),
    ),
    [id],
  );
  useEffect(() => {
    // Panels stay mounted so unsaved edits survive tab changes; the tab lives in the URL.
    api<MeetingDetail>(`meetings/${id}`).then(
      (data) => {
        setMeeting(data);
        setTab(new URLSearchParams(window.location.search).get('tab') || 'brief');
      },
      (e) => setLoadError(errorText(e)),
    );
  }, [id]);

  // A failed refresh must not unmount the editors, so only a failed first load replaces the page.
  if (!meeting) return loadError ? <ErrorNote message={loadError} /> : <Loading />;

  const select = (next: string) => {
    setTab(next);
    window.history.replaceState(null, '', `?tab=${next}`);
  };
  // Arrow keys, Home and End move between tabs, as screen reader users expect.
  const moveTab = (event: KeyboardEvent) => {
    const at = TABS.findIndex(([key]) => key === tab);
    const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: TABS.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    const [key] = TABS[(to + TABS.length) % TABS.length];
    select(key);
    document.getElementById(`tab-${key}`)?.focus();
  };
  const destroy = () => {
    if (!window.confirm(`Delete "${meeting.title}" with its brief, agenda, notes and actions? This cannot be undone.`)) return;
    remove.run('delete', async () => {
      await api(`meetings/${id}`, { method: 'DELETE' });
      router.push('/');
    });
  };
  const patch = (change: Partial<MeetingDetail>) => setMeeting((m) => m && { ...m, ...change });

  return (
    <>
      <PageHead title={meeting.title} sub={`${formatDate(meeting.date)} at ${formatTime(meeting)}, ${meeting.durationMinutes} minutes`}>
        {meeting.videoUrl && <a className="button primary" href={meeting.videoUrl} target="_blank" rel="noopener noreferrer">Join {videoPlatform(meeting.videoUrl)}</a>}
        {google ? (
          <Button
            busy={calendar.busy === 'event'}
            busyLabel="Saving to Google"
            onClick={() => calendar.run('event', async () => setCalendarLink((await api<{ link: string }>(`meetings/${id}/google/event`, { method: 'POST', body: {} })).link))}
          >
            {calendarLink === undefined ? 'Save to Google Calendar' : 'Saved to Google Calendar'}
          </Button>
        ) : (
          <a className="button secondary" href={googleCalendarUrl(meeting)} target="_blank" rel="noopener noreferrer">Add to Google Calendar</a>
        )}
        <Link className="button secondary" href={`/meetings/new?from=${id}`}>Schedule follow-up</Link>
        <Link className="button secondary" href={`/meetings/${id}/edit`}>Edit</Link>
        <Button variant="danger" onClick={destroy} busy={remove.busy === 'delete'}>Delete</Button>
      </PageHead>
      <ErrorNote message={remove.error || calendar.error || loadError} />
      {calendarLink && <p role="status"><a href={calendarLink} target="_blank" rel="noopener noreferrer">Open the calendar event</a></p>}
      <dl className="facts">
        <dt>Objective</dt><dd>{meeting.objective || <span className="muted">Not set</span>}</dd>
        {meeting.location && <><dt>Location</dt><dd>{meeting.location}</dd></>}
        {meeting.status !== 'scheduled' && <><dt>Status</dt><dd>{meeting.status}</dd></>}
      </dl>

      <div className="tabs" role="tablist" onKeyDown={moveTab}>
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" id={`tab-${key}`} aria-controls={`panel-${key}`} aria-selected={tab === key} tabIndex={tab === key ? 0 : -1} onClick={() => select(key)}>
            {label}
          </button>
        ))}
      </div>
      {TABS.map(([key]) => (
        <div key={key} role="tabpanel" id={`panel-${key}`} aria-labelledby={`tab-${key}`} hidden={tab !== key}>
          {key === 'brief' && <BriefPanel meeting={meeting} onChange={(brief) => patch({ brief })} />}
          {key === 'people' && (meeting.participants.length ? (
            <div className="cards">
              {meeting.participants.map((p) => (
                <PersonCard key={p.id} person={p} onChange={(next) => setMeeting((m) => m && { ...m, participants: m.participants.map((x) => (x.id === next.id ? next : x)) })} />
              ))}
            </div>
          ) : <Empty title="No participants"><Link href={`/meetings/${id}/edit`}>Add participants</Link></Empty>)}
          {key === 'agenda' && <AgendaPanel meeting={meeting} onChange={(agenda) => patch({ agenda })} />}
          {key === 'notes' && <NotesPanel meeting={meeting} onChange={setMeeting} />}
          {key === 'ask' && <AskPanel meetingId={meeting.id} />}
          {key === 'follow-up' && <FollowUpPanel google={google} meeting={meeting} onChange={(email) => patch({ email })} reload={reload} />}
        </div>
      ))}
    </>
  );
}
