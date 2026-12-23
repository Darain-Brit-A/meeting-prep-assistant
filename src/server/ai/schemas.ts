import { z } from 'zod';

const item = z.object({
  text: z.string(),
  basis: z.enum(['provided', 'suggested']),
  evidence: z.string().describe('For "provided": an exact quote copied from the records. Otherwise empty.'),
});

export const briefSchema = z.object({
  purpose: item,
  background: z.array(item),
  previousDiscussions: z.array(item),
  talkingPoints: z.array(item),
  questions: z.array(item),
  challenges: z.array(item),
  desiredOutcomes: z.array(item),
  nextSteps: z.array(item),
});

export const insightsSchema = z.object({
  summary: z.array(z.object({ text: z.string(), evidence: z.string() })),
  topics: z.array(z.object({ topic: z.string(), reason: z.string() })),
});

export const agendaSchema = z.object({
  items: z.array(
    z.object({
      title: z.string(),
      description: z.string(),
      durationMinutes: z.number(),
      owner: z.string().describe('A participant name from the records, or empty'),
    }),
  ),
});

export const summarySchema = z.object({
  summary: z.string(),
  decisions: z.array(z.object({ text: z.string(), evidence: z.string() })),
  actionItems: z.array(
    z.object({
      description: z.string(),
      assigneeName: z.string(),
      dueDate: z.string().describe('YYYY-MM-DD, or empty if no date was stated'),
      evidence: z.string(),
    }),
  ),
});

export const emailSchema = z.object({ subject: z.string(), body: z.string() });

export const answerSchema = z.object({ answer: z.string(), quotes: z.array(z.string()) });
