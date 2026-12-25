'use client';

import { useState } from 'react';
import { api, useAction } from '@/lib/api-client';
import { inertMarkdown } from '@/lib/markdown';
import type { Brief, BriefContent, BriefItem, MeetingDetail } from '@/lib/types';
import { BriefEditor, SECTIONS } from './brief-editor';
import { Button, Empty, ErrorNote } from './ui';

export function Claim({ item }: { item: BriefItem }) {
  if (item.basis === 'provided') {
    return <>{item.text} <span className="source"><mark className="quote">“{item.evidence}”</mark></span></>;
  }
  return item.basis === 'suggested' ? <span className="suggested">{item.text}</span> : <>{item.text}</>;
}

export const Legend = () => (
  <p className="legend">
    <span><mark>Highlighted</mark> is copied from your records. The line above it is AI wording, so check it fits.</span>
    <span><span className="suggested">Dotted underline</span> is an AI suggestion, not a fact.</span>
    <span>Plain lines are your edits.</span>
  </p>
);

export function briefToText(title: string, content: BriefContent) {
  const line = (i: BriefItem) => `- ${inertMarkdown(i.text)}${i.basis === 'suggested' ? ' [AI suggestion]' : i.basis === 'provided' ? ` [your records: “${inertMarkdown(i.evidence)}”]` : ''}`;
  return [
    `# Meeting brief: ${inertMarkdown(title)}`, '', '## Purpose', line(content.purpose),
    ...SECTIONS.flatMap(([key, label, empty]) => ['', `## ${label}`, ...(content[key].length ? content[key].map(line) : [empty])]),
  ].join('\n');
}

export function BriefPanel({ meeting, onChange }: { meeting: MeetingDetail; onChange: (brief: Brief) => void }) {
  const action = useAction();
  const { brief } = meeting;
  const [editing, setEditing] = useState(false);
  const edited = brief && [brief.content.purpose, ...SECTIONS.flatMap(([key]) => brief.content[key])].some((i) => i.basis === 'yours');
  const generate = () => {
    if (edited && !window.confirm('Replace the brief, including your edits?')) return;
    return action.run('generate', async () => onChange(await api<Brief>(`meetings/${meeting.id}/brief`, { method: 'POST' })));
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([briefToText(meeting.title, brief!.content)], { type: 'text/markdown' }));
    Object.assign(document.createElement('a'), { href: url, download: `brief-${meeting.id}.md` }).click();
    URL.revokeObjectURL(url);
  };

  return (
    <section>
      <div className="section-head">
        <h2>Meeting brief</h2>
        <div className="row">
          {brief && !editing && <Button onClick={() => setEditing(true)}>Edit</Button>}
          {brief && <Button onClick={download}>Download</Button>}
          <Button variant="primary" disabled={editing} onClick={generate} busy={action.busy === 'generate'} busyLabel="Writing your brief">
            {brief ? 'Regenerate brief' : 'Generate brief'}
          </Button>
        </div>
      </div>
      <ErrorNote message={action.error} />
      {!brief ? (
        <Empty title="No brief yet">
          Add an objective, background and participants, then generate. Earlier meetings with the same people are included.
        </Empty>
      ) : editing ? (
        <BriefEditor meetingId={meeting.id} brief={brief} onCancel={() => setEditing(false)} onSaved={(next) => { onChange(next); setEditing(false); }} />
      ) : (
        <article className="card brief">
          <Legend />
          <div className="brief-section purpose">
            <h3>Purpose</h3>
            <p><Claim item={brief.content.purpose} /></p>
          </div>
          {SECTIONS.map(([key, label, empty]) => (
            <div key={key} className="brief-section">
              <h3>{label}</h3>
              {brief.content[key].length ? (
                <ul>{brief.content[key].map((item, i) => <li key={i}><Claim item={item} /></li>)}</ul>
              ) : (
                <p className="muted">{empty}</p>
              )}
            </div>
          ))}
          <footer className="muted small">
            Generated {new Date(brief.generatedAt).toLocaleString()} by {brief.model}. Check it before relying on it.
          </footer>
        </article>
      )}
    </section>
  );
}
