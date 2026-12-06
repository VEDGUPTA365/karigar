import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale,getTranslations } from 'next-intl/server';
import { Providers } from '../components/providers';
import { Mark,SearchIcon,Arrow } from '../components/icons';
import Link from 'next/link';
import '../styles/globals.css';
import '../styles/opening.css';

export const metadata:Metadata={title:{default:'Karigar — A gallery of living craft',template:'%s · Karigar'},description:'Discover Indian craft, meet its makers, and explore a curated collection of handmade pieces.'};
const links=[['/stories','stories'],['/crafts','crafts'],['/shop','shop'],['/makers','makers'],['/community','community']] as const;

export default async function RootLayout({children}:{children:React.ReactNode}) {
  const [locale,t,h]=await Promise.all([getLocale(),getTranslations('nav'),getTranslations('home')]);
  return <html lang={locale}><body>
    <a className="skip" href="#main">{t('skip')}</a>
    {process.env.DEMO_OVERRIDE==='true'&&<div className="site-notice">Prototype environment · Simulated communications and payments</div>}
    <header className="masthead">
      <div className="masthead-inner">
        <Link href="/" className="identity" aria-label="Karigar, home"><Mark/><span>Karigar<span className="identity-dot">.</span></span></Link>
        <nav aria-label={locale==='hi'?'मुख्य नेविगेशन':'Main navigation'} className="main-nav">{links.map(([href,key])=><Link key={href} href={href}>{t(key)}</Link>)}</nav>
        <div className="site-tools">
          <Link className="icon-link" href="/search" aria-label={t('search')}><SearchIcon/></Link>
          <Link href="/account" className="account-link">{t('account')}</Link>
          <a href={'/language?set='+(locale==='hi'?'en':'hi')} className="language-link" lang={locale==='hi'?'en':'hi'}>{t('language')}</a>
        </div>
      </div>
    </header>
    <NextIntlClientProvider><Providers><main id="main">{children}</main></Providers></NextIntlClientProvider>
    <footer className="site-footer">
      <div><Link className="identity" href="/"><Mark/><span>Karigar<span className="identity-dot">.</span></span></Link><p>{h('about')}</p></div>
      <nav aria-label={locale==='hi'?'फ़ुटर नेविगेशन':'Footer navigation'}>
        <Link href="/help">{t('help')} <Arrow diagonal/></Link><Link href="/policies">{t('policies')} <Arrow diagonal/></Link>
      </nav>
    </footer>
  </body></html>;
}
