'use client';

import { useParams, useRouter } from 'next/navigation';
import { PersonCard } from '@/components/person-card';
import { PersonForm } from '@/components/person-form';
import { Button, ErrorNote, Loading, PageHead } from '@/components/ui';
import { api, useAction, useApi } from '@/lib/api-client';
import type { Participant } from '@/lib/types';

export default function Person() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const person = useApi<Participant>(`participants/${id}`);
  const remove = useAction();
  if (!person.data) return person.error ? <ErrorNote message={person.error} /> : <Loading />;
  const data = person.data;
  const destroy = () => {
    if (!window.confirm(`Delete ${data.name}? They are removed from every meeting. This cannot be undone.`)) return;
    remove.run('delete', async () => {
      await api(`participants/${id}`, { method: 'DELETE' });
      router.push('/people');
    });
  };
  return (
    <>
      <PageHead title={data.name}>
        <Button variant="danger" onClick={destroy} busy={remove.busy === 'delete'}>Delete person</Button>
      </PageHead>
      <ErrorNote message={remove.error} />
      <div className="columns">
        <section><PersonForm person={data} onSaved={person.reload} /></section>
        <aside><PersonCard person={data} onChange={person.reload} /></aside>
      </div>
    </>
  );
}
