'use client';

import { useEffect } from 'react';
import Script from 'next/script';

declare global {
  interface Window { KarigarOpening?:{skip:()=>void} }
}

export function OpeningFilm() {
  useEffect(()=>()=>window.KarigarOpening?.skip(),[]);
  return <Script src="/reference/opening.js" strategy="afterInteractive"/>;
}
