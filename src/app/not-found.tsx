import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="empty">
      <strong>That page does not exist</strong>
      <Link href="/">Back to the workspace</Link>
    </div>
  );
}
