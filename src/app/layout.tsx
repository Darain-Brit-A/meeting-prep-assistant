import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/source-sans-3';
import './globals.css';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { ClientOnly } from '@/components/client-only';
import { Nav } from '@/components/nav';
import { SignInGate } from '@/components/sign-in';

export const metadata: Metadata = {
  title: 'Meeting Prep',
  description: 'Prepare briefs, agendas, notes and follow-ups for your meetings.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Nav />
        <main><ClientOnly><SignInGate>{children}</SignInGate></ClientOnly></main>
      </body>
    </html>
  );
}
