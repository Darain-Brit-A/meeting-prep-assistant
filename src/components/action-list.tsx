'use client';

import Link from 'next/link';
import { api, useAction } from '@/lib/api-client';
import { todayIso } from '@/lib/format';
import type { ActionItem, Participant } from '@/lib/types';
import { Button, ErrorNote } from './ui';

export function ActionList({
  actions, people, onChange, showMeeting = false,
}: {
  actions: ActionItem[];
  people: Participant[];
  onChange: () => void;
  showMeeting?: boolean;
}) {
  const action = useAction();
  const update = (id: number, body: object) =>
    action.run(`a${id}`, async () => {
      await api(`actions/${id}`, { method: 'PATCH', body });
      onChange();
    });
  const remove = (item: ActionItem) => {
    if (!window.confirm(`Delete "${item.description}"?`)) return;
    action.run(`a${item.id}`, async () => {
      await api(`actions/${item.id}`, { method: 'DELETE' });
      onChange();
    });
  };

  return (
    <>
      <ErrorNote message={action.error} />
      <ul className="actions">
        {actions.map((a) => {
          const overdue = a.status === 'open' && a.dueDate && a.dueDate < todayIso();
          return (
            <li key={a.id} className={a.status}>
              <input
                type="checkbox"
                aria-label={`Done: ${a.description}`}
                checked={a.status === 'done'}
                disabled={action.busy === `a${a.id}`}
                onChange={(e) => update(a.id, { status: e.target.checked ? 'done' : 'open' })}
              />
              <div>
                <span className="description">{a.description}</span>
                <small className="muted">
                  {showMeeting && <Link href={`/meetings/${a.meetingId}?tab=follow-up`}>{a.meetingTitle}</Link>}
                  {a.source === 'ai' && (a.evidence
                    ? <span title={`“${a.evidence}”`}>Extracted by AI, quote found in notes</span>
                    : <span className="warn">Extracted by AI, no matching quote: check it</span>)}
                  {!a.assigneeId && a.assigneeName && <span>Named: {a.assigneeName}</span>}
                  {overdue && <span className="warn">Overdue</span>}
                </small>
              </div>
              <select aria-label="Assignee" value={a.assigneeId ?? ''} onChange={(e) => update(a.id, { assigneeId: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Unassigned</option>
                {a.assigneeId && !people.some((p) => p.id === a.assigneeId) && <option value={a.assigneeId}>{a.assigneeName}</option>}
                {people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
              <input type="date" aria-label="Due date" defaultValue={a.dueDate} key={a.dueDate} onBlur={(e) => e.target.value !== a.dueDate && update(a.id, { dueDate: e.target.value })} />
              <Button variant="quiet" onClick={() => remove(a)}>Delete</Button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
