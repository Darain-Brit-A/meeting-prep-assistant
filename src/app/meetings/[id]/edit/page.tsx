'use client';

import { useParams } from 'next/navigation';
import { MeetingForm } from '@/components/meeting-form';
import { ErrorNote, Loading, PageHead } from '@/components/ui';
import { useApi } from '@/lib/api-client';
import type { MeetingDetail } from '@/lib/types';

export default function EditMeeting() {
  const { id } = useParams<{ id: string }>();
  const meeting = useApi<MeetingDetail>(`meetings/${id}`);
  return (
    <>
      <PageHead title="Edit meeting" />
      <ErrorNote message={meeting.error} />
      {meeting.data ? <MeetingForm meeting={meeting.data} /> : !meeting.error && <Loading />}
    </>
  );
}
