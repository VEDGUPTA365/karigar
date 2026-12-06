'use client';

export default function ErrorPage({reset}:{reset:()=>void}) {
  return <div className="page"><h1>This page could not load</h1><p className="page-intro">The service may be temporarily unavailable.</p><button className="button" onClick={reset}>Try again</button></div>;
}
