import Link from 'next/link';
import { getLocale,getTranslations } from 'next-intl/server';
import type { ListingCard,StoryCard } from '@karigar/shared';
import { StatusBanner } from '@karigar/ui';
import { Listings,Stories } from '../components/cards';
import { Arrow } from '../components/icons';
import { publicApi } from '../lib/api';
import { OpeningFilm } from '../components/opening-film';

export default async function Home() {
  const [t,locale]=await Promise.all([getTranslations('home'),getLocale()]);
  const [listings,stories,crafts,makers]=await Promise.allSettled([
    publicApi<{items:ListingCard[]}>('/public/listings?limit=3&lang='+locale),
    publicApi<{items:StoryCard[]}>('/public/stories?limit=6&lang='+locale),
    publicApi<{items:{slug:string;name_en:string;name_hi:string|null;region_summary:string}[]}>('/public/crafts'),
    publicApi<{items:{id:string;display_name:string;region:string;accepts_commissions:boolean}[]}>('/public/makers'),
  ]);
  return <>
    <OpeningFilm/>
    <section className="entry-hero" aria-label={locale==='hi'?'कारीगर का परिचय':'Introducing Karigar'}>
      <img className="entry-hero-image" src="/reference/workbench.webp" alt="" fetchPriority="high"/>
      <div className="entry-hero-shade"/>
      <div className="entry-hero-copy">
        <p className="entry-kicker">{locale==='hi'?'शिल्प पत्रिका से':'FROM THE FIELD JOURNAL'}</p>
        <h1>{locale==='hi'?<>भारत, बना <em>हाथों से।</em></>:<>India, made <em>by hand.</em></>}</h1>
        <p>{locale==='hi'?'कारीगर के हाथों से बनी हर चीज़ की कहानी जानें।':'Trace a thread from the worktable to the maker who put it there.'}</p>
        <div className="entry-actions">
          <Link className="entry-primary" href="/stories">{locale==='hi'?'कहानियाँ पढ़ें':'Explore the journal'}</Link>
          <button type="button" className="entry-play" data-karigar-replay>{locale==='hi'?'▶ परिचय देखें':'▷ Play opening'}</button>
          <Link className="entry-shop-link" href="/shop">{t('browse')} <Arrow/></Link>
        </div>
        <span className="entry-location">⌁ &nbsp; Kutch, Gujarat</span>
      </div>
    </section>
    {crafts.status==='fulfilled'&&crafts.value.items.length>0&&<section className="band">
      <div className="section-head"><div><p className="eyebrow">{locale==='hi'?'शिल्प मानचित्र':'THE CRAFT ATLAS'}</p><h2>{locale==='hi'?'शिल्प की जगहें खोजें':'Explore craft by place'}</h2></div><Link href="/crafts" className="text-link">{t('atlas')} <Arrow/></Link></div>
      <div className="card-grid">{crafts.value.items.slice(0,4).map(craft=><article className="tile" key={craft.slug}>
        <Link className="tile-body" href={'/crafts/'+craft.slug}><h3>{locale==='hi'?craft.name_hi??craft.name_en:craft.name_en}</h3>
          <div className="tile-meta"><p>{craft.region_summary}</p><Arrow diagonal/></div></Link></article>)}</div>
    </section>}
    <section className="band">
      <div className="section-head"><div><h2>{t('stories')}</h2><p>{t('storiesIntro')}</p></div>
        <Link href="/stories" className="text-link">{t('allStories')} <Arrow/></Link></div>
      {stories.status==='fulfilled'?<Stories items={stories.value.items}/>:<StatusBanner tone="pending">{locale==='hi'?'कहानियाँ अभी लोड नहीं हो सकीं।':'Stories are temporarily unavailable.'}</StatusBanner>}
    </section>
    {makers.status==='fulfilled'&&makers.value.items.length>0&&<section className="band">
      <div className="section-head"><div><h2>{t('makerTitle')}</h2><p>{t('makerIntro')}</p></div><Link href="/makers" className="text-link">{t('allMakers')} <Arrow/></Link></div>
      <div className="card-grid">{makers.value.items.slice(0,4).map(maker=><article className="tile" key={maker.id}>
        <Link className="tile-body" href={'/makers/'+maker.id}><h3>{maker.display_name}</h3><div className="tile-meta"><p>{maker.region}</p><Arrow diagonal/></div></Link></article>)}</div>
    </section>}
    <section className="band">
      <div className="section-head"><div><h2>{t('collection')}</h2><p>{t('collectionIntro')}</p></div>
        <Link href="/shop" className="text-link">{t('allPieces')} <Arrow/></Link></div>
      {listings.status==='fulfilled'?<Listings items={listings.value.items}/>:<StatusBanner tone="pending">{locale==='hi'?'संग्रह अभी लोड नहीं हो सका।':'The collection is temporarily unavailable.'}</StatusBanner>}
    </section>
    <section className="band">
      <div className="section-head"><h2>{t('acquire')}</h2><Link href="/community/submit" className="text-link">{t('contribute')} <Arrow/></Link></div>
      <div className="card-grid">{(['finished','custom','bespoke'] as const).map(item=><article key={item} className="work-card"><h3>{t(item)}</h3><p>{t(item+'Text')}</p></article>)}</div>
    </section>
  </>;
}
