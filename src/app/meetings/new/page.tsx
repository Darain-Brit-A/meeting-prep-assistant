'use client';

import { MeetingForm } from '@/components/meeting-form';
import { PageHead } from '@/components/ui';

export default function NewMeeting() {
  return (
    <>
      <PageHead title="New meeting" />
      <MeetingForm />
    </>
  );
}
