'use client';

import { useState } from 'react';
import { ActionList } from '@/components/action-list';
import { Empty, ErrorNote, Loading, PageHead } from '@/components/ui';
import { useApi } from '@/lib/api-client';
import type { ActionItem, Participant } from '@/lib/types';

export default function Actions() {
  const [status, setStatus] = useState('open');
  const actions = useApi<ActionItem[]>(`actions?status=${status}`);
  const people = useApi<Participant[]>('participants');
  return (
    <>
      <PageHead title="Action items">
        <select aria-label="Show" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="open">Outstanding</option>
          <option value="done">Done</option>
          <option value="all">All</option>
        </select>
      </PageHead>
      <ErrorNote message={actions.error || people.error} />
      {!actions.data || !people.data ? !actions.error && <Loading /> : actions.data.length
        ? <ActionList showMeeting actions={actions.data} people={people.data} onChange={actions.reload} />
        : <Empty title="Nothing here">Action items come from meeting summaries, or you can add them on a meeting.</Empty>}
    </>
  );
}
