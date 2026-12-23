'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, ErrorNote, PageHead } from '@/components/ui';
import { useApi } from '@/lib/api-client';
import { formatDate, monthGrid, todayIso } from '@/lib/format';
import type { MeetingSummary } from '@/lib/types';

export default function Calendar() {
  const meetings = useApi<MeetingSummary[]>('meetings');
  const [cursor, setCursor] = useState(() => todayIso().slice(0, 7));
  const [year, month] = cursor.split('-').map(Number);
  const days = monthGrid(year, month - 1);
  const shift = (by: number) => setCursor(new Date(Date.UTC(year, month - 1 + by, 1)).toISOString().slice(0, 7));

  return (
    <>
      <PageHead title={formatDate(`${cursor}-01`, { month: 'long', year: 'numeric' })}>
        <Button onClick={() => shift(-1)}>Previous</Button>
        <Button onClick={() => setCursor(todayIso().slice(0, 7))}>Today</Button>
        <Button onClick={() => shift(1)}>Next</Button>
      </PageHead>
      <ErrorNote message={meetings.error} />
      <div className="calendar">
        {days.slice(0, 7).map((d) => <div key={`h${d}`} className="weekday">{formatDate(d, { weekday: 'short' })}</div>)}
        {days.map((day) => {
          const items = meetings.data?.filter((m) => m.date === day) ?? [];
          const classes = ['day', day.startsWith(cursor) ? '' : 'outside', day === todayIso() ? 'today' : '', items.length ? 'busy' : ''];
          return (
            <div key={day} className={classes.join(' ')}>
              <time dateTime={day}>
                <span className="short">{Number(day.slice(8))}</span>
                <span className="long">{formatDate(day, { weekday: 'long', day: 'numeric', month: 'short' })}</span>
              </time>
              {items.map((m) => (
                <Link key={m.id} href={`/meetings/${m.id}`} className={m.status}>{m.time} {m.title}</Link>
              ))}
            </div>
          );
        })}
      </div>
    </>
  );
}
