import type { DatabaseSync } from 'node:sqlite';
import { parseIcs, type IcsEvent } from '@/lib/ics';
import { transaction } from './db';
import { AppError } from './errors';
import * as repo from './repo';
import * as S from './schemas';

const MAX_EVENTS = 200;

/** Creates meetings from a calendar file. Events already imported (same UID) are skipped. */
export function importIcs(db: DatabaseSync, content: string) {
  const events = parseIcs(content);
  // Entries with no readable start never come out of the parser, so count them here.
  const dropped = (content.match(/^BEGIN:VEVENT\r?$/gm)?.length ?? 0) - events.length;
  if (!events.length && dropped > 0) {
    throw new AppError(422, 'UNREADABLE_EVENTS', 'None of the events in that file could be read. Their start dates are missing or invalid.');
  }
  if (!events.length) throw new AppError(422, 'NO_EVENTS', 'No events were found. Choose an .ics calendar file.');
  if (events.length > MAX_EVENTS) {
    throw new AppError(422, 'TOO_MANY_EVENTS', `That file has ${events.length} events. Import at most ${MAX_EVENTS} at a time.`);
  }
  // Left out, as they are when importing from Google.
  const result = importEvents(db, events.filter((e) => !e.cancelled));
  return { ...result, unreadable: result.unreadable + dropped };
}

export function importEvents(db: DatabaseSync, events: IcsEvent[]) {
  return transaction(db, () => {
    const people = new Map(repo.listParticipants(db).filter((p) => p.email).map((p) => [p.email.toLowerCase(), p.id]));
    let created = 0;
    let skipped = 0;
    let unreadable = 0;
    for (const event of events) {
      if (event.uid && db.prepare('SELECT 1 FROM meetings WHERE external_id = ?').get(event.uid)) {
        skipped++;
        continue;
      }
      const fields = S.meetingCreate.safeParse({
        title: event.title.slice(0, 200),
        date: event.date,
        time: event.time,
        timezone: event.timezone,
        durationMinutes: event.durationMinutes,
        context: event.description.slice(0, 10_000),
        location: event.location.slice(0, 300),
        videoUrl: event.videoUrl.length <= 500 ? event.videoUrl : '',
      });
      // One impossible date must not lose the rest of the file.
      if (!fields.success) {
        unreadable++;
        continue;
      }
      const participantIds = event.attendees.slice(0, 100).flatMap((attendee) => {
        const key = attendee.email.toLowerCase();
        let id = people.get(key);
        if (id === undefined) {
          const email = S.participantCreate.shape.email.safeParse(attendee.email);
          const person = S.participantCreate.safeParse({
            name: attendee.name.slice(0, 120), email: email.success ? email.data : '',
          });
          if (!person.success) return [];
          id = repo.createParticipant(db, person.data).id;
          people.set(key, id);
        }
        return id;
      });
      const id = repo.insertMeeting(db, { ...fields.data, participantIds: [...new Set(participantIds)] });
      db.prepare('UPDATE meetings SET external_id = ? WHERE id = ?').run(event.uid, id);
      created++;
    }
    return { created, skipped, unreadable, recurring: events.filter((e) => e.recurring).length };
  });
}
