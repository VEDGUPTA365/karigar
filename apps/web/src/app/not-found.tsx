import Link from 'next/link';

export default function NotFound() {
  return <div className="page"><h1>Page not found</h1><p className="page-intro">This page may have moved or become unavailable.</p><Link href="/" className="button">Return to Karigar</Link></div>;
}
