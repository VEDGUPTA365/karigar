'use client';

import Link from 'next/link';
import { useEffect,useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EmptyState,SimulatedMarker,StatusBanner } from '@karigar/ui';
import { api,ApiFailure,formatMoney,label } from '../../lib/api';
import { ErrorNotice,Field,Notices,formValues,useAction } from './common';
import { Catalogue } from './catalogue';
import { MakerProfile,StudioConversation } from './workspaces';

interface StudioData {
  csrfToken:string;maker:{id:string;display_name:string;language:string};
  orders:{id:string;order_no:string;title:string;status:string;is_simulated:boolean;allowed_actions:string[];buyer_total_paise:number;maker_payout_paise:number}[];
  commissions:{id:string;commission_no:string;status:string;is_simulated:boolean;proposal_id:string|null;version_no:number|null;proposal_status:string|null;
    maker_readback_at:string|null;deliverable_text:string|null;buyer_total_paise:number|null;advance_paise:number|null;balance_paise:number|null;
    materials_text:string|null;dimensions_text:string|null;handmade_variation_text:string|null;making_days:number|null;dispatch_days:number|null}[];
  preferences:{channel_pref:string;call_window_start:string|null;call_window_end:string|null;opt_out_calls:boolean}|null;
}

export function StudioDesk({section='dashboard'}:{section?:string}) {
  const query=useQuery({queryKey:['studio'],queryFn:()=>api<StudioData>('/studio/dashboard'),refetchInterval:3500});
  const action=useAction();
  const [invite,setInvite]=useState('');
  const [composer,setComposer]=useState<string|null>(null);
  const data=query.data;
  useEffect(()=>{
    if(location.hash.length>1) {setInvite(location.hash.slice(1));history.replaceState(null,'',location.pathname);}
  },[]);
  const error=query.error;
  if(query.isPending)return <StatusBanner>Loading Studio…</StatusBanner>;
  if(!data && error instanceof ApiFailure && error.status===401) return <form className="form stack" onSubmit={event=>{
    event.preventDefault();const input=formValues(event);
    void action.run(async()=>{
      if(invite) {
        await api('/studio/accept-invite','POST',{...input,token:invite});
        setInvite('');
      }
      await api('/studio/login','POST',input);
      await query.refetch();
    });
  }}>
    <h2>{invite?'Accept your Studio invitation':'Sign in to Maker Studio'}</h2>
    <Field name="login_identifier" label="Studio username" autoComplete="username"/>
    <Field name="password" label="Password" type="password" minLength={invite?10:1} autoComplete={invite?'new-password':'current-password'}/>
    <div className="actions"><button className="button" disabled={action.busy}>{invite?'Activate Studio':'Sign in'}</button>
      <Link className="button-secondary" href="/m/today">Open Simple View</Link></div><Notices state={action}/>
  </form>;
  if(!data)return <ErrorNotice error={error}/>;
  return <div className="stack">
    <div className="actions"><strong>{data.maker.display_name}</strong><Link className="button-secondary" href="/m/today">Simple View</Link>
      <button className="button-secondary" disabled={action.busy} onClick={()=>void action.run(async()=>{
        await api('/studio/logout','POST',undefined,data.csrfToken);await query.refetch();
      })}>Sign out</button></div>
    <Notices state={action}/>
    <nav className="filters" aria-label="Maker Studio">{[['','Dashboard'],['catalogue','Catalogue'],['orders','Orders'],['commissions','Commissions'],['profile','Profile and consent'],['settings','Contact settings']].map(([path,title])=>
      <Link className="button-secondary" key={path} href={'/studio'+(path?'/'+path:'')} aria-current={(section===path||(!path&&section==='dashboard'))?'page':undefined}>{title}</Link>)}</nav>
    {section==='catalogue'?<Catalogue csrf={data.csrfToken}/>:section==='profile'?<MakerProfile csrf={data.csrfToken}/>:<>
    <div className="detail-grid">
      <section className="stack">
        {section!=='orders'&&<><h2>Commission desk</h2>
        {!data.commissions.length&&<EmptyState title="No commission requests"/>}
        {data.commissions.map(item=><article className="work-card stack" key={item.id}>
          <h3>{item.commission_no} {item.is_simulated&&<SimulatedMarker/>}</h3><p>{label(item.status)}</p>
          {item.version_no&&<div><span className="badge">Proposal version {item.version_no}</span><p>{item.deliverable_text}</p></div>}
          <StudioConversation id={item.id} csrf={data.csrfToken} language={data.maker.language} onChange={()=>query.refetch()}/>
          <div className="actions">
            {['maker_interested','proposal_sent'].includes(item.status)&&<button className="button-secondary" onClick={()=>setComposer(composer===item.id?null:item.id)}>
              {item.proposal_id?'Draft a new version':'Draft proposal'}</button>}
            {item.proposal_status==='draft'&&(item.maker_readback_at?
              <button className="button" disabled={action.busy} onClick={()=>void action.run(async()=>{
                await api('/studio/commissions/'+item.id+'/proposals/'+item.version_no+'/send','POST',{},data.csrfToken);
                action.setNotice('Proposal sent to the buyer.');await query.refetch();
              })}>Send proposal to buyer</button>:<form className="stack" onSubmit={event=>{event.preventDefault();void action.run(async()=>{
                await api('/studio/commissions/'+item.id+'/proposals/'+item.version_no+'/readback','POST',{acknowledge:true},data.csrfToken);await query.refetch();
              });}}><p>{item.materials_text} · {item.dimensions_text} · {item.handmade_variation_text}</p>
                <p>Total {formatMoney(item.buyer_total_paise??0)} · Advance {formatMoney(item.advance_paise??0)} · Balance {formatMoney(item.balance_paise??0)}</p>
                <p>Making {item.making_days} days · Dispatch {item.dispatch_days} days</p>
                <label><input type="checkbox" required/> I have read and confirmed this exact proposal version.</label><button className="button-secondary" disabled={action.busy}>Confirm proposal readback</button></form>)}
          </div>
          {['sent','buyer_approved'].includes(item.proposal_status??'')&&<form className="stack" onSubmit={event=>{event.preventDefault();void action.run(async()=>{
            await api('/studio/commissions/'+item.id+'/proposals/'+item.version_no+'/approve','POST',{acknowledge:true},data.csrfToken);await query.refetch();action.setNotice('Your proposal approval is recorded.');
          });}}><p>Total {formatMoney(item.buyer_total_paise??0)} · Advance {formatMoney(item.advance_paise??0)} · Balance {formatMoney(item.balance_paise??0)}</p>
            <label><input type="checkbox" required/> I approve proposal version {item.version_no} and its stated price, deliverable, and timeline.</label><button className="button-secondary" disabled={action.busy}>Approve proposal version {item.version_no}</button></form>}
          {composer===item.id&&<form className="form stack" onSubmit={event=>{
            event.preventDefault();const values=formValues(event);
            void action.run(async()=>{
              await api('/studio/commissions/'+item.id+'/proposals','POST',{
                deliverable_text:values.deliverable_text,materials_text:values.materials_text,dimensions_text:values.dimensions_text,
                handmade_variation_text:values.handmade_variation_text,artwork_price_paise:Math.round(Number(values.artwork_price)*100),
                maker_payout_paise:Math.round(Number(values.maker_payout)*100),advance_paise:Math.round(Number(values.advance)*100),
                making_days:Number(values.making_days),dispatch_days:Number(values.dispatch_days),revisions_included:Number(values.revisions_included),
              },data.csrfToken);
              setComposer(null);action.setNotice('Proposal drafted. The readback call is queued.');await query.refetch();
            });
          }}>
            <label>What will you make?<textarea name="deliverable_text" required minLength={10} maxLength={4000}/></label>
            <div className="fields"><Field name="materials_text" label="Materials" required={false}/><Field name="dimensions_text" label="Dimensions" required={false}/></div>
            <label>Expected handmade variation<textarea name="handmade_variation_text" required maxLength={1000}/></label>
            <div className="fields"><Field name="artwork_price" label="Artwork price in ₹" type="number"/><Field name="maker_payout" label="Your payout in ₹" type="number"/>
              <Field name="advance" label="Advance in ₹" type="number"/><Field name="making_days" label="Days to make" type="number"/>
              <Field name="dispatch_days" label="Days to dispatch" type="number"/><Field name="revisions_included" label="Included revisions" defaultValue="0" type="number"/></div>
            <div><button className="button" disabled={action.busy}>Save draft and queue readback</button></div>
          </form>}
        </article>)}</>}
        <h2>Orders</h2>
        {!data.orders.length&&<EmptyState title="No orders at present"/>}
        {data.orders.map(item=><article key={item.id} className="work-card stack"><h3>{item.title}</h3><p>{item.order_no} · {label(item.status)} {item.is_simulated&&<SimulatedMarker/>}</p>
          <p>Buyer total {formatMoney(item.buyer_total_paise)} · Your payout {formatMoney(item.maker_payout_paise)}</p>
          <div className="actions">{item.allowed_actions.filter(x=>x==='accept'||x==='decline').map(decision=><button key={decision} className="button-secondary" disabled={action.busy} onClick={()=>void action.run(async()=>{
            await api('/studio/orders/'+item.id+'/respond','POST',{decision},data.csrfToken);await query.refetch();action.setNotice('Your order response is recorded.');
          })}>{label(decision)}</button>)}</div>
        </article>)}
      </section>
      <aside><form className="form stack" onSubmit={event=>{
        event.preventDefault();const values=formValues(event);
        void action.run(async()=>{
          await api('/studio/preferences','PUT',{channel_pref:values.channel_pref,call_window_start:values.call_window_start||null,
            call_window_end:values.call_window_end||null,opt_out_calls:values.opt_out_calls==='on'},data.csrfToken);
          action.setNotice('Preferences updated.');await query.refetch();
        });
      }}>
        <h2>Contact preferences</h2>
        <label>Preferred channel<select name="channel_pref" defaultValue={data.preferences?.channel_pref??'mixed'}>
          {['mixed','voice','written','studio'].map(mode=><option key={mode} value={mode}>{label(mode)}</option>)}</select></label>
        <div className="fields"><Field name="call_window_start" label="Call window starts" type="time" required={false} defaultValue={data.preferences?.call_window_start?.slice(0,5)}/>
          <Field name="call_window_end" label="Call window ends" type="time" required={false} defaultValue={data.preferences?.call_window_end?.slice(0,5)}/></div>
        <label><input type="checkbox" name="opt_out_calls" defaultChecked={data.preferences?.opt_out_calls}/> Pause automated calls</label>
        <div><button className="button" disabled={action.busy}>Save preferences</button></div>
      </form></aside>
    </div>
    </>}
  </div>;
}
