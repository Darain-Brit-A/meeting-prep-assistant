import type { Status } from '@/lib/types';

/**
 * One entry per external service. Account sync (OAuth) is not implemented, so `connected`
 * is always false; `available` lists what works today without any account access.
 * To add real sync, implement the flow and derive `connected` from a stored, valid token.
 */
export const integrations = (): Status['integrations'] => [
  {
    id: 'google-calendar',
    name: 'Google Calendar',
    connected: false,
    detail: 'No account is linked. Events are not read or written automatically.',
    available: ['Open a pre-filled event in Google Calendar', 'Download an .ics file for any calendar'],
  },
  {
    id: 'gmail',
    name: 'Gmail',
    connected: false,
    detail: 'No account is linked. This app never sends email.',
    available: ['Open a follow-up draft in the Gmail compose window', 'Open it in your default mail app'],
  },
  {
    id: 'video',
    name: 'Zoom, Google Meet, Teams, Webex',
    connected: false,
    detail: 'No account is linked. Meetings are not created on these platforms.',
    available: ['Store a join link and recognise its platform', 'Join from the meeting page'],
  },
];
