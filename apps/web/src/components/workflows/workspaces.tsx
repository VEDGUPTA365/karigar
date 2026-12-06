'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { StatusBanner } from '@karigar/ui';
import { api,formatMoney,label } from '../../lib/api';
import { ErrorNotice,Field,Notices,formValues,useAction } from './common';

export function AccountWorkspace({csrf}:{csrf:string}) {
  const action=useAction();
  const data=useQuery({queryKey:['account-workspace'],queryFn:()=>api<{profile:{display_name:string;phone_e164:string;preferred_language:string};
    notifications:{id:string;title:string;body:string;link:string;read_at:string|null}[];posts:{id:string;title:string;status:string}[];saved:{id:string;title:string}[]}>('/account/workspace'),refetchInterval:6000});
  const p=data.data?.profile;
  return <section className="stack section-space"><ErrorNotice error={data.error}/><Notices state={action}/>
    <h2>Updates</h2>{data.data?.notifications.length===0&&<p>No new updates.</p>}
    {data.data?.notifications.map(n=><article className="work-card stack" key={n.id}><h3>{n.title}</h3><p>{n.body}</p><div className="actions"><Link className="text-link" href={n.link||'/orders'}>Open record</Link>
      {!n.read_at&&<button className="text-link" disabled={action.busy} onClick={()=>void action.run(async()=>{await api('/account/notifications/'+n.id+'/read','POST',{},csrf);await data.refetch();})}>Mark as read</button>}</div></article>)}
    <h2>My stories</h2><Link className="button-secondary" href="/community/submit">Share a story</Link>
    {data.data?.posts.map(p=><article className="work-card" key={p.id}><h3>{p.title}</h3><p>{label(p.status)}</p>{p.status==='published'&&<Link className="text-link" href={'/community/'+p.id}>Read story</Link>}</article>)}
    <h2>Saved stories</h2>{data.data?.saved.map(s=><Link key={s.id} className="text-link" href={'/stories/'+s.id}>{s.title}</Link>)}
    {p&&<details><summary>Edit my profile</summary><form className="form stack section-space" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(async()=>{
      await api('/account/profile','PUT',v,csrf);action.setNotice('Profile saved.');await data.refetch();
    });}}><Field name="display_name" label="Name" defaultValue={p.display_name}/><Field name="phone_e164" label="Mobile with +91" defaultValue={p.phone_e164}/>
      <label>Preferred language<select name="preferred_language" defaultValue={p.preferred_language}><option value="en">English</option><option value="hi">Hindi</option></select></label><button className="button-secondary" disabled={action.busy}>Save profile</button></form></details>}
  </section>;
}

type Profile={id:string;display_name:string;biography:string;techniques:string;primary_language:string;accepts_commissions:boolean;commission_open_limit:number|null;
  story_status:string;selling_status:string;story_consent:boolean;selling_consent:boolean};
export function MakerProfile({csrf}:{csrf:string}) {
  const action=useAction();
  const data=useQuery({queryKey:['maker-profile'],queryFn:()=>api<{maker:Profile}>('/studio/profile')});
  const p=data.data?.maker;
  return <section className="stack"><ErrorNotice error={data.error}/><Notices state={action}/>{p&&<>
    <p>Public profile: {label(p.story_status)} · Selling: {label(p.selling_status)}</p>
    <form className="form stack work-card" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(async()=>{
      await api('/studio/profile','PUT',{display_name:v.display_name,biography:v.biography,techniques:v.techniques,primary_language:v.primary_language,
        accepts_commissions:v.accepts_commissions==='on',commission_open_limit:Number(v.commission_open_limit)},csrf);
      action.setNotice('Profile saved.');await data.refetch();
    });}}><Field name="display_name" label="Public maker name" defaultValue={p.display_name}/><label>About your work<textarea name="biography" defaultValue={p.biography} maxLength={4000}/></label>
      <Field name="techniques" label="Craft techniques" defaultValue={p.techniques} required={false}/><label>Language<select name="primary_language" defaultValue={p.primary_language}><option value="en">English</option><option value="hi">Hindi</option></select></label>
      <label><input type="checkbox" name="accepts_commissions" defaultChecked={p.accepts_commissions}/> Accept custom commissions</label>
      <Field name="commission_open_limit" label="Maximum active commissions" type="number" defaultValue={String(p.commission_open_limit??3)}/>
      <button className="button" disabled={action.busy}>Save profile</button>
    </form>
    {(['maker_story','maker_selling'] as const).map(kind=>{const consent=kind==='maker_story'?p.story_consent:p.selling_consent;return <form className="form stack work-card" key={kind} onSubmit={event=>{event.preventDefault();void action.run(async()=>{
      await api('/studio/consents','POST',{subject_type:kind,acknowledge:true},csrf);await data.refetch();action.setNotice('Your consent is recorded. Karigar staff can now review your maker status.');
    });}}><h3>{kind==='maker_story'?'Public maker profile':'Selling through Karigar'}</h3>
      {consent?<StatusBanner tone="success">Your consent is recorded.</StatusBanner>:<><label><input type="checkbox" required/> {kind==='maker_story'?'I consent to publishing my maker profile and craft story.':'I consent to offering my work for sale through Karigar.'}</label>
        <div><button className="button-secondary" disabled={action.busy}>Record my consent</button></div></>}
    </form>;})}
    <Link className="text-link" href="/community/submit">Share a craft story</Link>
  </>}</section>;
}

type CommissionWorkspace={commission:{id:string;status:string;commission_no:string;buyer_name:string;object_use:string;dimensions_text:string|null;material_text:string|null;
  budget_min_paise:number|null;budget_max_paise:number|null;references_reviewed_at:string|null};
  thread:{id:string;speaker:string;original_text:string|null;translated_text:string|null;review_status:string}[];images:{media_id:string;note:string;visually_essential:boolean}[]};
export function StudioConversation({id,csrf,language,onChange}:{id:string;csrf:string;language:string;onChange:()=>Promise<unknown>}) {
  const [open,setOpen]=useState(false),action=useAction();
  const data=useQuery({queryKey:['studio-commission',id],queryFn:()=>api<CommissionWorkspace>('/studio/commissions/'+id+'/workspace'),enabled:open,refetchInterval:open?4000:false});
  const c=data.data?.commission;
  async function change(path:string,body:unknown) {await api('/studio/commissions/'+id+path,'POST',body,csrf);await data.refetch();await onChange();}
  return <section className="stack"><div><button className="button-secondary" onClick={()=>setOpen(!open)}>{open?'Close conversation':'Open brief and conversation'}</button></div>
    {open&&<><ErrorNotice error={data.error}/><Notices state={action}/>{c&&<>
      <h3>Brief from {c.buyer_name}</h3><p>{c.object_use}</p><p>{c.dimensions_text} {c.material_text}</p>
      {(c.budget_min_paise!==null||c.budget_max_paise!==null)&&<p>Budget: {formatMoney(c.budget_min_paise??0)} to {c.budget_max_paise===null?'unspecified':formatMoney(c.budget_max_paise)}</p>}
      {c.status==='request_sent'&&<div className="actions">{['accept','decline'].map(decision=><button className="button-secondary" key={decision} disabled={action.busy} onClick={()=>void action.run(()=>change('/respond',{decision}))}>{decision==='accept'?'Interested in this work':'Decline brief'}</button>)}</div>}
      {!!data.data?.images.length&&<><h3>Private references</h3><div className="card-grid">{data.data.images.map(i=><figure key={i.media_id}>
        <img alt={i.note||'Buyer reference'} src={'/api/v1/studio/commissions/'+id+'/images/'+i.media_id}/><figcaption>{i.note} {i.visually_essential?' · Essential reference':''}</figcaption>
      </figure>)}</div>{!c.references_reviewed_at&&<form onSubmit={event=>{event.preventDefault();void action.run(()=>change('/references-reviewed',{acknowledge:true}));}} className="stack">
        <label><input type="checkbox" required/> I have reviewed the buyer’s reference images</label><div><button className="button-secondary" disabled={action.busy}>Confirm reference review</button></div></form>}</>}
      {data.data?.thread.map(t=><article className="work-card" key={t.id}><h4>{label(t.speaker)}</h4>{t.review_status==='pending_human_review'?<p>Awaiting translation review</p>:<><p>{t.original_text}</p>{t.translated_text!==t.original_text&&<p>{t.translated_text}</p>}</>}</article>)}
      {['request_sent','maker_interested','proposal_sent','both_approved_advance_due','in_progress','ready'].includes(c.status)&&<form className="form stack" onSubmit={event=>{event.preventDefault();const v=formValues(event),form=event.currentTarget;void action.run(async()=>{
        await change('/turns',{text:v.text,language});form.reset();action.setNotice('Your message is saved to the buyer’s conversation.');
      });}}><label>Message to buyer<textarea name="text" required maxLength={4000}/></label><div><button className="button" disabled={action.busy}>Send message</button></div></form>}
      {c.status==='in_progress'&&<form className="form stack" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(()=>change('/milestones',v));}}>
        <label>Production stage<select name="kind">{['materials_bought','started','progress_update','ready'].map(x=><option key={x} value={x}>{label(x)}</option>)}</select></label>
        <label>Update for the buyer<textarea name="note" required minLength={4} maxLength={2000}/></label><div><button className="button-secondary" disabled={action.busy}>Publish progress update</button></div>
      </form>}
    </>}</>}
  </section>;
}
