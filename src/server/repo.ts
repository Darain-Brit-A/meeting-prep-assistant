import type { DatabaseSync, SQLInputValue } from 'node:sqlite';
import type { z } from 'zod';
import type {
  ActionItem, AgendaItem, Brief, BriefContent, BriefItem, Decision, EmailDraft, Insights, Meeting,
  MeetingDetail, MeetingSummary, Notes, Participant,
} from '@/lib/types';
import { transaction } from './db';
import { AppError, notFound } from './errors';
import type * as S from './schemas';

type Row = Record<string, unknown>;

const camel = (key: string) => key.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
const toObject = <T>(row: Row): T =>
  Object.fromEntries(Object.entries(row).map(([k, v]) => [camel(k), v])) as T;

const all = <T>(db: DatabaseSync, sql: string, ...args: SQLInputValue[]) =>
  (db.prepare(sql).all(...args) as Row[]).map((row) => toObject<T>(row));
const one = <T>(db: DatabaseSync, sql: string, ...args: SQLInputValue[]): T | undefined => {
  const row = db.prepare(sql).get(...args) as Row | undefined;
  return row && toObject<T>(row);
};

/** Column names come from zod-validated keys, never from raw input. */
function update(db: DatabaseSync, table: string, id: number, fields: Record<string, unknown>) {
  const keys = Object.keys(fields).filter((k) => fields[k] !== undefined);
  if (!keys.length) return;
  db.prepare(`UPDATE ${table} SET ${keys.map((k) => `${snake(k)} = ?`).join(', ')} WHERE id = ?`).run(
    ...keys.map((k) => fields[k] as SQLInputValue),
    id,
  );
}

function insert(db: DatabaseSync, table: string, fields: Record<string, unknown>): number {
  const keys = Object.keys(fields);
  const result = db
    .prepare(`INSERT INTO ${table} (${keys.map(snake).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`)
    .run(...keys.map((k) => fields[k] as SQLInputValue));
  return Number(result.lastInsertRowid);
}

// ---------- participants ----------

const toParticipant = (p: Participant & { createdAt?: string; insights: unknown }): Participant => {
  delete p.createdAt;
  return { ...p, insights: p.insights ? (JSON.parse(p.insights as unknown as string) as Insights) : null };
};

export const listParticipants = (db: DatabaseSync) =>
  all<Participant>(db, 'SELECT * FROM participants ORDER BY name COLLATE NOCASE').map(toParticipant);

export function getParticipant(db: DatabaseSync, id: number): Participant {
  const row = one<Participant>(db, 'SELECT * FROM participants WHERE id = ?', id);
  if (!row) throw notFound('Participant');
  return toParticipant(row);
}

export function createParticipant(db: DatabaseSync, input: z.infer<typeof S.participantCreate>) {
  return getParticipant(db, insert(db, 'participants', input));
}

export function updateParticipant(db: DatabaseSync, id: number, input: z.infer<typeof S.participantUpdate>) {
  const current = getParticipant(db, id);
  // Insights describe the old profile, so drop them when the source facts change.
  const stale = (['name', 'jobTitle', 'organization', 'background', 'notes'] as const).some(
    (k) => input[k] !== undefined && input[k] !== current[k],
  );
  update(db, 'participants', id, { ...input, ...(stale ? { insights: null } : {}) });
  return getParticipant(db, id);
}

export function deleteParticipant(db: DatabaseSync, id: number) {
  getParticipant(db, id);
  db.prepare('DELETE FROM participants WHERE id = ?').run(id);
}

export const saveInsights = (db: DatabaseSync, id: number, insights: Insights) =>
  update(db, 'participants', id, { insights: JSON.stringify(insights) });

// ---------- meetings ----------

const MEETING_COLUMNS =
  'id, title, date, time, timezone, duration_minutes, objective, context, location, video_url, status';

export function getMeeting(db: DatabaseSync, id: number): Meeting {
  const row = one<Meeting>(db, `SELECT ${MEETING_COLUMNS} FROM meetings WHERE id = ?`, id);
  if (!row) throw notFound('Meeting');
  return row;
}

export const meetingParticipants = (db: DatabaseSync, meetingId: number) =>
  all<Participant>(
    db,
    `SELECT p.* FROM participants p JOIN meeting_participants mp ON mp.participant_id = p.id
     WHERE mp.meeting_id = ? ORDER BY p.name COLLATE NOCASE`,
    meetingId,
  ).map(toParticipant);

function setParticipants(db: DatabaseSync, meetingId: number, ids: number[]) {
  db.prepare('DELETE FROM meeting_participants WHERE meeting_id = ?').run(meetingId);
  for (const participantId of new Set(ids)) {
    if (!one(db, 'SELECT id FROM participants WHERE id = ?', participantId)) {
      throw new AppError(422, 'VALIDATION_ERROR', 'One of the selected participants no longer exists.');
    }
    insert(db, 'meeting_participants', { meetingId, participantId });
  }
}

/** Callers run this inside a transaction. */
export function insertMeeting(db: DatabaseSync, input: z.infer<typeof S.meetingCreate>): number {
  const { participantIds, ...fields } = input;
  const id = insert(db, 'meetings', fields);
  setParticipants(db, id, participantIds);
  return id;
}

export const createMeeting = (db: DatabaseSync, input: z.infer<typeof S.meetingCreate>) =>
  transaction(db, () => getMeetingDetail(db, insertMeeting(db, input)));

export function updateMeeting(db: DatabaseSync, id: number, input: z.infer<typeof S.meetingUpdate>) {
  getMeeting(db, id);
  const { participantIds, ...fields } = input;
  return transaction(db, () => {
    update(db, 'meetings', id, fields);
    db.prepare("UPDATE meetings SET updated_at = datetime('now') WHERE id = ?").run(id);
    if (participantIds) setParticipants(db, id, participantIds);
    return getMeetingDetail(db, id);
  });
}

export function deleteMeeting(db: DatabaseSync, id: number) {
  getMeeting(db, id);
  db.prepare('DELETE FROM meetings WHERE id = ?').run(id);
}

export function listMeetings(db: DatabaseSync, query = ''): MeetingSummary[] {
  const like = `%${query.replace(/[\\%_]/g, '\\$&')}%`;
  const rows = all<Meeting & Row>(
    db,
    `SELECT ${MEETING_COLUMNS},
       (SELECT json_group_array(p.name) FROM meeting_participants mp
          JOIN participants p ON p.id = mp.participant_id WHERE mp.meeting_id = m.id) AS names,
       (SELECT content FROM briefs b WHERE b.meeting_id = m.id) AS brief,
       EXISTS (SELECT 1 FROM agenda_items a WHERE a.meeting_id = m.id) AS has_agenda,
       (SELECT COUNT(*) FROM action_items x WHERE x.meeting_id = m.id AND x.status = 'open') AS open_actions,
       COALESCE((SELECT summary FROM notes n WHERE n.meeting_id = m.id), '') AS summary
     FROM meetings m
     WHERE (title LIKE ? ESCAPE '\\' OR objective LIKE ? ESCAPE '\\'
       OR EXISTS (SELECT 1 FROM meeting_participants mp JOIN participants p ON p.id = mp.participant_id
                  WHERE mp.meeting_id = m.id AND p.name LIKE ? ESCAPE '\\')
       OR context LIKE ? ESCAPE '\\'
       OR EXISTS (SELECT 1 FROM notes n WHERE n.meeting_id = m.id
                  AND (n.notes LIKE ? ESCAPE '\\' OR n.transcript LIKE ? ESCAPE '\\' OR n.summary LIKE ? ESCAPE '\\'))
       OR EXISTS (SELECT 1 FROM decisions d WHERE d.meeting_id = m.id AND d.text LIKE ? ESCAPE '\\')
       OR EXISTS (SELECT 1 FROM action_items x WHERE x.meeting_id = m.id AND x.description LIKE ? ESCAPE '\\'))
     ORDER BY date, time`,
    ...Array<string>(9).fill(like),
  );
  return rows.map(({ names, brief, hasAgenda, ...meeting }) => {
    const participantNames = JSON.parse(names as string) as string[];
    return {
      ...(meeting as unknown as Meeting & { openActions: number; summary: string }),
      participantNames,
      briefPurpose: brief ? (JSON.parse(brief as string) as BriefContent).purpose.text : '',
      readiness: {
        objective: Boolean(meeting.objective),
        participants: participantNames.length > 0,
        brief: Boolean(brief),
        agenda: Boolean(hasAgenda),
      },
    };
  });
}

export function getMeetingDetail(db: DatabaseSync, id: number): MeetingDetail {
  const meeting = getMeeting(db, id);
  return {
    ...meeting,
    participants: meetingParticipants(db, id),
    brief: getBrief(db, id),
    agenda: getAgenda(db, id),
    notes: getNotes(db, id),
    decisions: getDecisions(db, id),
    actions: listActions(db, { meetingId: id }),
    email: getEmail(db, id),
  };
}

// ---------- brief, agenda, notes ----------

export function getBrief(db: DatabaseSync, meetingId: number): Brief | null {
  const row = one<{ content: string; model: string; generatedAt: string }>(
    db, 'SELECT content, model, generated_at FROM briefs WHERE meeting_id = ?', meetingId,
  );
  return row ? { ...row, content: JSON.parse(row.content) as BriefContent } : null;
}

export function saveBrief(db: DatabaseSync, meetingId: number, content: BriefContent, model: string) {
  db.prepare(
    `INSERT INTO briefs (meeting_id, content, model, generated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (meeting_id) DO UPDATE SET content = excluded.content, model = excluded.model,
       generated_at = excluded.generated_at`,
  ).run(meetingId, JSON.stringify(content), model, new Date().toISOString());
}

/**
 * A source label survives only on a line that is exactly what the server stored. Anything
 * new or changed is the user's own wording, whatever the client claims about it.
 */
export function editBrief(db: DatabaseSync, meetingId: number, content: BriefContent): Brief {
  const current = getBrief(db, meetingId);
  if (!current) throw notFound('Brief');
  const keep = (item: BriefItem, stored: BriefItem[]): BriefItem =>
    stored.find((s) => s.text === item.text && s.basis === item.basis && s.evidence === item.evidence) ?? {
      text: item.text, basis: 'yours', evidence: '',
    };
  const next = Object.fromEntries(
    Object.entries(content).map(([key, value]) => {
      const stored = current.content[key as keyof BriefContent];
      return [key, Array.isArray(value)
        ? value.map((item) => keep(item, stored as BriefItem[]))
        : keep(value, [stored as BriefItem])];
    }),
  ) as unknown as BriefContent;
  db.prepare('UPDATE briefs SET content = ? WHERE meeting_id = ?').run(JSON.stringify(next), meetingId);
  return { ...current, content: next };
}

export const getAgenda = (db: DatabaseSync, meetingId: number) =>
  all<AgendaItem>(
    db,
    'SELECT title, description, duration_minutes, owner FROM agenda_items WHERE meeting_id = ? ORDER BY position',
    meetingId,
  );

export function saveAgenda(db: DatabaseSync, meetingId: number, items: AgendaItem[]) {
  transaction(db, () => {
    db.prepare('DELETE FROM agenda_items WHERE meeting_id = ?').run(meetingId);
    items.forEach((item, position) => insert(db, 'agenda_items', { meetingId, position, ...item }));
  });
}

export const getNotes = (db: DatabaseSync, meetingId: number): Notes =>
  one<Notes>(db, 'SELECT notes, transcript, summary FROM notes WHERE meeting_id = ?', meetingId) ?? {
    notes: '', transcript: '', summary: '',
  };

export function saveNotes(db: DatabaseSync, meetingId: number, notes: string, transcript: string) {
  db.prepare(
    `INSERT INTO notes (meeting_id, notes, transcript) VALUES (?, ?, ?)
     ON CONFLICT (meeting_id) DO UPDATE SET notes = excluded.notes, transcript = excluded.transcript,
       updated_at = datetime('now')`,
  ).run(meetingId, notes, transcript);
}

export const getDecisions = (db: DatabaseSync, meetingId: number) =>
  all<Decision>(db, 'SELECT id, text, evidence FROM decisions WHERE meeting_id = ? ORDER BY id', meetingId);

export type NewAction = Pick<ActionItem, 'description' | 'assigneeId' | 'assigneeName' | 'dueDate' | 'evidence'>;

/**
 * Replaces the AI's previous output. Actions the user added or reworded are `manual`, and
 * ones they changed are `edited` or `done`, so regenerating never discards their work.
 */
export function saveSummary(
  db: DatabaseSync,
  meetingId: number,
  summary: string,
  decisions: Omit<Decision, 'id'>[],
  actions: NewAction[],
) {
  transaction(db, () => {
    db.prepare('UPDATE notes SET summary = ? WHERE meeting_id = ?').run(summary, meetingId);
    db.prepare('DELETE FROM decisions WHERE meeting_id = ?').run(meetingId);
    for (const decision of decisions) insert(db, 'decisions', { meetingId, ...decision });
    db.prepare("DELETE FROM action_items WHERE meeting_id = ? AND source = 'ai' AND status = 'open' AND edited = 0").run(meetingId);
    const kept = new Set(
      listActions(db, { meetingId }).map((a) => a.description.trim().toLowerCase()),
    );
    for (const action of actions) {
      if (kept.has(action.description.trim().toLowerCase())) continue;
      insert(db, 'action_items', { meetingId, source: 'ai', ...action });
    }
  });
}

// ---------- action items ----------

export function listActions(db: DatabaseSync, filter: { meetingId?: number; status?: string } = {}) {
  const where: string[] = [];
  const args: SQLInputValue[] = [];
  if (filter.meetingId !== undefined) {
    where.push('a.meeting_id = ?');
    args.push(filter.meetingId);
  }
  if (filter.status === 'open' || filter.status === 'done') {
    where.push('a.status = ?');
    args.push(filter.status);
  }
  return all<ActionItem>(
    db,
    `SELECT a.id, a.meeting_id, m.title AS meeting_title, a.description, a.assignee_id,
       COALESCE(p.name, a.assignee_name) AS assignee_name, a.due_date, a.status, a.source, a.evidence
     FROM action_items a
     JOIN meetings m ON m.id = a.meeting_id
     LEFT JOIN participants p ON p.id = a.assignee_id
     ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
     ORDER BY a.status = 'done', a.due_date = '', a.due_date, a.id`,
    ...args,
  );
}

function getAction(db: DatabaseSync, id: number): ActionItem {
  const action = listActions(db).find((a) => a.id === id);
  if (!action) throw notFound('Action item');
  return action;
}

function assigneeName(db: DatabaseSync, assigneeId: number | null) {
  if (assigneeId === null) return '';
  return getParticipant(db, assigneeId).name;
}

export function createAction(db: DatabaseSync, meetingId: number, input: z.infer<typeof S.actionCreate>) {
  getMeeting(db, meetingId);
  const id = insert(db, 'action_items', {
    meetingId, ...input, assigneeName: assigneeName(db, input.assigneeId),
  });
  return getAction(db, id);
}

export function updateAction(db: DatabaseSync, id: number, input: z.infer<typeof S.actionUpdate>) {
  const current = getAction(db, id);
  // Only new wording makes it the user's own: `manual` descriptions count as their records.
  const reworded = input.description !== undefined && input.description !== current.description;
  update(db, 'action_items', id, {
    ...input,
    edited: 1,
    source: reworded ? 'manual' : undefined,
    assigneeName: input.assigneeId === undefined ? undefined : assigneeName(db, input.assigneeId),
  });
  return getAction(db, id);
}

export function deleteAction(db: DatabaseSync, id: number) {
  getAction(db, id);
  db.prepare('DELETE FROM action_items WHERE id = ?').run(id);
}

// ---------- email drafts ----------

export const getEmail = (db: DatabaseSync, meetingId: number): EmailDraft | null =>
  one<EmailDraft>(db, 'SELECT recipients, subject, body FROM emails WHERE meeting_id = ?', meetingId) ?? null;

export function saveEmail(db: DatabaseSync, meetingId: number, email: EmailDraft) {
  db.prepare(
    `INSERT INTO emails (meeting_id, recipients, subject, body) VALUES (?, ?, ?, ?)
     ON CONFLICT (meeting_id) DO UPDATE SET recipients = excluded.recipients, subject = excluded.subject,
       body = excluded.body, updated_at = datetime('now')`,
  ).run(meetingId, email.recipients, email.subject, email.body);
}

/** Earlier meetings that share a participant, newest first. */
export function relatedHistory(db: DatabaseSync, meeting: Meeting, limit = 5): Meeting[] {
  return all<Meeting>(
    db,
    `SELECT DISTINCT ${MEETING_COLUMNS.split(', ').map((c) => `m.${c}`).join(', ')}
     FROM meetings m
     JOIN meeting_participants mp ON mp.meeting_id = m.id
     WHERE mp.participant_id IN (SELECT participant_id FROM meeting_participants WHERE meeting_id = ?)
       AND m.id <> ? AND m.status <> 'cancelled' AND (m.date || 'T' || m.time) < ?
     ORDER BY m.date DESC, m.time DESC LIMIT ?`,
    meeting.id, meeting.id, `${meeting.date}T${meeting.time}`, limit,
  );
}
