'use client';

import { Fragment, useState } from 'react';
import { MeetingRow } from '@/components/meeting-row';
import { Empty, ErrorNote, Loading, PageHead } from '@/components/ui';
import { useApi } from '@/lib/api-client';
import { isPast } from '@/lib/format';
import type { MeetingSummary } from '@/lib/types';

export default function History() {
  const [query, setQuery] = useState('');
  const meetings = useApi<MeetingSummary[]>(`meetings?q=${encodeURIComponent(query)}`);
  const past = meetings.data?.filter((m) => isPast(m)).reverse();
  return (
    <>
      <PageHead title="History" sub="Past, completed and cancelled meetings.">
        <input type="search" aria-label="Search meetings" placeholder="Search titles, people, notes and actions" value={query} onChange={(e) => setQuery(e.target.value)} />
      </PageHead>
      <ErrorNote message={meetings.error} />
      {!past ? !meetings.error && <Loading /> : past.length ? (
        <ul className="list">
          {past.map((m) => (
            <Fragment key={m.id}>
              <MeetingRow meeting={m} showReadiness={false} />
              {m.summary && <li className="summary">{m.summary}</li>}
            </Fragment>
          ))}
        </ul>
      ) : <Empty title={query ? 'No matches' : 'No past meetings yet'} />}
    </>
  );
}
