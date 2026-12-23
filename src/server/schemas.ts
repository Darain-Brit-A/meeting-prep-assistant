import { z } from 'zod';
import { isTimeZone } from '@/lib/time';

const text = (max: number) => z.string().trim().max(max);
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date in YYYY-MM-DD format').refine((value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(value);
}, 'That date does not exist');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a 24-hour time such as 14:30');
const webUrl = text(500).refine(
  (value) => value === '' || (/^https?:\/\//i.test(value) && URL.canParse(value)),
  'Enter a full link starting with http:// or https://',
);

const meetingFields = {
  title: text(200).min(1, 'Give the meeting a title'),
  date: isoDate,
  time,
  timezone: z.string().max(60).refine((zone) => zone === '' || isTimeZone(zone), 'Unknown time zone'),
  durationMinutes: z.number().int().min(5).max(1440),
  objective: text(2000),
  context: text(10000),
  location: text(300),
  videoUrl: webUrl,
  status: z.enum(['scheduled', 'completed', 'cancelled']),
  participantIds: z.array(z.number().int().positive()).max(100),
};

export const meetingCreate = z.object({
  ...meetingFields,
  durationMinutes: meetingFields.durationMinutes.default(30),
  timezone: meetingFields.timezone.default(''),
  objective: meetingFields.objective.default(''),
  context: meetingFields.context.default(''),
  location: meetingFields.location.default(''),
  videoUrl: meetingFields.videoUrl.default(''),
  status: meetingFields.status.default('scheduled'),
  participantIds: meetingFields.participantIds.default([]),
});
export const meetingUpdate = z.object(meetingFields).partial();

const participantFields = {
  name: text(120).min(1, 'Enter a name'),
  email: z.union([z.literal(''), z.email('Enter a valid email address').max(200)]),
  jobTitle: text(160),
  organization: text(160),
  background: text(20000),
  notes: text(10000),
};
export const participantCreate = z.object({
  ...participantFields,
  email: participantFields.email.default(''),
  jobTitle: participantFields.jobTitle.default(''),
  organization: participantFields.organization.default(''),
  background: participantFields.background.default(''),
  notes: participantFields.notes.default(''),
});
export const participantUpdate = z.object(participantFields).partial();

export const agendaPut = z.object({
  items: z
    .array(
      z.object({
        title: text(200).min(1, 'Every agenda item needs a title'),
        description: text(2000).default(''),
        durationMinutes: z.number().int().min(1).max(1440),
        owner: text(120).default(''),
      }),
    )
    .max(50),
});

export const notesPut = z.object({
  notes: z.string().max(100_000),
  transcript: z.string().max(400_000, 'Transcripts are limited to 400,000 characters. Split it into parts.'),
});

const actionFields = {
  description: text(1000).min(1, 'Describe the action'),
  assigneeId: z.number().int().positive().nullable(),
  dueDate: z.union([z.literal(''), isoDate]),
  status: z.enum(['open', 'done']),
};
export const actionCreate = z.object({
  ...actionFields,
  assigneeId: actionFields.assigneeId.default(null),
  dueDate: actionFields.dueDate.default(''),
  status: actionFields.status.default('open'),
});
export const actionUpdate = z.object(actionFields).partial();

export const emailPut = z.object({
  recipients: text(2000),
  subject: text(300),
  body: z.string().max(50_000),
});

// Never tighter than what generation can store (a quote may be a whole background field).
const briefItem = z.object({
  text: text(5000).min(1),
  basis: z.enum(['provided', 'suggested', 'yours']),
  evidence: z.string().max(100_000),
});
const briefList = z.array(briefItem).max(100);

export const briefPut = z.object({
  content: z.object({
    purpose: briefItem,
    background: briefList,
    previousDiscussions: briefList,
    talkingPoints: briefList,
    questions: briefList,
    challenges: briefList,
    desiredOutcomes: briefList,
    nextSteps: briefList,
  }),
});

export const icsImport = z.object({ content: z.string().max(2_000_000, 'Calendar files are limited to 2 MB.') });

export const askPost = z.object({ question: z.string().trim().min(1, 'Type a question.').max(1000) });

export const loginPost = z.object({ password: z.string().max(500) });
