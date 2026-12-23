'use client';

import { ErrorNote, Loading, PageHead } from '@/components/ui';
import { useApi } from '@/lib/api-client';
import type { Status } from '@/lib/types';

const CREDENTIAL = {
  'api-key': 'API key found in the server environment.',
  'auth-token': 'Auth token found in the server environment.',
  'not-detected': 'No API key in the environment. AI works only if you have signed in with `ant auth login`.',
};

export default function Settings() {
  const status = useApi<Status>('status');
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
          <h2>Integrations</h2>
          <div className="cards">
            {status.data.integrations.map((i) => (
              <article key={i.id} className="card">
                <h3>{i.name}</h3>
                <p className="badge">{i.connected ? 'Connected' : 'Not connected'}</p>
                <p>{i.detail}</p>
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
