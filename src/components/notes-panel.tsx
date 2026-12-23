'use client';

import { useState } from 'react';
import { api, useAction, useUnsavedWarning } from '@/lib/api-client';
import type { MeetingDetail } from '@/lib/types';
import { Button, ErrorNote, Field } from './ui';

export function NotesPanel({ meeting, onChange }: { meeting: MeetingDetail; onChange: (m: MeetingDetail) => void }) {
  const [notes, setNotes] = useState(meeting.notes.notes);
  const [transcript, setTranscript] = useState(meeting.notes.transcript);
  const action = useAction();
  const dirty = notes !== meeting.notes.notes || transcript !== meeting.notes.transcript;
  useUnsavedWarning(dirty);

  const persist = () => api(`meetings/${meeting.id}/notes`, { method: 'PUT', body: { notes, transcript } });
  const save = () =>
    action.run('save', async () => {
      await persist();
      onChange(await api<MeetingDetail>(`meetings/${meeting.id}`));
    });
  const summarise = () =>
    action.run('summary', async () => {
      await persist();
      onChange(await api<MeetingDetail>(`meetings/${meeting.id}/summary`, { method: 'POST' }));
    });

  return (
    <section>
      <div className="section-head">
        <h2>Notes</h2>
        <div className="row">
          <Button onClick={save} busy={action.busy === 'save'} busyLabel="Saving" disabled={!dirty}>Save notes</Button>
          <Button variant="primary" onClick={summarise} busy={action.busy === 'summary'} busyLabel="Summarising" disabled={!notes.trim() && !transcript.trim()}>
            Summarise and extract actions
          </Button>
        </div>
      </div>
      <ErrorNote message={action.error} />
      <Field label="Meeting notes"><textarea rows={8} maxLength={100000} disabled={Boolean(action.busy)} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      <Field label="Transcript" hint="Paste a transcript from your recording or meeting tool.">
        <textarea rows={8} maxLength={400000} disabled={Boolean(action.busy)} value={transcript} onChange={(e) => setTranscript(e.target.value)} />
      </Field>

      {meeting.notes.summary && (
        <article className="card">
          <h3>Summary <small>(AI)</small></h3>
          <p className="pre">{meeting.notes.summary}</p>
          <h3>Decisions</h3>
          {meeting.decisions.length ? (
            <ul>
              {meeting.decisions.map((d) => (
                <li key={d.id}>
                  {d.text}
                  {d.evidence
                    ? <details className="evidence"><summary>Source</summary>“{d.evidence}”</details>
                    : <small className="warn"> No matching quote in your notes: check it.</small>}
                </li>
              ))}
            </ul>
          ) : <p className="muted">No decisions found.</p>}
          <p className="muted small">Action items are under Follow-up.</p>
        </article>
      )}
    </section>
  );
}
