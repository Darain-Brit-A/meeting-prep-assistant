'use client';

import { useState } from 'react';
import { api, useAction, useUnsavedWarning } from '@/lib/api-client';
import { clockAfter } from '@/lib/time';
import type { AgendaItem, MeetingDetail } from '@/lib/types';
import { Button, Empty, ErrorNote } from './ui';

type Row = AgendaItem & { key: string };
const withKeys = (items: AgendaItem[]): Row[] => items.map((item) => ({ ...item, key: crypto.randomUUID() }));

export function AgendaPanel({ meeting, onChange }: { meeting: MeetingDetail; onChange: (items: AgendaItem[]) => void }) {
  const [rows, setRows] = useState<Row[]>(() => withKeys(meeting.agenda));
  const [dirty, setDirty] = useState(false);
  const action = useAction();
  useUnsavedWarning(dirty);
  const total = rows.reduce((sum, r) => sum + (r.durationMinutes || 0), 0);
  const difference = meeting.durationMinutes - total;

  const edit = (next: Row[]) => {
    setRows(next);
    setDirty(true);
  };
  const patch = (index: number, change: Partial<Row>) =>
    edit(rows.map((r, i) => (i === index ? { ...r, ...change } : r)));
  const move = (index: number, by: number) => {
    const next = [...rows];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    edit(next);
  };
  const accept = (items: AgendaItem[]) => {
    setRows(withKeys(items));
    setDirty(false);
    onChange(items);
  };

  const generate = () => {
    if (rows.length && !window.confirm('Replace the current agenda with a new one?')) return;
    action.run('generate', async () => accept(await api(`meetings/${meeting.id}/agenda`, { method: 'POST' })));
  };
  const save = () =>
    action.run('save', async () => {
      const bad = rows.findIndex((r) => !r.title.trim() || !(r.durationMinutes >= 1));
      if (bad >= 0) throw new Error(`Item ${bad + 1} needs a title and at least 1 minute.`);
      accept(await api(`meetings/${meeting.id}/agenda`, {
        method: 'PUT',
        body: { items: rows.map((r) => ({ title: r.title, description: r.description, durationMinutes: r.durationMinutes, owner: r.owner })) },
      }));
    });

  return (
    <section>
      <div className="section-head">
        <h2>Agenda</h2>
        <div className="row">
          {meeting.agenda.length > 0 && !dirty && (
            <>
              <a className="button secondary" href={`/api/meetings/${meeting.id}/export?format=md`}>Export agenda</a>
              <a className="button secondary" href={`/api/meetings/${meeting.id}/export?format=ics`}>Calendar file</a>
            </>
          )}
          <Button onClick={generate} busy={action.busy === 'generate'} busyLabel="Drafting agenda">
            Generate with AI
          </Button>
          <Button variant="primary" onClick={save} busy={action.busy === 'save'} disabled={!dirty}>Save agenda</Button>
        </div>
      </div>
      <ErrorNote message={action.error} />
      <fieldset className="bare" disabled={Boolean(action.busy)}>
      {rows.length === 0 ? (
        <Empty title="No agenda yet">Generate one from the objective, or add items yourself.</Empty>
      ) : (
        <>
          <div className="timeline" aria-hidden>
            {rows.map((r) => <span key={r.key} style={{ flexGrow: r.durationMinutes || 0 }} title={r.title}>{r.durationMinutes}</span>)}
          </div>
          <p className={difference === 0 ? 'muted' : 'warn'}>
            {total} of {meeting.durationMinutes} minutes planned
            {difference > 0 && `, ${difference} unallocated`}
            {difference < 0 && `, ${-difference} over`}
            {dirty && '. Unsaved changes.'}
          </p>
          <ol className="agenda">
            {rows.map((r, i) => (
              <li key={r.key}>
                <span className="start">{clockAfter(meeting.time, rows.slice(0, i).reduce((sum, x) => sum + (x.durationMinutes || 0), 0))}</span>
                <div>
                <div className="agenda-main">
                  <input aria-label={`Item ${i + 1} title`} value={r.title} maxLength={200} placeholder="Topic" onChange={(e) => patch(i, { title: e.target.value })} />
                  <input aria-label={`Item ${i + 1} minutes`} type="number" min={1} max={1440} value={r.durationMinutes || ''} onChange={(e) => patch(i, { durationMinutes: Math.trunc(Number(e.target.value)) })} />
                  <select aria-label={`Item ${i + 1} owner`} value={r.owner} onChange={(e) => patch(i, { owner: e.target.value })}>
                    <option value="">No owner</option>
                    {[...new Set([...meeting.participants.map((p) => p.name), r.owner].filter(Boolean))].map((n) => <option key={n}>{n}</option>)}
                  </select>
                </div>
                <textarea aria-label={`Item ${i + 1} details`} rows={2} value={r.description} maxLength={2000} placeholder="Details" onChange={(e) => patch(i, { description: e.target.value })} />
                <div className="row">
                  <Button variant="quiet" disabled={i === 0} onClick={() => move(i, -1)}>Move up</Button>
                  <Button variant="quiet" disabled={i === rows.length - 1} onClick={() => move(i, 1)}>Move down</Button>
                  <Button variant="quiet" onClick={() => edit(rows.filter((_, x) => x !== i))}>Remove</Button>
                </div>
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
      <Button onClick={() => edit([...rows, { key: crypto.randomUUID(), title: '', description: '', durationMinutes: 5, owner: '' }])}>
        Add item
      </Button>
      </fieldset>
    </section>
  );
}
