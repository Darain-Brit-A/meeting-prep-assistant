import type { DatabaseSync } from 'node:sqlite';
import type { Status } from '@/lib/types';
import { googleConfigured, googleConnected } from './google';

/** One entry per external service. `connected` is true only when a stored sign-in exists. */
export function integrations(db: DatabaseSync): Status['integrations'] {
  const connected = googleConnected(db);
  const google = { connected, configurable: googleConfigured() };
  return [
    {
      id: 'google-calendar',
      name: 'Google Calendar',
      ...google,
      detail: connected
        ? 'Import the next 30 days, or add a meeting to your calendar. Guests are never added.'
        : 'No account is linked. Events are not read or written.',
      available: ['Open a pre-filled event in Google Calendar', 'Import or download .ics files'],
    },
    {
      id: 'gmail',
      name: 'Gmail',
      ...google,
      detail: connected
        ? 'Saved follow-ups can be put in your Gmail drafts. This app never sends email.'
        : 'No account is linked. This app never sends email.',
      available: ['Open a follow-up draft in the Gmail compose window', 'Open it in your default mail app'],
    },
    {
      id: 'video',
      name: 'Zoom, Google Meet, Teams, Webex',
      connected: false,
      configurable: false,
      detail: 'No account is linked. Meetings are not created on these platforms.',
      available: ['Store a join link and recognise its platform', 'Join from the meeting page'],
    },
  ];
}
