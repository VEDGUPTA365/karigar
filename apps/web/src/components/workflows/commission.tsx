'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale } from 'next-intl';
import { useQuery } from '@tanstack/react-query';
import { ImmutableCard,SimulatedMarker,StatusBanner } from '@karigar/ui';
import { api,formatMoney,label } from '../../lib/api';
import { ErrorNotice,Field,Notices,SignInNeeded,formValues,useAction,useSession } from './common';

export function CommissionStart({makerId}:{makerId:string}) {
  const session=useSession();
  const action=useAction();
  const locale=useLocale();
  const router=useRouter();
  return <SignInNeeded session={session}><form className="form stack" onSubmit={event=>{
    event.preventDefault();const values=formValues(event);
    void action.run(async()=>{
      const brief={text:values.text,language:locale,dimensions:values.dimensions||undefined,materials:values.materials||undefined,needed_by:values.needed_by||undefined,
        budget_min:values.budget_min?Math.round(Number(values.budget_min)*100):undefined,budget_max:values.budget_max?Math.round(Number(values.budget_max)*100):undefined};
      const result=await api<{commission:{id:string}}>('/commissions','POST',{maker_slug:makerId,brief},session.data?.csrfToken);
      router.push('/commissions/'+result.commission.id);
    });
  }}>
    <label>What would you like the maker to make?<textarea name="text" required minLength={10} maxLength={4000}/></label>
    <div className="fields"><Field name="dimensions" label="Dimensions (optional)" required={false}/><Field name="materials" label="Materials (optional)" required={false}/></div>
    <Field name="needed_by" label="Requested date (optional)" type="date" required={false}/>
    <div className="fields"><Field name="budget_min" label="Minimum budget in ₹ (optional)" type="number" required={false}/><Field name="budget_max" label="Maximum budget in ₹ (optional)" type="number" required={false}/></div>
    <div><button className="button" disabled={action.busy}>Review brief</button></div><Notices state={action}/>
  </form></SignInNeeded>;
}
interface Commission {
  id:string;commission_no:string;status:string;maker_name:string;is_simulated:boolean;allowedActions:string[];
  brief?:{object_use:string;dimensions_text?:string;material_text?:string;language:string};
  thread:{id:string;speaker:string;original_text:string|null;original_language:string;translated_text:string|null;translated_language:string|null;is_simulated:boolean;review_status:string}[];
  current_proposal?:{version_no:number;status:string;deliverable_text:string;buyer_total_paise:number;advance_paise:number;balance_paise:number;making_days:number;locks:string[]};
  milestones:{id:string;kind:string;note:string|null;occurred_at:string}[];
  payments:{id:string;subject_type:string;status:string;amount_paise:number}[];
}
export function CommissionDesk({id}:{id:string}) {
  const session=useSession();
  const action=useAction();
  const locale=useLocale();
  const endpoint='/commissions/'+id;
  const data=useQuery({queryKey:['commission',id],queryFn:()=>api<{commission:Commission}>(endpoint),enabled:!!session.data,refetchInterval:2500});
  const c=data.data?.commission;
  async function change(path:string,body:unknown,notice?:string) {
    await api(endpoint+path,'POST',body,session.data?.csrfToken);
    if (notice) action.setNotice(notice);
    await data.refetch();
  }
  return <SignInNeeded session={session}>
    <Link href="/orders" className="crumb">← My orders and commissions</Link>
    <ErrorNotice error={data.error}/>{data.isPending&&<StatusBanner>Loading commission…</StatusBanner>}
    {c&&<div className="detail-grid"><section className="stack">
      <h1>Commission with {c.maker_name}</h1><p>{c.commission_no} {c.is_simulated&&<SimulatedMarker/>}</p><StatusBanner>{label(c.status)}</StatusBanner>
      {c.brief&&<ImmutableCard title="Your brief"><p lang={c.brief.language}>{c.brief.object_use}</p>
        {c.brief.dimensions_text&&<p>Dimensions · {c.brief.dimensions_text}</p>}{c.brief.material_text&&<p>Materials · {c.brief.material_text}</p>}
        {c.allowedActions.includes('confirm_brief')&&<button className="button" disabled={action.busy} onClick={()=>void action.run(()=>change('/confirm-brief',{},'Brief confirmed and queued for the maker.'))}>Confirm and send brief</button>}
      </ImmutableCard>}
      {c.thread.length>0&&<section><h2>Conversation</h2>{c.thread.map(turn=><article className="work-card" key={turn.id}>
        <h3>{label(turn.speaker)} {turn.is_simulated&&<SimulatedMarker/>}</h3>
        {turn.review_status==='pending_human_review'?<StatusBanner>Pending human review</StatusBanner>:<>
          <p lang={turn.original_language}>{turn.original_text}</p>
          {turn.translated_text && turn.translated_text!==turn.original_text&&<p lang={turn.translated_language ?? undefined}>{turn.translated_text}</p>}
        </>}
      </article>)}</section>}
      {c.allowedActions.includes('turn')&&<form className="form stack" onSubmit={event=>{
        event.preventDefault();const text=formValues(event).text;const form=event.currentTarget;
        void action.run(async()=>{await change('/turns',{text,language:locale},'Message queued.');form.reset();});
      }}><label>Message to the maker<textarea name="text" required maxLength={4000}/></label><div><button className="button-secondary" disabled={action.busy}>Send message</button></div></form>}
      {c.allowedActions.includes('withdraw')&&<div><button className="button-secondary" disabled={action.busy} onClick={()=>void action.run(()=>change('/withdraw',{},'Request withdrawn.'))}>Withdraw request</button></div>}
      <Notices state={action}/>
      {c.milestones?.length>0&&<section className="stack"><h2>Production updates</h2>{c.milestones.map(m=><article key={m.id} className="work-card"><h3>{label(m.kind)}</h3><p>{m.note}</p><small>{new Date(m.occurred_at).toLocaleString()}</small></article>)}</section>}
      {c.allowedActions.includes('help')&&<form className="form stack" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(()=>change('/help',{reason:v.reason},'Your help case was opened.'));}}>
        <label>Get help with this commission<textarea name="reason" required minLength={4} maxLength={2500}/></label><div><button className="button-secondary" disabled={action.busy}>Open help case</button></div></form>}
    </section><aside className="stack">
      <CommissionImages id={c.id} csrf={session.data?.csrfToken ?? ''} editing={c.status==='draft'}/>
      <VisualBrief id={c.id} csrf={session.data?.csrfToken ?? ''}/>
      {c.current_proposal&&<ImmutableCard title={'Proposal version '+c.current_proposal.version_no}>
        <p>{c.current_proposal.deliverable_text}</p><dl className="line-items">
          <div><dt>Total</dt><dd>{formatMoney(c.current_proposal.buyer_total_paise)}</dd></div>
          <div><dt>Advance</dt><dd>{formatMoney(c.current_proposal.advance_paise)}</dd></div>
          <div><dt>Balance</dt><dd>{formatMoney(c.current_proposal.balance_paise)}</dd></div>
          <div><dt>Making time</dt><dd>{c.current_proposal.making_days} days</dd></div>
          <div><dt>Buyer approval</dt><dd>{c.current_proposal.locks.includes('buyer')?'Recorded':'Pending'}</dd></div>
          <div><dt>Maker approval</dt><dd>{c.current_proposal.locks.includes('maker')?'Recorded':'Pending'}</dd></div>
        </dl>
        {c.allowedActions.includes('approve')&&<form className="stack section-space" onSubmit={event=>{
          event.preventDefault();void action.run(()=>change('/proposals/'+c.current_proposal!.version_no+'/approve',{statement_ack:true},'Your approval was recorded.'));
        }}><label><input type="checkbox" required/> I approve this exact proposal version.</label><button className="button" disabled={action.busy}>Approve proposal</button></form>}
        {c.allowedActions.includes('pay_advance')&&<button className="button section-space" disabled={action.busy}
          onClick={()=>void action.run(()=>change('/advance/pay',{},'Simulated advance payment requested.'))}>Pay simulated advance</button>}
        {c.allowedActions.includes('pay_balance')&&<button className="button section-space" disabled={action.busy}
          onClick={()=>void action.run(()=>change('/balance/pay',{},'Simulated balance payment requested.'))}>Pay simulated balance</button>}
        {c.payments?.map(p=><p key={p.id}>{label(p.subject_type)} · {formatMoney(p.amount_paise)} · {label(p.status)}</p>)}
      </ImmutableCard>}
    </aside></div>}
  </SignInNeeded>;
}

export function CommissionImages({id,csrf,editing}:{id:string;csrf:string;editing:boolean}) {
  const endpoint='/commissions/'+id+'/images';
  const query=useQuery({queryKey:['commission-images',id],queryFn:()=>api<{items:{media_id:string;note:string;visually_essential:boolean}[]}>(endpoint)});
  const action=useAction();
  return <section className="stack">
    <h2>Reference images</h2><ErrorNotice error={query.error}/>
    {query.data?.items.map((image,index)=><figure key={image.media_id} className="work-card">
      <img src={'/api/v1'+endpoint+'/'+image.media_id} alt={'Reference image '+(index+1)+(image.note?' · '+image.note:'')} loading="lazy"/>
      {image.visually_essential&&<figcaption className="badge">Essential to the brief</figcaption>}
    </figure>)}
    {editing&&<form className="form stack" onSubmit={event=>{
      event.preventDefault();const form=event.currentTarget;const body=new FormData(form);
      body.set('visually_essential',body.get('visually_essential')==='on'?'true':'false');
      void action.run(async()=>{
        const {decode}=await import('../../lib/api');
        await decode(await fetch('/api/v1'+endpoint,{method:'POST',body,headers:{'X-CSRF-Token':csrf}}));
        form.reset();action.setNotice('Private reference uploaded.');await query.refetch();
      });
    }}>
      <label>JPEG, PNG or WebP, up to 8 MB<input type="file" accept="image/jpeg,image/png,image/webp" name="file" required/></label>
      <label>What should the maker look at?<input name="note" maxLength={400}/></label>
      <label><input type="checkbox" name="visually_essential"/> Essential reference the maker must see</label>
      <div><button className="button-secondary" disabled={action.busy}>Add private reference</button></div>
    </form>}
    <Notices state={action}/>
  </section>;
}


function VisualBrief({id,csrf}:{id:string;csrf:string}) {
  const endpoint='/commissions/'+id+'/visual-brief';
  const data=useQuery({queryKey:['visual-brief',id],queryFn:()=>api<{visual:{status:string;fee_paise:number;payment_status:string;is_simulated:boolean}|null;
    quote:{fee_paise:number;is_test:boolean}|null;allowedActions:string[]}>(endpoint),refetchInterval:4500});
  const action=useAction();
  const quote=data.data?.quote,visual=data.data?.visual;
  if(!visual&&!quote)return <ErrorNotice error={data.error}/>;
  return <section className="work-card stack">
    <h2>Printed reference brief</h2>
    <p>Karigar can print your approved images and deliver them to the maker. The fee is refundable if delivery fails.</p>
    {(quote||visual)&&<strong>{formatMoney(visual?.fee_paise??quote!.fee_paise)} {quote?.is_test&&<span className="badge policy-test_value">Prototype test value</span>}</strong>}
    {visual&&<p role="status">{label(visual.status)} · {label(visual.payment_status??'waiting for payment')} {visual.is_simulated&&<SimulatedMarker/>}</p>}
    {quote&&data.data?.allowedActions.includes('order_printout')&&<form className="stack" onSubmit={event=>{
      event.preventDefault();
      void action.run(async()=>{
        const {items}=await api<{items:{media_id:string}[]}>('/commissions/'+id+'/images');
        await api(endpoint,'POST',{approved_images:items.map(image=>image.media_id),acknowledge_delivery_terms:true},csrf);
        action.setNotice('Simulated print-delivery fee requested.');await data.refetch();
      });
    }}>
      <label><input type="checkbox" required/> I approve the reference images shown above and understand the fee becomes nonrefundable after delivery.</label>
      <div><button className="button-secondary" disabled={action.busy}>Request printed brief</button></div>
    </form>}
    <Notices state={action}/>
  </section>;
}
