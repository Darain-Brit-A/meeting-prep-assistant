'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense } from 'react';
import { MeetingForm } from '@/components/meeting-form';
import { ErrorNote, Loading, PageHead } from '@/components/ui';
import { useApi } from '@/lib/api-client';
import type { MeetingDetail } from '@/lib/types';

function FollowUp({ from }: { from: string }) {
  const source = useApi<MeetingDetail>(`meetings/${from}`);
  if (source.error) return <ErrorNote message={source.error} />;
  return source.data ? <MeetingForm from={source.data} /> : <Loading />;
}

function Form() {
  // Read from the router: during a client-side navigation window.location still holds the old URL.
  const from = useSearchParams().get('from') ?? '';
  return (
    <>
      <PageHead title={from ? 'Schedule a follow-up' : 'New meeting'} />
      {/^\d+$/.test(from) ? <FollowUp from={from} /> : <MeetingForm />}
    </>
  );
}

export default function NewMeeting() {
  return (
    <Suspense fallback={<Loading />}>
      <Form />
    </Suspense>
  );
}
