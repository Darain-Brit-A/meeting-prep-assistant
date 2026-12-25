/** A stand-in for Google's OAuth, Calendar and Gmail endpoints, for tests only. */
import { createServer } from 'node:http';

export function startFakeGoogle(port = 0) {
  /** @type {{ requests: { method: string, path: string, body: string, auth?: string }[], events: object[], expired: boolean, deleted: boolean, revokeFails?: boolean }} */
  const state = { requests: [], events: [], expired: false, deleted: false };
  const server = createServer((request, response) => {
    let raw = '';
    request.on('data', (chunk) => (raw += chunk));
    request.on('end', () => {
      const url = new URL(request.url, 'http://fake');
      state.requests.push({ method: request.method, path: url.pathname, body: raw, auth: request.headers.authorization });
      const send = (status, body) => {
        response.writeHead(status, { 'content-type': 'application/json' });
        response.end(JSON.stringify(body));
      };
      if (url.pathname === '/token') {
        if (state.expired) return send(400, { error: 'invalid_grant' });
        const grant = new URLSearchParams(raw).get('grant_type');
        return send(200, { access_token: 'access-1', expires_in: 3600, ...(grant === 'authorization_code' ? { refresh_token: 'refresh-1' } : {}) });
      }
      if (url.pathname === '/revoke') return send(state.revokeFails ? 503 : 200, {});
      if (url.pathname === '/gmail/v1/users/me/drafts') return send(200, { id: 'draft-1' });
      if (url.pathname.startsWith('/calendar/v3/calendars/primary/events')) {
        if (request.method === 'GET') {
          // Pages like Google does, so a caller that reads only the first page is caught.
          const size = Number(url.searchParams.get('maxResults')) || 250;
          const from = Number(url.searchParams.get('pageToken')) || 0;
          const more = from + size < state.events.length;
          return send(200, { items: state.events.slice(from, from + size), ...(more ? { nextPageToken: String(from + size) } : {}) });
        }
        if (state.deleted && request.method === 'PATCH') return send(410, {});
        return send(200, { id: 'event-9', htmlLink: 'https://calendar.google.com/event?eid=x' });
      }
      send(404, {});
    });
  });
  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () =>
      resolve({ state, url: `http://127.0.0.1:${server.address().port}`, close: () => server.close() }),
    );
  });
}
