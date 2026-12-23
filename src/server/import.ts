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
  if (!events.length) throw new AppError(422, 'NO_EVENTS', 'No events were found. Choose an .ics calendar file.');
  if (events.length > MAX_EVENTS) {
    throw new AppError(422, 'TOO_MANY_EVENTS', `That file has ${events.length} events. Import at most ${MAX_EVENTS} at a time.`);
  }
  return importEvents(db, events);
}

export function importEvents(db: DatabaseSync, events: IcsEvent[]) {
  return transaction(db, () => {
    const people = new Map(repo.listParticipants(db).filter((p) => p.email).map((p) => [p.email.toLowerCase(), p.id]));
    let created = 0;
    let skipped = 0;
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
        skipped++;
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
    return { created, skipped, recurring: events.filter((e) => e.recurring).length };
  });
}
