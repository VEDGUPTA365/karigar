import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getLocale,getTranslations } from 'next-intl/server';
import type { ListingCard,StoryCard } from '@karigar/shared';
import { ListingTypeBadge,StatusBanner } from '@karigar/ui';
import { Listings,Stories } from '../../components/cards';
import { Arrow } from '../../components/icons';
import { EmptyState } from '@karigar/ui';
import { ApiFailure,formatMoney,publicApi } from '../../lib/api';
import { Account,AuthLink,BuyerOrders,OrderDetail,Checkout,CommissionDesk,CommissionStart,Simulation,CommunityForm,CommunityActions,MakerRequest,MakerToday,LaunchGates,StaffDesk,StudioDesk,StaffMakers,MakerImages,ConfigDesk,ReviewDesk,StaffAccounts,CaseWorkspace,TasksWorkspace,AuditWorkspace,FinanceWorkspace,FulfilmentWorkspace } from '../../components/workflows';

type Params={params:Promise<{route:string[]}>;searchParams:Promise<Record<string,string|string[]|undefined>>};
type Maker={id:string;display_name:string;region:string;story_status:string;selling_status:string;accepts_commissions:boolean;biography?:string;techniques?:string};
type Craft={id:string;slug:string;name_en:string;name_hi:string|null;history_text?:string;region_summary:string};
type Story=StoryCard&{language_code:string};
const idPattern=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function validId(input:string|undefined) { if(!input||!idPattern.test(input)) notFound(); return input; }
async function get<T>(path:string) {
  try { return await publicApi<T>(path); }
  catch(error) { if(error instanceof ApiFailure && error.status===404) notFound(); throw error; }
}
function Header({title,description}:{title:string;description?:string}) {
  return <header className="page-header"><h1>{title}</h1>{description&&<p className="page-intro">{description}</p>}</header>;
}
function Makers({items}:{items:Maker[]}) {
  if(!items.length)return <EmptyState title="No matching makers"/>;
  return <div className="card-grid">{items.map(m=><article className="tile" key={m.id}><Link href={'/makers/'+m.id} className="tile-body">
    <h3>{m.display_name}</h3><p>{m.region}</p><div className="tile-meta"><span className="badge">Maker profile</span><Arrow diagonal/></div>
  </Link></article>)}</div>;
}

export default async function Route({params,searchParams}:Params) {
  const [{route},query,locale,n,l,c]=await Promise.all([params,searchParams,getLocale(),getTranslations('nav'),getTranslations('listing'),getTranslations('common')]);
  const [group,section,detail,tail]=route;
  const hi=locale==='hi';
  const q=typeof query.q==='string'?query.q.slice(0,120):'';
  const type=typeof query.type==='string'&&['store_held','maker_held','made_for_you'].includes(query.type)?query.type:null;
  const tag='?lang='+locale;
  if(group==='shop' && route.length===1) {
    const data=await get<{items:ListingCard[]}>('/public/listings'+tag+(type?'&type='+type:''));
    return <div className="page"><Header title={n('shop')} description={hi?'हाथ से बनी वस्तुओं का संग्रह।':'Original pieces and made-for-you designs from Karigar partners.'}/>
      <nav className="filters" aria-label={hi?'वस्तु के प्रकार':'Collection filters'}>
      <Link href="/shop" aria-current={type===null} className="button-secondary">{c('all')}</Link>
      {(['store_held','maker_held','made_for_you'] as const).map(item=><Link className="button-secondary" key={item} href={'/shop?type='+item} aria-current={type===item}>{l(item)}</Link>)}
      </nav><Listings items={data.items}/></div>;
  }
  if(group==='pieces' && route.length===2) {
    const id=validId(section);
    const data=await get<{listing:ListingCard;allowedActions:string[]}>('/public/listings/'+id+tag);
    const item=data.listing;
    const target=item.listing_type==='store_held'?'/checkout/store/'+id:item.listing_type==='maker_held'?'/requests/new/'+id:'/configure/'+id;
    const button=item.listing_type==='store_held'?(hi?'खरीदें':'Buy now'):item.listing_type==='maker_held'?(hi?'खरीदने का अनुरोध करें':'Request to buy'):(hi?'अपना डिज़ाइन चुनें':'Configure your piece');
    return <div className="page"><Link className="crumb" href="/shop">← {n('shop')}</Link><div className="detail-grid">
      <figure>{item.image_url?<img src={item.image_url} alt={item.title}/>:<figcaption>{c('noPhoto')}</figcaption>}</figure>
      <div className="detail-copy"><ListingTypeBadge type={item.listing_type} label={l(item.listing_type)}/><h1>{item.title}</h1>
        <p className="lead">{item.maker_name} · {item.region}</p><p>{item.description}</p>
        <strong className="money">{formatMoney(item.price_paise,hi?'hi-IN':'en-IN')}</strong>
        <p className="muted">{item.custody_statement}</p>
        {data.allowedActions.includes('view_offer')?<Link className="button" href={target}>{button} <Arrow/></Link>:<StatusBanner>{l(item.display_state)}</StatusBanner>}
      </div></div></div>;
  }
  if((group==='stories'||group==='community') && route.length===1) {
    const data=await get<{items:Story[]}>((group==='community'?'/posts':'/public/stories')+tag);
    return <div className="page"><Header title={n(group)} description={group==='community'?
      (hi?'शिल्प और कारीगरों के बारे में समुदाय से साझा कहानियाँ।':'Stories of craft and making shared by the community.'):
      (hi?'शिल्प बनाने वाले लोग, सामग्री और जगहें।':'The people, processes, and places behind Indian craft.')}/>
      {group==='community'&&<div className="filters"><Link href="/community/submit" className="button">{hi?'कहानी साझा करें':'Share a story'}</Link></div>}
      <Stories items={data.items} community={group==='community'}/></div>;
  }
  if(group==='community' && section==='submit' && route.length===2) return <div className="page"><Header title="Share a story"/><CommunityForm kind="submit"/></div>;
  if((group==='stories'||group==='community') && route.length===2) {
    const id=validId(section);
    const data=await get<{story:Story;related_listings:ListingCard[];non_commercial_notice:boolean;comments:{id:string;body:string;display_name:string|null}[]}>('/public/stories/'+id+tag);
    return <div className="page"><article className="article">
      <Link className="crumb" href={'/'+group}>← {n(group)}</Link><p><span className="badge">{c(data.story.trust_label)}</span></p>
      <h1 lang={data.story.language_code}>{data.story.title}</h1><p className="page-intro">{[data.story.maker_credit_name,data.story.approx_place].filter(Boolean).join(' · ')}</p>
      {data.story.image_url&&<figure className="cover"><img src={data.story.image_url} alt=""/></figure>}
      <p lang={data.story.language_code}>{data.story.body}</p>
      {data.non_commercial_notice&&<StatusBanner>{hi?'इस कहानी की वस्तुएँ बिक्री के लिए सूचीबद्ध नहीं हैं।':'This story shares a craft account. The objects shown here are outside the shop collection.'}</StatusBanner>}
      <CommunityActions id={id}/>
      {data.comments.length>0&&<section className="section-space"><h2>Comments</h2>{data.comments.map(comment=><p key={comment.id}>{comment.display_name??'Community contributor'} · {comment.body}</p>)}</section>}
      </article>{data.related_listings.length>0&&<section className="section-space"><h2>From the maker’s collection</h2><Listings items={data.related_listings}/></section>}</div>;
  }
  if(group==='crafts' && route.length===1) {
    const data=await get<{items:Craft[]}>('/public/crafts');
    return <div className="page"><Header title={n('crafts')}/><div className="card-grid">{data.items.map(craft=><article className="tile" key={craft.id}>
      <Link className="tile-body" href={'/crafts/'+craft.slug}><h3>{hi?craft.name_hi??craft.name_en:craft.name_en}</h3><p>{craft.region_summary}</p><Arrow diagonal/></Link></article>)}</div></div>;
  }
  if(group==='crafts' && route.length===2) {
    const data=await get<{craft:Craft;stories:Story[];sources:{source_title:string;source_url?:string}[]}>('/public/crafts/'+encodeURIComponent(section));
    return <div className="page"><Header title={hi?data.craft.name_hi??data.craft.name_en:data.craft.name_en} description={data.craft.history_text}/>
      <p>{data.craft.region_summary}</p><Stories items={data.stories}/>
      {data.sources.length>0&&<section className="section-space"><h2>Sources</h2><ul>{data.sources.map(item=><li key={item.source_title}>{item.source_title}</li>)}</ul></section>}
    </div>;
  }
  if(group==='makers' && route.length===1) {
    const data=await get<{items:Maker[]}>('/public/makers');
    return <div className="page"><Header title={n('makers')} description={hi?'भारतीय शिल्प बनाने वाले लोगों से मिलें।':'Meet the people behind the work.'}/><Makers items={data.items}/></div>;
  }
  if(group==='makers' && route.length===2) {
    const id=validId(section);
    const data=await get<{maker:Maker;listings:ListingCard[]}>('/public/makers/'+id);
    return <div className="page"><Header title={data.maker.display_name} description={data.maker.region}/>
      {data.maker.biography&&<p className="page-intro">{data.maker.biography}</p>}{data.maker.techniques&&<p>{data.maker.techniques}</p>}
      {data.maker.selling_status==='official_partner'&&<p><span className="badge">{c('official_partner')}</span></p>}
      {data.maker.accepts_commissions&&<Link className="button" href={'/makers/'+id+'/commission/new'}>{c('contactMaker')} <Arrow/></Link>}
      <section className="section-space"><h2>{n('shop')}</h2><Listings items={data.listings}/></section></div>;
  }
  if(group==='makers'&&detail==='commission'&&tail==='new'&&route.length===4) {
    const id=validId(section);
    const data=await get<{maker:Maker}>('/public/makers/'+id);
    if(!data.maker.accepts_commissions) notFound();
    return <div className="page"><Header title="Ask for a commission" description={'Describe the piece you would like '+data.maker.display_name+' to make.'}/><CommissionStart makerId={id}/></div>;
  }
  if(group==='search'&&route.length===1) {
    const data=q?await get<{stories:Story[];makers:Maker[];listings:ListingCard[]}>('/public/search'+tag+'&q='+encodeURIComponent(q)):null;
    return <div className="page"><Header title={n('search')}/>
      <form action="/search" className="search-form"><label>{hi?'क्या ढूँढ रहे हैं?':'Search stories, pieces and makers'}<input name="q" type="search" defaultValue={q} required/></label>
        <button className="button">{n('search')}</button></form>
      {data&&<><section className="section-space"><h2>{n('shop')}</h2><Listings items={data.listings}/></section>
        <section className="section-space"><h2>{n('stories')}</h2><Stories items={data.stories}/></section>
        <section className="section-space"><h2>{n('makers')}</h2><Makers items={data.makers}/></section></>}
    </div>;
  }
  if(group==='help'&&route.length===1) return <div className="page"><Header title={n('help')}/><p>For help with a purchase or commission, open the relevant record from your account and choose Get help.</p><Link href="/account" className="button">{n('account')}</Link></div>;
  if(group==='policies'&&route.length===1) {
    const {policies}=await get<{policies:{id:string;title:string;text:string}[]}>('/public/policies');
    return <div className="page"><Header title={n('policies')}/>{policies.map(item=><section key={item.id} className="section-space"><h2>{item.title}</h2><p className="page-intro">{item.text}</p></section>)}</div>;
  }
  if((group==='claim'||group==='report')&&route.length===1) {
    const id=validId(typeof query.post==='string'?query.post:undefined);
    return <div className="page"><Header title={group==='claim'?'Claim your work':'Report a concern'}/><CommunityForm kind={group} postId={id}/></div>;
  }
  if(group==='account' && route.length===1) return <div className="page account-page"><Account/></div>;
  if(group==='account' && section==='reset' && route.length===2) {
    return <div className="page"><Header title="Reset your password"/><AuthLink secret={typeof query.token==='string'?query.token:''}/></div>;
  }
  if(group==='orders'&&route.length===1) return <div className="page"><Header title="My orders"/><BuyerOrders/></div>;
  if((group==='orders' && route.length===2)||(group==='orders'&&detail==='confirmed'&&route.length===3)||(group==='requests'&&route.length===2)||(group==='requests'&&section==='mfy'&&route.length===3)) {
    return <div className="page"><OrderDetail id={validId(section==='mfy'?detail:section)}/></div>;
  }
  if((group==='checkout'&&section==='store'&&route.length===3)||(group==='requests'&&section==='new'&&route.length===3)||(group==='configure'&&route.length===2)) {
    const id=validId(group==='configure'?section:detail);
    const {listing}=await get<{listing:ListingCard}>('/public/listings/'+id+tag);
    return <div className="page"><Link className="crumb" href={'/pieces/'+id}>← {listing.title}</Link><Header title={listing.listing_type==='made_for_you'?'Configure your piece':listing.listing_type==='maker_held'?'Request to buy':'Reserve this piece'}/>
      <Checkout listing={listing}/></div>;
  }
  if(group==='commissions'&&route.length===2) return <div className="page"><CommissionDesk id={validId(section)}/></div>;
  if(group==='admin'&&section==='simulation'&&route.length===2) return <div className="page"><Header title="Simulation controller" description="Drive prototype calls, payments and messages through the same webhook handlers used by the API."/><Simulation/></div>;
  if(group==='admin'&&section==='config'&&route.length===2) return <div className="page"><Header title="Configure policies"/><ConfigDesk/></div>;
  if(group==='admin'&&(section==='moderation'||section==='translations')&&route.length===2) return <div className="page"><Header title={section==='moderation'?'Moderation review':'Translation review'}/><ReviewDesk kind={section}/></div>;
  if(group==='admin'&&section==='launch-gates'&&route.length===2) return <div className="page"><Header title="Launch gates"/><LaunchGates/></div>;
  if((group==='admin'&&!section)||(group==='coordinator'&&!section)) return <div className="page"><Header title={group==='admin'?'Administration':'Coordinator workspace'}/><StaffDesk kind={group}/></div>;
  if(group==='m'&&section==='images'&&detail&&route.length===3) return <div className="page simple"><MakerImages token={detail}/></div>;
  if((group==='admin'||group==='coordinator')&&section==='makers'&&route.length===2) return <div className="page"><Header title="Maker operations"/><StaffMakers/></div>;
  if(group==='admin'&&section==='users'&&route.length===2) return <div className="page"><Header title="Staff and local coordinators"/><StaffAccounts/></div>;
  if((group==='admin'||group==='coordinator')&&section==='cases'&&route.length<=3) return <div className="page"><Header title="Cases"/><CaseWorkspace id={detail?validId(detail):undefined}/></div>;
  if((group==='admin'||group==='coordinator')&&section==='tasks'&&route.length===2) return <div className="page"><Header title="Field tasks"/><TasksWorkspace/></div>;
  if((group==='admin'||group==='coordinator')&&section==='orders'&&route.length===2) return <div className="page"><Header title="Custody and fulfilment"/><FulfilmentWorkspace/></div>;
  if(group==='admin'&&section==='audit'&&route.length===2) return <div className="page"><Header title="Audit log"/><AuditWorkspace/></div>;
  if(group==='admin'&&section==='finance'&&route.length===2) return <div className="page"><Header title="Payments and ledger"/><FinanceWorkspace/></div>;
  if(group==='studio'&&route.length<=2&&(!section||['catalogue','orders','commissions','profile','settings'].includes(section))) return <div className="page"><Header title="Maker Studio"/><StudioDesk section={section}/></div>;
  if(group==='m'&&section==='requests'&&detail&&route.length===3) return <div className="page simple"><MakerRequest token={detail}/></div>;
  if(group==='m'&&(section==='today'||section==='auth')&&route.length===2) return <div className="page simple"><MakerToday/></div>;
  notFound();
}
