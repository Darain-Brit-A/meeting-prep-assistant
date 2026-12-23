export type Basis = 'provided' | 'suggested' | 'yours';

export interface BriefItem {
  text: string;
  basis: Basis;
  evidence: string;
}

export interface BriefContent {
  purpose: BriefItem;
  background: BriefItem[];
  previousDiscussions: BriefItem[];
  talkingPoints: BriefItem[];
  questions: BriefItem[];
  challenges: BriefItem[];
  desiredOutcomes: BriefItem[];
  nextSteps: BriefItem[];
}

export interface Brief {
  content: BriefContent;
  model: string;
  generatedAt: string;
}

export interface Insights {
  summary: { text: string; evidence: string }[];
  topics: { topic: string; reason: string }[];
  generatedAt: string;
}

export interface Participant {
  id: number;
  name: string;
  email: string;
  jobTitle: string;
  organization: string;
  background: string;
  notes: string;
  insights: Insights | null;
}

export type MeetingStatus = 'scheduled' | 'completed' | 'cancelled';

export interface Meeting {
  id: number;
  title: string;
  date: string;
  time: string;
  /** IANA name such as Europe/Paris; empty means the reader's local time. */
  timezone: string;
  durationMinutes: number;
  objective: string;
  context: string;
  location: string;
  videoUrl: string;
  status: MeetingStatus;
}

export interface Readiness {
  objective: boolean;
  participants: boolean;
  brief: boolean;
  agenda: boolean;
}

export interface MeetingSummary extends Meeting {
  participantNames: string[];
  readiness: Readiness;
  briefPurpose: string;
  openActions: number;
  summary: string;
}

export interface AgendaItem {
  title: string;
  description: string;
  durationMinutes: number;
  owner: string;
}

export interface Decision {
  id: number;
  text: string;
  evidence: string;
}

export interface ActionItem {
  id: number;
  meetingId: number;
  meetingTitle: string;
  description: string;
  assigneeId: number | null;
  assigneeName: string;
  dueDate: string;
  status: 'open' | 'done';
  source: 'manual' | 'ai';
  evidence: string;
}

export interface Notes {
  notes: string;
  transcript: string;
  summary: string;
}

export interface EmailDraft {
  recipients: string;
  subject: string;
  body: string;
}

export interface MeetingDetail extends Meeting {
  participants: Participant[];
  brief: Brief | null;
  agenda: AgendaItem[];
  notes: Notes;
  decisions: Decision[];
  actions: ActionItem[];
  email: EmailDraft | null;
}

export interface Status {
  passwordRequired: boolean;
  ai: { model: string; effort: string; credential: 'api-key' | 'auth-token' | 'not-detected' };
  integrations: { id: string; name: string; connected: boolean; configurable: boolean; detail: string; available: string[] }[];
}

export interface Answer {
  answer: string;
  /** Passages that really occur in the user's records; empty means unverified. */
  quotes: string[];
}
