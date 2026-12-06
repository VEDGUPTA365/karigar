import Link from 'next/link';
import { getLocale,getTranslations } from 'next-intl/server';
import type { ListingCard,StoryCard } from '@karigar/shared';
import { EmptyState,ListingTypeBadge,SimulatedMarker } from '@karigar/ui';
import { formatMoney } from '../lib/api';
import { Arrow } from './icons';

export async function Listings({items}:{items:ListingCard[]}) {
  const [locale,t,c]=await Promise.all([getLocale(),getTranslations('listing'),getTranslations('common')]);
  if (!items.length) return <EmptyState title={c('noResults')}/>;
  return <div className="card-grid">{items.map(item=><article className="tile" key={item.id}>
    <Link href={'/pieces/'+item.id}>
      <div className="tile-media">{item.image_url?<img src={item.image_url} alt="" loading="lazy"/>:<span>{c('noPhoto')}</span>}</div>
      <div className="tile-body">
        <ListingTypeBadge type={item.listing_type} label={t(item.listing_type)}/>
        <h3>{item.title}</h3>
        <p>{item.maker_name} · {item.region}</p>
        <div className="tile-meta"><strong className="money">{formatMoney(item.price_paise,locale==='hi'?'hi-IN':'en-IN')}</strong>
        {item.display_state==='available'?<Arrow diagonal/>:<span className="badge">{t(item.display_state)}</span>}</div>
      </div>
    </Link>
  </article>)}</div>;
}

export async function Stories({items,community=false}:{items:(StoryCard & {is_simulated?:boolean;language_code?:string})[];community?:boolean}) {
  const t=await getTranslations('common');
  if (!items.length) return <EmptyState title={t('noResults')}/>;
  return <div className="card-grid story-grid">{items.map(item=><article className="tile" key={item.id}>
    <Link href={(community?'/community/':'/stories/')+item.id}>
      {item.image_url&&<div className="tile-media"><img src={item.image_url} alt="" loading="lazy"/></div>}
      <div className="tile-body">
        <span className="badge">{t(item.trust_label)}</span>{item.is_simulated&&<SimulatedMarker>{t('simulated')}</SimulatedMarker>}
        <h3 lang={item.language_code}>{item.title}</h3>
        <p lang={item.language_code}>{item.body.slice(0,155)}{item.body.length>155?'…':''}</p>
        {(item.maker_credit_name || item.approx_place)&&<div className="tile-meta"><p>{[item.maker_credit_name,item.approx_place].filter(Boolean).join(' · ')}</p><Arrow diagonal/></div>}
      </div>
    </Link>
  </article>)}</div>;
}
