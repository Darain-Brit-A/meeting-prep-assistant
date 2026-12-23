'use client';

import { useCallback, useEffect, useState } from 'react';

// A request can fail before the gate has subscribed, so the fact is remembered.
let signInNeeded = false;
const listeners = new Set<() => void>();
export function onSignInNeeded(listener: () => void) {
  listeners.add(listener);
  if (signInNeeded) listener();
  return () => void listeners.delete(listener);
}

export async function api<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api/${path}`, {
      method: options.method ?? 'GET',
      headers: options.method && options.method !== 'GET' ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new Error('Could not reach the app server. Check that it is still running.');
  }
  const json = await response.json().catch(() => null);
  if (json?.error?.code === 'SIGN_IN') {
    signInNeeded = true;
    listeners.forEach((listener) => listener());
  }
  if (!response.ok) throw new Error(json?.error?.message ?? `Request failed (${response.status}).`);
  return json.data as T;
}

export const errorText = (error: unknown) => (error instanceof Error ? error.message : 'Something went wrong.');

export function useApi<T>(path: string) {
  const [state, setState] = useState<{ path: string; data?: T; error?: string }>({ path });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let live = true;
    api<T>(path).then(
      (data) => live && setState({ path, data }),
      (error) => live && setState((s) => ({ ...s, path, error: errorText(error) })),
    );
    return () => {
      live = false;
    };
  }, [path, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  const current = state.path === path;
  return { data: current ? state.data : undefined, error: current ? state.error : undefined, reload };
}

/** Tracks one user action: whether it is running and what went wrong. */
export function useAction() {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const run = useCallback(async (name: string, task: () => Promise<unknown>) => {
    setBusy(name);
    setError('');
    try {
      await task();
      return true;
    } catch (caught) {
      setError(errorText(caught));
      return false;
    } finally {
      setBusy('');
    }
  }, []);
  return { busy, error, run };
}

/** Several editors can be dirty at once; one click should still ask only once. */
const asked = new WeakSet<Event>();

/** Not yet in TypeScript's DOM types. */
type Traversal = Event & { navigationType: string };

/** Asks before a reload, tab close, Back or Forward, or in-app link would throw away unsaved edits. */
export function useUnsavedWarning(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => event.preventDefault();
    const click = (event: MouseEvent) => {
      const link = (event.target as Element).closest('a[href]');
      const href = link?.getAttribute('href') ?? '';
      // Only same-tab, in-app links unmount the editor.
      if (!href.startsWith('/') || href.startsWith('/api/') || link!.hasAttribute('target')) return;
      if (asked.has(event)) return;
      asked.add(event);
      if (!window.confirm('Leave without saving your changes?')) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    // Back and Forward fire neither of the above. Browsers without the Navigation API skip this.
    const history = (window as { navigation?: EventTarget }).navigation;
    const traverse = (event: Event) => {
      if ((event as Traversal).navigationType !== 'traverse' || !event.cancelable || asked.has(event)) return;
      asked.add(event);
      if (!window.confirm('Leave without saving your changes?')) event.preventDefault();
    };
    window.addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    history?.addEventListener('navigate', traverse);
    return () => {
      history?.removeEventListener('navigate', traverse);
      window.removeEventListener('beforeunload', unload);
      document.removeEventListener('click', click, true);
    };
  }, [dirty]);
}
