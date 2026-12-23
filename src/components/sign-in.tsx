'use client';

import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, onSignInNeeded, useAction } from '@/lib/api-client';
import { Button, ErrorNote, Field } from './ui';

function SignInForm() {
  const [password, setPassword] = useState('');
  const action = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    action.run('login', async () => {
      await api('login', { method: 'POST', body: { password } });
      window.location.reload();
    });
  };
  return (
    <div className="sign-in">
      <h1>Sign in</h1>
      <form className="form" onSubmit={submit}>
        <Field label="Password">
          <input type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <ErrorNote message={action.error} />
        <Button type="submit" variant="primary" busy={action.busy === 'login'} busyLabel="Signing in">Sign in</Button>
      </form>
    </div>
  );
}

/**
 * Covers the page with a sign-in form once the server refuses a request. The page stays
 * mounted underneath, so text typed before a session expired is not lost.
 */
export function SignInGate({ children }: { children: ReactNode }) {
  const [needed, setNeeded] = useState(false);
  useEffect(() => onSignInNeeded(() => setNeeded(true)), []);
  return (
    <>
      {needed && <SignInForm />}
      <div hidden={needed}>{children}</div>
    </>
  );
}
