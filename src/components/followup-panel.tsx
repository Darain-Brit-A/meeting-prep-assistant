'use client';

import { Fragment, useState, type FormEvent } from 'react';
import { api, useAction, useUnsavedWarning } from '@/lib/api-client';
import { formatDate } from '@/lib/format';
import { gmailComposeUrl, mailtoUrl } from '@/lib/links';
import type { EmailDraft, MeetingDetail } from '@/lib/types';
import { ActionList } from './action-list';
import { Button, Empty, ErrorNote, Field } from './ui';

export function FollowUpPanel({ google, meeting, onChange, reload }: { google: boolean; meeting: MeetingDetail; onChange: (email: EmailDraft) => void; reload: () => void }) {
  const [draft, setDraft] = useState<EmailDraft | null>(meeting.email);
  const [saved, setSaved] = useState<EmailDraft | null>(meeting.email);
  const [description, setDescription] = useState('');
  const [copied, setCopied] = useState(false);
  const [drafted, setDrafted] = useState(false);
  const email = useAction();
  const add = useAction();
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  useUnsavedWarning(dirty);
  const owners = meeting.actions.filter((a) => a.status === 'open');

  const accept = (next: EmailDraft) => {
    setDraft(next);
    setSaved(next);
    onChange(next);
  };
  const generate = () => {
    if (draft && !window.confirm('Replace the current draft with a new one?')) return;
    email.run('generate', async () => accept(await api<EmailDraft>(`meetings/${meeting.id}/email`, { method: 'POST' })));
  };
  const save = () => email.run('save', async () => accept(await api<EmailDraft>(`meetings/${meeting.id}/email`, { method: 'PUT', body: draft })));
  const addAction = (event: FormEvent) => {
    event.preventDefault();
    add.run('add', async () => {
      await api(`meetings/${meeting.id}/actions`, { method: 'POST', body: { description } });
      setDescription('');
      reload();
    });
  };
  const field = (key: keyof EmailDraft) => ({
    value: draft![key],
    onChange: (e: { target: { value: string } }) => {
      setDraft({ ...draft!, [key]: e.target.value });
      setCopied(false);
      setDrafted(false);
    },
  });

  return (
    <section>
      <div className="section-head"><h2>Action items</h2></div>
      <form className="row add-action" onSubmit={addAction}>
        <input aria-label="New action item" placeholder="Add an action item" value={description} maxLength={1000} onChange={(e) => setDescription(e.target.value)} />
        <Button type="submit" busy={add.busy === 'add'} disabled={!description.trim()}>Add action</Button>
      </form>
      <ErrorNote message={add.error} />
      {meeting.actions.length
        ? <ActionList actions={meeting.actions} people={meeting.participants} onChange={reload} />
        : <p className="muted">No action items yet. Summarise your notes or add one.</p>}

      {owners.length > 0 && (
        <div className="card">
          <h3>Open commitments</h3>
          <dl className="commitments">
            {[...new Set(owners.map((a) => a.assigneeName || 'Unassigned'))].map((name) => (
              <Fragment key={name}>
                <dt>{name}</dt>
                <dd>
                  {owners.filter((a) => (a.assigneeName || 'Unassigned') === name).map((a) => `${a.description}${a.dueDate ? ` (by ${formatDate(a.dueDate, { day: 'numeric', month: 'short', year: 'numeric' })})` : ''}`).join('; ')}
                </dd>
              </Fragment>
            ))}
          </dl>
        </div>
      )}

      <div className="section-head">
        <h2>Follow-up email</h2>
        <div className="row">
          <Button onClick={generate} busy={email.busy === 'generate'} busyLabel="Drafting email">
            {draft ? 'Redraft with AI' : 'Draft with AI'}
          </Button>
          {!draft && <Button variant="quiet" onClick={() => setDraft({ recipients: meeting.participants.map((p) => p.email).filter(Boolean).join(', '), subject: `Follow-up: ${meeting.title}`, body: '' })}>Write it myself</Button>}
        </div>
      </div>
      <ErrorNote message={email.error} />
      {!draft ? (
        <Empty title="No draft yet">Drafts use your summary, decisions and open actions.</Empty>
      ) : (
        <fieldset className="bare card form" disabled={Boolean(email.busy)}>
          <Field label="To"><input maxLength={2000} {...field('recipients')} /></Field>
          <Field label="Subject"><input maxLength={300} {...field('subject')} /></Field>
          <Field label="Message"><textarea rows={14} maxLength={50000} {...field('body')} /></Field>
          <div className="row">
            <Button variant="primary" onClick={save} busy={email.busy === 'save'} busyLabel="Saving" disabled={!dirty}>Save draft</Button>
            <a className="button secondary" href={gmailComposeUrl(draft)} target="_blank" rel="noopener noreferrer">Open in Gmail</a>
            {google && (
              <Button
                disabled={dirty}
                busy={email.busy === 'draft'}
                busyLabel="Saving to Gmail"
                onClick={() => email.run('draft', async () => { await api(`meetings/${meeting.id}/google/draft`, { method: 'POST', body: {} }); setDrafted(true); })}
              >
                {drafted ? 'In Gmail drafts' : 'Put in Gmail drafts'}
              </Button>
            )}
            <a className="button secondary" href={mailtoUrl(draft)}>Open in mail app</a>
            <Button onClick={() => email.run('copy', async () => { await navigator.clipboard.writeText(`${draft.subject}\n\n${draft.body}`); setCopied(true); })}>
              {copied ? 'Copied' : 'Copy text'}
            </Button>
          </div>
          <p className="muted small">Nothing is sent from this app. Review the draft before sending it yourself. Very long drafts may be cut off by mail links; use Copy text then.</p>
        </fieldset>
      )}
    </section>
  );
}
