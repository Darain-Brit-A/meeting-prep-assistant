'use client';

import { useState, type FormEvent } from 'react';
import { api, useAction, useUnsavedWarning } from '@/lib/api-client';
import type { Participant } from '@/lib/types';
import { Button, ErrorNote, Field } from './ui';

const fields = (p?: Participant) => ({
  name: p?.name ?? '', email: p?.email ?? '', jobTitle: p?.jobTitle ?? '',
  organization: p?.organization ?? '', background: p?.background ?? '', notes: p?.notes ?? '',
});

export function PersonForm({ person, onSaved }: { person?: Participant; onSaved: (p: Participant) => void }) {
  const initial = fields(person);
  const [form, setForm] = useState(initial);
  const action = useAction();
  useUnsavedWarning(JSON.stringify(form) !== JSON.stringify(initial));
  const bind = (key: keyof typeof form) => ({
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm((f) => ({ ...f, [key]: e.target.value })),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    action.run('save', async () => {
      const saved = await api<Participant>(person ? `participants/${person.id}` : 'participants', {
        method: person ? 'PATCH' : 'POST',
        body: form,
      });
      // The server trims values; show what was stored so nothing looks unsaved.
      setForm(person ? fields(saved) : initial);
      onSaved(saved);
    });
  };
  return (
    <form className="card form" onSubmit={submit}>
      <div className="grid-2">
        <Field label="Name"><input required maxLength={120} {...bind('name')} /></Field>
        <Field label="Email"><input type="email" maxLength={200} {...bind('email')} /></Field>
        <Field label="Job title"><input maxLength={160} {...bind('jobTitle')} /></Field>
        <Field label="Organisation"><input maxLength={160} {...bind('organization')} /></Field>
      </div>
      <Field label="Background" hint="Only what you know to be true. This app does not look anyone up.">
        <textarea rows={4} maxLength={20000} {...bind('background')} />
      </Field>
      <Field label="Your notes"><textarea rows={3} maxLength={10000} {...bind('notes')} /></Field>
      <ErrorNote message={action.error} />
      <div><Button type="submit" variant="primary" busy={action.busy === 'save'} busyLabel="Saving">{person ? 'Save profile' : 'Add person'}</Button></div>
    </form>
  );
}
