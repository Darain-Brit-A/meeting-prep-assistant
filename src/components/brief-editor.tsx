'use client';

import { useState } from 'react';
import { api, useAction, useUnsavedWarning } from '@/lib/api-client';
import type { Brief, BriefContent, BriefItem } from '@/lib/types';
import { Button, ErrorNote, Field } from './ui';

export const SECTIONS: [Exclude<keyof BriefContent, 'purpose'>, string, string][] = [
  ['background', 'Background', 'No background found.'],
  ['previousDiscussions', 'Previous discussions', 'No earlier meetings with these people are recorded.'],
  ['talkingPoints', 'Talking points', 'None.'],
  ['questions', 'Questions to ask', 'None.'],
  ['challenges', 'Potential challenges', 'None.'],
  ['desiredOutcomes', 'Desired outcomes', 'None.'],
  ['nextSteps', 'Recommended next steps', 'None.'],
];

const toLines = (items: BriefItem[]) => items.map((i) => i.text).join('\n');

/** Unchanged lines keep their source label; new or reworded lines become the user's own. */
const fromLines = (value: string, before: BriefItem[]): BriefItem[] =>
  value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((text) => before.find((i) => i.text === text) ?? { text, basis: 'yours', evidence: '' });

export function BriefEditor({
  meetingId, brief, onSaved, onCancel,
}: {
  meetingId: number;
  brief: Brief;
  onSaved: (brief: Brief) => void;
  onCancel: () => void;
}) {
  const initial = Object.fromEntries([
    ['purpose', brief.content.purpose.text],
    ...SECTIONS.map(([key]) => [key, toLines(brief.content[key])]),
  ]) as Record<keyof BriefContent, string>;
  const [draft, setDraft] = useState(initial);
  const action = useAction();
  useUnsavedWarning(JSON.stringify(draft) !== JSON.stringify(initial));

  const save = () =>
    action.run('save', async () => {
      const content = Object.fromEntries([
        ['purpose', fromLines(draft.purpose.replace(/\n/g, ' '), [brief.content.purpose])[0]],
        ...SECTIONS.map(([key]) => [key, fromLines(draft[key], brief.content[key])]),
      ]);
      onSaved(await api<Brief>(`meetings/${meetingId}/brief`, { method: 'PUT', body: { content } }));
    });
  const bind = (key: keyof BriefContent) => ({
    value: draft[key],
    onChange: (e: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: e.target.value })),
  });

  return (
    <fieldset className="bare card form" disabled={Boolean(action.busy)}>
      <p className="muted">One point per line. Lines you leave unchanged keep their source.</p>
      <Field label="Purpose"><textarea rows={2} {...bind('purpose')} /></Field>
      {SECTIONS.map(([key, label]) => (
        <Field key={key} label={label}><textarea rows={4} {...bind(key)} /></Field>
      ))}
      <ErrorNote message={action.error} />
      <div className="row">
        <Button variant="primary" onClick={save} busy={action.busy === 'save'} busyLabel="Saving" disabled={!draft.purpose.trim()}>
          Save brief
        </Button>
        <Button variant="quiet" onClick={onCancel}>Cancel</Button>
      </div>
    </fieldset>
  );
}
