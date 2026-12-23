'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { api, useAction, useApi } from '@/lib/api-client';
import { todayIso } from '@/lib/format';
import type { Meeting, MeetingDetail, Participant } from '@/lib/types';
import { Button, ErrorNote, Field } from './ui';

export function MeetingForm({ meeting }: { meeting?: MeetingDetail }) {
  const router = useRouter();
  const people = useApi<Participant[]>('participants');
  const save = useAction();
  const add = useAction();
  const [form, setForm] = useState({
    title: meeting?.title ?? '',
    date: meeting?.date ?? todayIso(),
    time: meeting?.time ?? '10:00',
    durationMinutes: String(meeting?.durationMinutes ?? 30),
    objective: meeting?.objective ?? '',
    context: meeting?.context ?? '',
    location: meeting?.location ?? '',
    videoUrl: meeting?.videoUrl ?? '',
    status: meeting?.status ?? ('scheduled' as Meeting['status']),
  });
  const [selected, setSelected] = useState<number[]>(meeting?.participants.map((p) => p.id) ?? []);
  const [newName, setNewName] = useState('');

  const bind = (key: keyof typeof form) => ({
    name: key,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  });

  async function submit(event: FormEvent) {
    event.preventDefault();
    await save.run('save', async () => {
      const saved = await api<MeetingDetail>(meeting ? `meetings/${meeting.id}` : 'meetings', {
        method: meeting ? 'PATCH' : 'POST',
        body: { ...form, durationMinutes: Number(form.durationMinutes), participantIds: selected },
      });
      router.push(`/meetings/${saved.id}`);
    });
  }

  const addPerson = () =>
    add.run('add', async () => {
      const person = await api<Participant>('participants', { method: 'POST', body: { name: newName } });
      setSelected((ids) => [...ids, person.id]);
      setNewName('');
      people.reload();
    });

  return (
    <form className="card form" onSubmit={submit}>
      <Field label="Title"><input required maxLength={200} {...bind('title')} /></Field>
      <div className="grid-3">
        <Field label="Date"><input type="date" required {...bind('date')} /></Field>
        <Field label="Start time"><input type="time" required {...bind('time')} /></Field>
        <Field label="Length (minutes)"><input type="number" required min={5} max={1440} {...bind('durationMinutes')} /></Field>
      </div>
      <Field label="Objective" hint="What should be true when the meeting ends?">
        <textarea rows={2} maxLength={2000} {...bind('objective')} />
      </Field>
      <Field label="Background" hint="History, constraints, numbers. The brief uses only what you give it.">
        <textarea rows={5} maxLength={10000} {...bind('context')} />
      </Field>
      <div className="grid-2">
        <Field label="Location"><input maxLength={300} {...bind('location')} /></Field>
        <Field label="Video link"><input type="url" placeholder="https://" maxLength={500} {...bind('videoUrl')} /></Field>
      </div>
      {meeting && (
        <Field label="Status">
          <select {...bind('status')}>
            <option value="scheduled">Scheduled</option>
            <option value="completed">Completed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </Field>
      )}

      <fieldset>
        <legend>Participants</legend>
        <ErrorNote message={people.error} />
        <div className="checks">
          {people.data?.map((p) => (
            <label key={p.id}>
              <input
                type="checkbox"
                checked={selected.includes(p.id)}
                onChange={(e) =>
                  setSelected((ids) => (e.target.checked ? [...ids, p.id] : ids.filter((id) => id !== p.id)))
                }
              />
              {p.name}
              {p.organization && <small>{p.organization}</small>}
            </label>
          ))}
        </div>
        <div className="row">
          <input
            aria-label="New participant name"
            placeholder="Add someone new by name"
            value={newName}
            maxLength={120}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              if (newName.trim()) addPerson();
            }}
          />
          <Button onClick={addPerson} busy={add.busy === 'add'} disabled={!newName.trim()}>Add person</Button>
        </div>
        <ErrorNote message={add.error} />
      </fieldset>

      <ErrorNote message={save.error} />
      <div className="row">
        <Button type="submit" variant="primary" busy={save.busy === 'save'} busyLabel="Saving">
          {meeting ? 'Save changes' : 'Create meeting'}
        </Button>
        <Link className="button quiet" href={meeting ? `/meetings/${meeting.id}` : '/'}>Cancel</Link>
      </div>
    </form>
  );
}
