'use client';

import { useSyncExternalStore, type ReactNode } from 'react';

const subscribe = () => () => {};

/**
 * Pages show "today" and locale-formatted dates, which only the browser knows. Rendering them
 * at build time would bake in the build day and cause hydration mismatches.
 */
export function ClientOnly({ children }: { children: ReactNode }) {
  const inBrowser = useSyncExternalStore(subscribe, () => true, () => false);
  return inBrowser ? children : <p className="loading">Loading</p>;
}
