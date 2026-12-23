'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

const LINKS = [
  ['/', 'Workspace'],
  ['/calendar', 'Calendar'],
  ['/people', 'People'],
  ['/actions', 'Action items'],
  ['/history', 'History'],
  ['/integrations', 'Settings'],
];

export function Nav() {
  const path = usePathname();
  return (
    <nav className="sidebar" aria-label="Main">
      <Link href="/" className="brand">Meeting Prep</Link>
      <Link href="/meetings/new" className="button primary">New meeting</Link>
      <ul>
        {LINKS.map(([href, label]) => (
          <li key={href}>
            <Link href={href} aria-current={(href === '/' ? path === '/' : path.startsWith(href)) ? 'page' : undefined}>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
