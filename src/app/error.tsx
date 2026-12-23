'use client';

import { Button } from '@/components/ui';

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="empty" role="alert">
      <strong>This page hit a problem</strong>
      <p>Your saved data is not affected.</p>
      <Button variant="primary" onClick={reset}>Try again</Button>
    </div>
  );
}
