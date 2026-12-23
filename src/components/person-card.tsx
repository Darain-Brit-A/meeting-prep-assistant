'use client';

import Link from 'next/link';
import { api, useAction } from '@/lib/api-client';
import type { Participant } from '@/lib/types';
import { Button, ErrorNote } from './ui';

export function PersonCard({ person, onChange }: { person: Participant; onChange: (p: Participant) => void }) {
  const action = useAction();
  const role = [person.jobTitle, person.organization].filter(Boolean).join(', ');
  return (
    <article className="card person">
      <header>
        <h3><Link href={`/people/${person.id}`}>{person.name}</Link></h3>
        <p className="muted">{role || 'No role recorded'}</p>
      </header>
      {person.background && <p className="clamp"><mark>{person.background}</mark></p>}
      {person.notes && <p className="clamp">{person.notes}</p>}
      {person.insights && (
        <>
          {person.insights.summary.length > 0 && (
            <>
              <h4>Summary of your notes</h4>
              <ul>{person.insights.summary.map((s, i) => <li key={i} title={`Source: “${s.evidence}”`}>{s.text}</li>)}</ul>
            </>
          )}
          <h4>Suggested topics <small>(AI)</small></h4>
          <ul>
            {person.insights.topics.map((t, i) => (
              <li key={i}><span className="suggested">{t.topic}</span><br /><small className="muted">{t.reason}</small></li>
            ))}
          </ul>
        </>
      )}
      <ErrorNote message={action.error} />
      <Button
        busy={action.busy === 'insights'}
        busyLabel="Reading your notes"
        onClick={() =>
          action.run('insights', async () =>
            onChange(await api<Participant>(`participants/${person.id}/insights`, { method: 'POST' })),
          )
        }
      >
        {person.insights ? 'Refresh topics' : 'Summarise and suggest topics'}
      </Button>
    </article>
  );
}
