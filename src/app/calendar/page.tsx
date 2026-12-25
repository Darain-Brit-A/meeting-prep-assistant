'use client';

import Link from 'next/link';
import { useState } from 'react';
import { Button, ErrorNote, PageHead } from '@/components/ui';
import { api, useAction, useApi } from '@/lib/api-client';
import { formatDate, formatTime, monthGrid, todayIso } from '@/lib/format';
import type { MeetingSummary } from '@/lib/types';

export default function Calendar() {
  const meetings = useApi<MeetingSummary[]>('meetings');
  const upload = useAction();
  const [imported, setImported] = useState('');
  const importFile = (input: HTMLInputElement) => {
    const chosen = input.files?.[0];
    input.value = '';
    if (!chosen) return;
    setImported('');
    upload.run('import', async () => {
      const result = await api<{ created: number; skipped: number; unreadable: number; recurring: number }>('import/ics', {
        method: 'POST', body: { content: await chosen.text() },
      });
      setImported(
        `Imported ${result.created} meeting${result.created === 1 ? '' : 's'}` +
          (result.skipped ? `, skipped ${result.skipped} already imported` : '') +
          (result.unreadable ? `, could not read ${result.unreadable}` : '') +
          (result.recurring ? '. Repeating events were imported once, on their first date' : '') + '.',
      );
      meetings.reload();
    });
  };
  const [cursor, setCursor] = useState(() => todayIso().slice(0, 7));
  const [year, month] = cursor.split('-').map(Number);
  const days = monthGrid(year, month - 1);
  const shift = (by: number) => setCursor(new Date(Date.UTC(year, month - 1 + by, 1)).toISOString().slice(0, 7));

  return (
    <>
      <PageHead title={formatDate(`${cursor}-01`, { month: 'long', year: 'numeric' })}>
        <label className="button secondary file-button">
          {upload.busy ? 'Importing' : 'Import .ics'}
          <input type="file" accept=".ics,text/calendar" className="sr-only" disabled={Boolean(upload.busy)} onChange={(e) => importFile(e.target)} />
        </label>
        <Button onClick={() => shift(-1)}>Previous</Button>
        <Button onClick={() => setCursor(todayIso().slice(0, 7))}>Today</Button>
        <Button onClick={() => shift(1)}>Next</Button>
      </PageHead>
      <ErrorNote message={meetings.error || upload.error} />
      {imported && <p role="status">{imported}</p>}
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
                <Link key={m.id} href={`/meetings/${m.id}`} className={m.status}>{formatTime(m)} {m.title}</Link>
              ))}
            </div>
          );
        })}
      </div>
    </>
  );
}
