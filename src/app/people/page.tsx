'use client';

import Link from 'next/link';
import { PersonForm } from '@/components/person-form';
import { Empty, ErrorNote, Loading, PageHead } from '@/components/ui';
import { useApi } from '@/lib/api-client';
import type { Participant } from '@/lib/types';

export default function People() {
  const people = useApi<Participant[]>('participants');
  return (
    <>
      <PageHead title="People" sub="Profiles built from what you know about each person." />
      <ErrorNote message={people.error} />
      <div className="columns">
        <section>
          {!people.data ? !people.error && <Loading /> : people.data.length ? (
            <ul className="list">
              {people.data.map((p) => (
                <li key={p.id} className="mini">
                  <Link href={`/people/${p.id}`}>{p.name}</Link>
                  <small className="muted">{[p.jobTitle, p.organization].filter(Boolean).join(', ') || 'No role recorded'}</small>
                </li>
              ))}
            </ul>
          ) : <Empty title="No people yet">Add the first profile using the form.</Empty>}
        </section>
        <aside><h2>Add a person</h2><PersonForm onSaved={people.reload} /></aside>
      </div>
    </>
  );
}
