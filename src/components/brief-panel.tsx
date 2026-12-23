'use client';

import { api, useAction } from '@/lib/api-client';
import type { Brief, BriefContent, BriefItem, MeetingDetail } from '@/lib/types';
import { Button, Empty, ErrorNote } from './ui';

const SECTIONS: [Exclude<keyof BriefContent, 'purpose'>, string, string][] = [
  ['background', 'Background', 'No background found.'],
  ['previousDiscussions', 'Previous discussions', 'No earlier meetings with these people are recorded.'],
  ['talkingPoints', 'Talking points', 'None.'],
  ['questions', 'Questions to ask', 'None.'],
  ['challenges', 'Potential challenges', 'None.'],
  ['desiredOutcomes', 'Desired outcomes', 'None.'],
  ['nextSteps', 'Recommended next steps', 'None.'],
];

export function Claim({ item }: { item: BriefItem }) {
  if (item.basis === 'provided') {
    return <>{item.text} <mark className="quote">“{item.evidence}”</mark></>;
  }
  return <span className="suggested">{item.text}</span>;
}

export const Legend = () => (
  <p className="legend">
    <mark>Highlighted words</mark> are copied from your records; the sentence beside them is AI wording, so check it fits.
    <span className="suggested">Dotted underline</span> is an AI suggestion, not a verified fact.
  </p>
);

export function briefToText(title: string, content: BriefContent) {
  const line = (i: BriefItem) => `- ${i.text} ${i.basis === 'suggested' ? '[AI suggestion]' : `[your records: “${i.evidence}”]`}`;
  return [
    `# Meeting brief: ${title}`, '', '## Purpose', line(content.purpose),
    ...SECTIONS.flatMap(([key, label, empty]) => ['', `## ${label}`, ...(content[key].length ? content[key].map(line) : [empty])]),
  ].join('\n');
}

export function BriefPanel({ meeting, onChange }: { meeting: MeetingDetail; onChange: (brief: Brief) => void }) {
  const action = useAction();
  const { brief } = meeting;
  const generate = () =>
    action.run('generate', async () => onChange(await api<Brief>(`meetings/${meeting.id}/brief`, { method: 'POST' })));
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
          {brief && <Button onClick={download}>Download</Button>}
          <Button variant="primary" onClick={generate} busy={action.busy === 'generate'} busyLabel="Writing your brief">
            {brief ? 'Regenerate brief' : 'Generate brief'}
          </Button>
        </div>
      </div>
      <ErrorNote message={action.error} />
      {!brief ? (
        <Empty title="No brief yet">
          Add an objective, background and participants, then generate. Earlier meetings with the same people are included.
        </Empty>
      ) : (
        <article className="card brief">
          <Legend />
          <h3>Purpose</h3>
          <p><Claim item={brief.content.purpose} /></p>
          {SECTIONS.map(([key, label, empty]) => (
            <div key={key}>
              <h3>{label}</h3>
              {brief.content[key].length ? (
                <ul>{brief.content[key].map((item, i) => <li key={i}><Claim item={item} /></li>)}</ul>
              ) : (
                <p className="muted">{empty}</p>
              )}
            </div>
          ))}
          <p className="muted small">
            Generated {new Date(brief.generatedAt).toLocaleString()} by {brief.model}. Check it before relying on it.
          </p>
        </article>
      )}
    </section>
  );
}
