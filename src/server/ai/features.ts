import type { DatabaseSync } from 'node:sqlite';
import type { ActionItem, AgendaItem, BriefContent, BriefItem, Meeting, Participant } from '@/lib/types';
import { AppError } from '../errors';
import * as repo from '../repo';
import { isoDate } from '../schemas';
import { generate } from './client';
import { PROMPTS, records } from './prompts';
import { agendaSchema, answerSchema, briefSchema, emailSchema, insightsSchema, summarySchema } from './schemas';

const normalise = (value: string) => value.toLowerCase().replace(/[\s"'“”‘’]+/g, ' ').trim();

/**
 * True only when the quote is a whole value the user entered (such as a job title), or a
 * passage of at least 12 characters inside one. Shorter fragments match almost anything.
 */
export function isQuoted(evidence: string, facts: string[]): boolean {
  const quote = normalise(evidence);
  if (quote.length < 2) return false;
  return facts.map(normalise).some((fact) => fact === quote || (quote.length >= 12 && fact.includes(quote)));
}

const personFacts = (p: Participant) => [p.name, p.jobTitle, p.organization, p.background, p.notes];

const lines = (entries: [string, string | number][]) =>
  entries.filter(([, v]) => v !== '').map(([k, v]) => `${k}: ${v}`).join('\n');

const describeMeeting = (m: Meeting) =>
  lines([
    ['Title', m.title], ['Date', m.date], ['Time', m.time], ['Length in minutes', m.durationMinutes],
    ['Objective', m.objective], ['Background', m.context], ['Location', m.location],
  ]);

const describePerson = (p: Participant) =>
  lines([
    ['Name', p.name], ['Job title', p.jobTitle], ['Organisation', p.organization],
    ['Background', p.background], ['Notes', p.notes],
  ]);

const describeAction = (a: ActionItem) =>
  `- ${a.description} (owner: ${a.assigneeName || 'unassigned'}${a.dueDate ? `, due ${a.dueDate}` : ''}, ${a.status})`;

const HISTORY_FIELD_CHARS = 40_000;

/**
 * Bounds what each earlier meeting adds to a request. The end is favoured, because that is
 * where decisions and actions are usually agreed, and any gap is stated, not hidden.
 */
function clip(value: string) {
  if (value.length <= HISTORY_FIELD_CHARS) return value;
  const head = HISTORY_FIELD_CHARS / 4;
  return `${value.slice(0, head)}\n[... ${value.length - HISTORY_FIELD_CHARS} characters left out ...]\n${value.slice(head - HISTORY_FIELD_CHARS)}`;
}

/** `text` goes to the model; `facts` holds only what the user typed, never earlier AI output. */
function describeHistory(db: DatabaseSync, meeting: Meeting) {
  const facts: string[] = [];
  const text = repo
    .relatedHistory(db, meeting)
    .map((past) => {
      const { summary, notes, transcript } = repo.getNotes(db, past.id);
      const decisions = repo.getDecisions(db, past.id).map((d) => `- ${d.text}`).join('\n');
      const open = repo.listActions(db, { meetingId: past.id, status: 'open' });
      if (!summary && !notes && !transcript && !decisions && !open.length) return '';
      facts.push(notes, transcript, ...open.filter((a) => a.source === 'manual').map((a) => a.description));
      return [
        `Previous meeting "${past.title}" on ${past.date}`,
        clip(notes),
        clip(transcript),
        summary && `AI summary: ${summary}`,
        decisions && `Decisions:\n${decisions}`,
        open.length && `Still open:\n${open.map(describeAction).join('\n')}`,
      ].filter(Boolean).join('\n');
    })
    .filter(Boolean)
    .join('\n\n');
  return { text, facts };
}

function meetingRecords(db: DatabaseSync, meeting: Meeting) {
  const people = repo.meetingParticipants(db, meeting.id);
  const history = describeHistory(db, meeting);
  const body = [
    'MEETING', describeMeeting(meeting),
    'PARTICIPANTS', people.map(describePerson).join('\n\n') || 'None listed.',
    'PREVIOUS MEETINGS', history.text || 'None recorded.',
  ].join('\n\n');
  const facts = [
    meeting.title, meeting.objective, meeting.context, meeting.location,
    ...people.flatMap(personFacts), ...history.facts,
  ];
  return { body, people, facts, pastFacts: history.facts };
}

export async function generateBrief(db: DatabaseSync, meetingId: number) {
  const meeting = repo.getMeeting(db, meetingId);
  if (!meeting.objective && !meeting.context) {
    throw new AppError(422, 'NEEDS_CONTEXT', 'Add an objective or background to this meeting before generating a brief.');
  }
  const { body, facts, pastFacts } = meetingRecords(db, meeting);
  const { data, model } = await generate(briefSchema, PROMPTS.brief, records(body));

  // A claim keeps its "from your records" label only if its quote is really there.
  // One line per point, so the line-based editor round-trips every item unchanged.
  const check = (i: BriefItem): BriefItem => {
    const text = i.text.replace(/\s+/g, ' ').trim().slice(0, 5000);
    return i.basis === 'provided' && isQuoted(i.evidence, facts)
      ? { text, basis: 'provided', evidence: i.evidence }
      : { text, basis: 'suggested', evidence: '' };
  };
  const list = (items: BriefItem[]) => items.map(check).filter((i) => i.text).slice(0, 100);
  const purpose = check(data.purpose);
  const content: BriefContent = {
    purpose: purpose.text ? purpose : { text: meeting.title, basis: 'suggested', evidence: '' },
    background: list(data.background),
    // A quote from today's objective or a job title is no evidence of an earlier conversation.
    previousDiscussions: list(data.previousDiscussions.filter((i) => isQuoted(i.evidence, pastFacts)))
      .filter((i) => i.basis === 'provided'),
    talkingPoints: list(data.talkingPoints),
    questions: list(data.questions),
    challenges: list(data.challenges),
    desiredOutcomes: list(data.desiredOutcomes),
    nextSteps: list(data.nextSteps),
  };
  repo.saveBrief(db, meetingId, content, model);
  return repo.getBrief(db, meetingId)!;
}

export async function generateInsights(db: DatabaseSync, participantId: number) {
  const person = repo.getParticipant(db, participantId);
  if (!person.background && !person.notes && !person.jobTitle) {
    throw new AppError(422, 'NEEDS_CONTEXT', 'Add a job title, background or notes first. Nothing is researched or guessed.');
  }
  const body = describePerson(person);
  const { data } = await generate(insightsSchema, PROMPTS.insights, records(body));
  repo.saveInsights(db, participantId, {
    // Unsupported statements about a real person are dropped, not relabelled.
    summary: data.summary.filter((s) => isQuoted(s.evidence, personFacts(person))),
    topics: data.topics.slice(0, 5),
    generatedAt: new Date().toISOString(),
  });
  return repo.getParticipant(db, participantId);
}

/** Answers from the records. Nothing is stored. */
export async function answerQuestion(db: DatabaseSync, meetingId: number, question: string) {
  const meeting = repo.getMeeting(db, meetingId);
  const { body, facts } = meetingRecords(db, meeting);
  const { notes, transcript } = repo.getNotes(db, meetingId);
  const sources = [...facts, notes, transcript];
  const own = `THIS MEETING'S NOTES\n${notes.slice(0, 100_000) || 'None.'}\n\nTRANSCRIPT\n${transcript || 'None.'}`;
  const { data } = await generate(answerSchema, PROMPTS.ask, `${records(`${body}\n\n${own}`)}\n\nQuestion: ${question}`);
  return { answer: data.answer, quotes: [...new Set(data.quotes.filter((q) => isQuoted(q, sources)))].slice(0, 6) };
}

/** Scales minutes so the items fill the meeting exactly, at least one minute each. */
export function fitDurations(items: AgendaItem[], total: number): AgendaItem[] {
  const kept = items.slice(0, Math.min(items.length, total));
  const weights = kept.map((i) => (Number.isFinite(i.durationMinutes) && i.durationMinutes > 0 ? i.durationMinutes : 1));
  const sum = weights.reduce((a, b) => a + b, 0);
  const spare = total - kept.length;
  const exact = weights.map((w) => (w / sum) * spare);
  const minutes = exact.map((e) => 1 + Math.floor(e));
  const leftover = total - minutes.reduce((a, b) => a + b, 0);
  exact
    .map((e, index) => ({ index, fraction: e - Math.floor(e) }))
    .sort((a, b) => b.fraction - a.fraction)
    .slice(0, leftover)
    .forEach(({ index }) => minutes[index]++);
  return kept.map((item, index) => ({ ...item, durationMinutes: minutes[index] }));
}

export async function generateAgenda(db: DatabaseSync, meetingId: number) {
  const meeting = repo.getMeeting(db, meetingId);
  const { body, people } = meetingRecords(db, meeting);
  const brief = repo.getBrief(db, meetingId);
  const points = brief ? `\n\nTALKING POINTS\n${brief.content.talkingPoints.map((p) => `- ${p.text}`).join('\n')}` : '';
  const { data } = await generate(agendaSchema, PROMPTS.agenda, records(body + points));
  const names = new Set(people.map((p) => p.name));
  const items = data.items
    .filter((i) => i.title.trim())
    .map((i) => ({
      title: i.title.trim().slice(0, 200),
      description: i.description.slice(0, 2000),
      durationMinutes: i.durationMinutes,
      owner: names.has(i.owner) ? i.owner : '',
    }));
  if (!items.length) throw new AppError(502, 'AI_BAD_RESPONSE', 'The model returned an empty agenda. Try again.');
  repo.saveAgenda(db, meetingId, fitDurations(items, meeting.durationMinutes));
  return repo.getAgenda(db, meetingId);
}

/** Full name, or a first name only one participant has. */
export function matchParticipant(name: string, people: Participant[]): Participant | null {
  const wanted = name.trim().toLowerCase();
  if (!wanted) return null;
  const exact = people.filter((p) => p.name.toLowerCase() === wanted);
  if (exact.length === 1) return exact[0];
  const first = people.filter((p) => p.name.toLowerCase().split(/\s+/)[0] === wanted);
  return first.length === 1 ? first[0] : null;
}

export async function generateSummary(db: DatabaseSync, meetingId: number) {
  const meeting = repo.getMeeting(db, meetingId);
  const { notes, transcript } = repo.getNotes(db, meetingId);
  if (!notes.trim() && !transcript.trim()) {
    throw new AppError(422, 'NEEDS_CONTEXT', 'Save some notes or a transcript before summarising.');
  }
  const people = repo.meetingParticipants(db, meetingId);
  const source = [notes, transcript];
  const body = [
    'MEETING', describeMeeting(meeting),
    'PARTICIPANTS', people.map((p) => p.name).join(', ') || 'None listed.',
    'NOTES', notes || 'None.',
    'TRANSCRIPT', transcript || 'None.',
  ].join('\n\n');
  const { data } = await generate(summarySchema, PROMPTS.summary, records(body));

  // An empty evidence string is shown in the UI as "check this".
  const verified = (evidence: string) => (isQuoted(evidence, source) ? evidence : '');
  repo.saveSummary(
    db,
    meetingId,
    data.summary,
    data.decisions.map((d) => ({ text: d.text, evidence: verified(d.evidence) })),
    data.actionItems.map((a) => {
      const person = matchParticipant(a.assigneeName, people);
      return {
        description: a.description.slice(0, 1000),
        assigneeId: person?.id ?? null,
        assigneeName: person?.name ?? a.assigneeName.slice(0, 120),
        dueDate: isoDate.safeParse(a.dueDate).success ? a.dueDate : '',
        evidence: verified(a.evidence),
      };
    }),
  );
  return repo.getMeetingDetail(db, meetingId);
}

export async function generateEmail(db: DatabaseSync, meetingId: number) {
  const meeting = repo.getMeetingDetail(db, meetingId);
  const { summary, notes } = meeting.notes;
  if (!summary && !notes && !meeting.actions.length && !meeting.decisions.length) {
    throw new AppError(422, 'NEEDS_CONTEXT', 'Add notes, a summary or action items before drafting a follow-up.');
  }
  const body = [
    'MEETING', describeMeeting(meeting),
    'PARTICIPANTS', meeting.participants.map((p) => p.name).join(', ') || 'None listed.',
    summary ? `SUMMARY\n${summary}` : `NOTES\n${notes}`,
    'DECISIONS', meeting.decisions.map((d) => `- ${d.text}`).join('\n') || 'None recorded.',
    'OPEN ACTIONS', meeting.actions.filter((a) => a.status === 'open').map(describeAction).join('\n') || 'None.',
  ].join('\n\n');
  const { data } = await generate(emailSchema, PROMPTS.email, records(body));
  repo.saveEmail(db, meetingId, {
    recipients: meeting.participants.map((p) => p.email).filter(Boolean).join(', '),
    subject: data.subject.slice(0, 300),
    body: data.body,
  });
  return repo.getEmail(db, meetingId)!;
}
