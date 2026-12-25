'use client';

import { useState } from 'react';
import { Button, ErrorNote, Loading, PageHead } from '@/components/ui';
import { api, useAction, useApi } from '@/lib/api-client';
import type { Status } from '@/lib/types';

const CREDENTIAL = {
  'api-key': 'API key found in the server environment.',
  'auth-token': 'Auth token found in the server environment.',
  'not-detected': 'No API key in the environment. AI works only if you have signed in with `ant auth login`.',
};

function GoogleControls({ configurable, connected, onChange }: { configurable: boolean; connected: boolean; onChange: () => void }) {
  const action = useAction();
  const [message, setMessage] = useState('');
  if (!configurable) {
    return <p className="muted">To connect, add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to .env.local and restart. The README lists the steps.</p>;
  }
  if (!connected) {
    return (
      <>
        {message && <p role="status">{message}</p>}
        {/* A full page load, not a router push: this API route redirects to Google. */}
        {/* eslint-disable-next-line @next/next/no-location-assign-relative-destination */}
        <p><Button variant="primary" onClick={() => { window.location.href = '/api/google/connect'; }}>Connect Google</Button></p>
      </>
    );
  }
  const importEvents = () => action.run('import', async () => {
    const result = await api<{ created: number; skipped: number; unreadable: number }>('google/calendar/import', { method: 'POST', body: {} });
    setMessage(`Imported ${result.created}, skipped ${result.skipped} already here` +
      (result.unreadable ? `, could not read ${result.unreadable}` : '') + '.');
  });
  const disconnect = () => action.run('disconnect', async () => {
    const { revoked } = await api<{ revoked: boolean }>('google/disconnect', { method: 'POST', body: {} });
    setMessage(revoked ? '' : 'Disconnected here, but Google did not confirm. Remove this app at myaccount.google.com/permissions to end its access.');
    onChange();
  });
  return (
    <>
      <div className="row">
        <Button variant="primary" onClick={importEvents} busy={action.busy === 'import'} busyLabel="Importing">Import next 30 days</Button>
        <Button onClick={disconnect} busy={action.busy === 'disconnect'}>Disconnect</Button>
      </div>
      <ErrorNote message={action.error} />
      {message && <p role="status">{message}</p>}
    </>
  );
}

export default function Settings() {
  const status = useApi<Status>('status');
  // Pages render in the browser only (see ClientOnly), so the query string is readable here.
  const [result] = useState(() => new URLSearchParams(window.location.search).get('google'));
  return (
    <>
      <PageHead title="Settings" sub="Model settings are read from the server environment. Keys never reach the browser." />
      <ErrorNote message={status.error} />
      {!status.data ? !status.error && <Loading /> : (
        <>
          <h2>AI model</h2>
          <dl className="facts card">
            <dt>Model</dt><dd>{status.data.ai.model}</dd>
            <dt>Effort</dt><dd>{status.data.ai.effort}</dd>
            <dt>Credential</dt><dd>{CREDENTIAL[status.data.ai.credential]}</dd>
          </dl>
          <p className="muted">Generating sends the meeting, participant and note text involved to the Anthropic API.</p>
          <h2>Your data</h2>
          <p>Everything is stored in one SQLite file on this computer.</p>
          <p><a className="button secondary" href="/api/export" download>Download all data</a></p>
          {status.data.passwordRequired && (
            <p><Button onClick={async () => { await api('logout', { method: 'POST', body: {} }); window.location.reload(); }}>Sign out</Button></p>
          )}
          <h2>Integrations</h2>
          {result === 'failed' && <ErrorNote message="Google sign-in did not finish. Try connecting again." />}
          <div className="cards">
            {status.data.integrations.map((i) => (
              <article key={i.id} className="card">
                <h3>{i.name}</h3>
                <p className="badge">{i.connected ? 'Connected' : 'Not connected'}</p>
                <p>{i.detail}</p>
                {i.id === 'google-calendar' && <GoogleControls configurable={i.configurable} connected={i.connected} onChange={status.reload} />}
                <h4>Works without connecting</h4>
                <ul>{i.available.map((a) => <li key={a}>{a}</li>)}</ul>
              </article>
            ))}
          </div>
        </>
      )}
    </>
  );
}
