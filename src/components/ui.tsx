'use client';

import type { ButtonHTMLAttributes, ReactNode } from 'react';

export function Button({
  busy,
  busyLabel = 'Working',
  variant = 'secondary',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  busy?: boolean;
  busyLabel?: string;
  variant?: 'primary' | 'secondary' | 'quiet' | 'danger';
}) {
  return (
    <button type="button" {...props} className={`button ${variant}`} disabled={busy || props.disabled} aria-busy={busy}>
      {busy && <span className="spinner" aria-hidden />}
      {busy ? busyLabel : children}
    </button>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}

export const ErrorNote = ({ message }: { message?: string }) =>
  message ? <p className="error" role="alert">{message}</p> : null;

export const Loading = ({ label = 'Loading' }: { label?: string }) => (
  <p className="loading" role="status"><span className="spinner" aria-hidden /> {label}</p>
);

export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="empty">
    <strong>{title}</strong>
    {children}
  </div>
);

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {sub && <p>{sub}</p>}
      </div>
      <div className="row">{children}</div>
    </header>
  );
}
