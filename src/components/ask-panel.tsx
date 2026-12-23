'use client';

import { useState, type FormEvent } from 'react';
import { api, useAction } from '@/lib/api-client';
import type { Answer } from '@/lib/types';
import { Button, ErrorNote, Field } from './ui';

export function AskPanel({ meetingId }: { meetingId: number }) {
  const [question, setQuestion] = useState('');
  const [asked, setAsked] = useState<(Answer & { question: string })[]>([]);
  const action = useAction();

  const submit = (event: FormEvent) => {
    event.preventDefault();
    action.run('ask', async () => {
      const answer = await api<Answer>(`meetings/${meetingId}/ask`, { method: 'POST', body: { question } });
      setAsked((all) => [{ ...answer, question }, ...all]);
      setQuestion('');
    });
  };

  return (
    <section>
      <div className="section-head"><h2>Ask about this meeting</h2></div>
      <form className="form" onSubmit={submit}>
        <Field label="Question" hint="Answers use this meeting, its participants and earlier meetings with them. Nothing is saved.">
          <input required maxLength={1000} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="What did we agree last time?" />
        </Field>
        <Button type="submit" variant="primary" busy={action.busy === 'ask'} busyLabel="Reading the records" disabled={!question.trim()}>Ask</Button>
      </form>
      <ErrorNote message={action.error} />
      <div aria-live="polite">
        {asked.map((a, index) => (
          <article key={asked.length - index} className="card">
            <h3>{a.question}</h3>
            <p className="pre">{a.answer}</p>
            {a.quotes.length ? (
              <ul>{a.quotes.map((quote) => <li key={quote}><mark>{quote}</mark></li>)}</ul>
            ) : <p className="warn">No matching quote in your records: check this before relying on it.</p>}
          </article>
        ))}
      </div>
    </section>
  );
}
