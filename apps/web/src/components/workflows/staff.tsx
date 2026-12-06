'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { EmptyState,PolicyBadge,SimulatedMarker,StatusBanner } from '@karigar/ui';
import { api,formatMoney,label } from '../../lib/api';
import { ErrorNotice,Notices,SignInNeeded,useAction,useSession } from './common';
import { MakerManagement } from './management';

type SimulatedCall={id:string;subject_id:string;subject_type:string;status:string;result:string|null;maker:string;language:string;script_text:string|null;attempt_no:number;scheduled_for:string};
type Payment={id:string;order_id:string|null;commission_id:string|null;status:string;amount_paise:number};
type Message={id:string;channel:string;template_ref:string;body_rendered:string;status:string};
interface SimulationData {calls:SimulatedCall[];payments:Payment[];messages:Message[]}
export function Simulation() {
  const session=useSession();
  const action=useAction();
  const allowed=session.data?.permissions?.includes('simulation.control');
  const data=useQuery({queryKey:['simulation'],queryFn:()=>api<SimulationData>('/admin/simulation/pending'),enabled:!!allowed,refetchInterval:2000});
  const items=data.data;
  async function simulate(kind:string,id:string,outcome:string) {
    await api('/admin/simulation/'+kind+'/'+id,'POST',{outcome},session.data?.csrfToken);
    action.setNotice('Outcome sent to the webhook handler.');
    await data.refetch();
  }
  return <SignInNeeded session={session}>
    {session.data&&!allowed&&<StatusBanner tone="error">This console requires the simulation control permission.</StatusBanner>}
    {allowed&&data.isPending&&<StatusBanner>Loading simulation events…</StatusBanner>}
    <ErrorNotice error={data.error}/><Notices state={action}/>
    {items&&<div className="admin-grid">
      <section><h2>Calls</h2>
        {!items.calls.length&&<EmptyState title="No calls queued"/>}
        {items.calls.map(item=><article className="work-card" key={item.id} data-testid={'call-'+item.id}>
          <SimulatedMarker/><h3>{item.maker}</h3><p>{label(item.subject_type)} · Attempt {item.attempt_no}</p><small>{item.subject_id}</small>
          <p role="status">{label(item.status)}{item.result?' · '+label(item.result):''}</p>
          {item.status==='scheduled'&&<p className="muted">Scheduled for {new Date(item.scheduled_for).toLocaleString()}</p>}
          {item.script_text&&<details><summary>What the maker hears</summary><p lang={item.language}>{item.script_text}</p><audio controls src="/audio/simulated.wav" aria-label="Simulated speech sample"/></details>}
          {['ringing','in_conversation'].includes(item.status)&&<div className="actions">
            {(item.status==='ringing'?['accepted','declined','callback_requested','question','no_answer','busy']:['accepted','declined','callback_requested','question'])
              .concat(item.subject_type==='commission_turn'?['spoken_reply','low_confidence']:item.subject_type==='proposal_approval'?['keypad_approval','voice_approval']:[]).map(outcome=>
                <button className="button-secondary" key={outcome} disabled={action.busy} onClick={()=>void action.run(()=>simulate('calls',item.id,outcome))}>
                  {outcome==='accepted'?'Accept':outcome==='declined'?'Decline':outcome==='callback_requested'?'Request callback':label(outcome)}</button>)}
          </div>}
        </article>)}
      </section>
      <section><h2>Payments</h2>
        {!items.payments.length&&<EmptyState title="No payment intents"/>}
        {items.payments.map(item=><article className="work-card" key={item.id} data-testid={'payment-'+item.id}>
          <SimulatedMarker/><h3 className="money">{formatMoney(item.amount_paise)}</h3><p role="status">{label(item.status)}</p><small>{item.order_id??item.commission_id}</small>
          <div className="actions">
            {(item.status==='pending'?['success','failure','duplicate']:item.status==='expired'?['late']:[]).map(outcome=><button className="button-secondary" key={outcome}
              disabled={action.busy} onClick={()=>void action.run(()=>simulate('payments',item.id,outcome))}>{label(outcome)}</button>)}
          </div>
        </article>)}
      </section>
      <section><h2>Messages</h2>
        {!items.messages.length&&<EmptyState title="No messages queued"/>}
        {items.messages.map(item=><article className="work-card" key={item.id}>
          <SimulatedMarker/><h3>{label(item.channel)} · {label(item.status)}</h3>
          <details><summary>{item.template_ref}</summary><p>{item.body_rendered}</p>
            {item.channel==='email'&&/^https?:\/\//.test(item.body_rendered)&&<a className="text-link" href={item.body_rendered}>Open demo email link</a>}
            {['maker.simple.v1','studio.invite.v1','commission.image_page.v1'].includes(item.template_ref)&&/^https?:\/\//.test(item.body_rendered)&&<a className="text-link" href={item.body_rendered}>Open maker link</a>}
          </details>
          {item.status==='sent'&&<div className="actions">{['delivered','failed'].map(outcome=><button className="button-secondary" key={outcome}
            disabled={action.busy} onClick={()=>void action.run(()=>simulate('messages',item.id,outcome))}>{label(outcome)}</button>)}</div>}
        </article>)}
      </section>
    </div>}
  </SignInNeeded>;
}

type Policy={key:string;status:'UNSET'|'APPROVED'|'TEST_VALUE';source_decision:string;label:string};
export function LaunchGates() {
  const session=useSession();
  const data=useQuery({queryKey:['launch-gates'],queryFn:()=>api<{items:Policy[];flows:{label:string;keys:string[];blocked:string[]}[]}>('/admin/launch-gates'),
    enabled:!!session.data?.permissions?.includes('launch_gates.view')});
  return <SignInNeeded session={session}>
    {session.data&&!session.data.permissions?.includes('launch_gates.view')&&<StatusBanner tone="error">This page requires launch-gate access.</StatusBanner>}
    <ErrorNotice error={data.error}/>
    {data.data&&<><div className="card-grid">{data.data.flows.map(flow=><article className="work-card" key={flow.label}>
      <h3>{flow.label}</h3><p>{flow.blocked.length?flow.blocked.length+' decisions remain for approval':'Ready for policy sign-off'}</p></article>)}</div>
      <section className="section-space"><h2>Policy register</h2><div className="table-wrap"><table><thead><tr><th>Policy</th><th>Decision</th><th>Status</th></tr></thead>
        <tbody>{data.data.items.map(item=><tr key={item.key}><td>{item.label}</td><td>{item.source_decision}</td><td><PolicyBadge status={item.status}/></td></tr>)}</tbody></table></div></section></>}
  </SignInNeeded>;
}

type StaffCase={id:string;case_no:string;class:string;status:string;reason:string;owner:string|null;overdue:boolean};
type Task={id:string;kind:string;status:string;maker:string|null;area:string;due_at:string|null};
export function StaffDesk({kind}:{kind:'admin'|'coordinator'}) {
  const session=useSession();
  const isAdmin=session.data?.roles.includes('admin')??false;
  const isCoordinator=session.data?.roles.includes('coordinator')??false;
  const ready=kind==='admin'?isAdmin:isAdmin||isCoordinator;
  const admin=isAdmin&&kind==='admin';
  const cases=useQuery({queryKey:['staff-cases'],queryFn:()=>api<{items:StaffCase[]}>('/staff/cases'),enabled:ready});
  const tasks=useQuery({queryKey:['staff-tasks'],queryFn:()=>api<{items:Task[]}>('/staff/tasks'),enabled:ready});
  return <SignInNeeded session={session}>
    {session.data&&!ready&&<StatusBanner tone="error">This workspace requires a staff account.</StatusBanner>}
    <ErrorNotice error={cases.error}/><ErrorNotice error={tasks.error}/>
    {admin&&<><p className="page-intro">Manage the essentials for your Karigar demo.</p><nav className="demo-admin-grid" aria-label="Administration">
      {[
        ['/admin/makers','Makers & products','Add makers, send invitations and review their work.'],
        ['/admin/users','Coordinators','Create accounts for your local team.'],
        ['/admin/simulation','Calls & payments','Control simulated calls, payments and messages.'],
        ['/admin/moderation','Story review','Review stories shared by the community.'],
        ['/admin/orders','Orders & delivery','Record packing, dispatch and delivery.'],
        ['/admin/cases','Help cases','Respond to questions and resolve cases.'],
      ].map(([href,title,description])=><Link href={href} key={href} className="demo-admin-card"><strong>{title}</strong><span>{description}</span><span aria-hidden="true">↗</span></Link>)}
    </nav></>}
    {ready&&!admin&&<nav className="filters"><Link className="button-secondary" href="/coordinator/makers">Maker operations</Link>
      <Link className="button-secondary" href="/coordinator/cases">Local cases</Link><Link className="button-secondary" href="/coordinator/tasks">Field tasks</Link><Link className="button-secondary" href="/coordinator/orders">Fulfilment</Link></nav>}
    {ready&&<div className="detail-grid"><section><h2>Cases</h2>
      {cases.data?.items.length===0&&<EmptyState title="No cases in this queue"/>}
      {cases.data?.items.map(item=><article className="work-card" key={item.id}><h3>{item.case_no} · {label(item.class)}</h3>
        <p>{item.reason}</p><span className="badge">{item.overdue?'Overdue':label(item.status)}</span> {item.owner&&<span>{item.owner}</span>}
      </article>)}
    </section><section><h2>Field tasks</h2>
      {tasks.data?.items.length===0&&<EmptyState title="No open field tasks"/>}
      {tasks.data?.items.map(item=><article className="work-card" key={item.id}><h3>{label(item.kind)}</h3><p>{item.maker??item.area} · {label(item.status)}</p></article>)}
    </section></div>}
  </SignInNeeded>;
}

export function StaffMakers() {
  return <MakerManagement/>;
}

interface ConfigItem extends Policy { value:unknown;updated_at:string }
export function ConfigDesk() {
  const session=useSession();
  const action=useAction();
  const allowed=session.data?.permissions?.includes('config.read');
  const data=useQuery({queryKey:['config'],queryFn:()=>api<{items:ConfigItem[]}>('/admin/config'),enabled:!!allowed});
  return <SignInNeeded session={session}>
    {session.data&&!allowed&&<StatusBanner tone="error">This page requires policy access.</StatusBanner>}
    <ErrorNotice error={data.error}/><Notices state={action}/>
    <div className="stack">{data.data?.items.map(item=><details className="work-card" key={item.key+'-'+item.updated_at}>
      <summary>{item.key} <PolicyBadge status={item.status}/></summary>
      <form className="form stack" onSubmit={event=>{
        event.preventDefault();const fields=new FormData(event.currentTarget);
        void action.run(async()=>{
          const status=String(fields.get('status'));
          const value=status==='UNSET'?null:JSON.parse(String(fields.get('value')));
          const reference=String(fields.get('decision')??'').trim();
          const {decode}=await import('../../lib/api');
          await decode(await fetch('/api/v1/admin/config/'+encodeURIComponent(item.key),{method:'PUT',headers:{
            'Content-Type':'application/json','X-CSRF-Token':session.data?.csrfToken??'','If-Match':item.updated_at},
            body:JSON.stringify({status,value,reason:String(fields.get('reason')),source_decision_entry:reference||undefined})}));
          action.setNotice('Policy updated.');await data.refetch();
        });
      }}>
        <span>Decision register · {item.source_decision}</span>
        <label>Status<select name="status" defaultValue={item.status}>{['UNSET','TEST_VALUE','APPROVED'].map(status=><option key={status}>{status}</option>)}</select></label>
        <label>Value as JSON<textarea name="value" defaultValue={JSON.stringify(item.value,null,2)}/></label>
        <label>Change reason<input name="reason" required minLength={4}/></label>
        <label>Decision reference for approval<input name="decision"/></label>
        <div><button className="button" disabled={action.busy||!session.data?.permissions?.includes('config.write')}>Save policy</button></div>
      </form>
    </details>)}</div>
  </SignInNeeded>;
}
interface ReviewItem {
  id:string;source?:string;title?:string;body?:string;report_reason?:string;report_details?:string;
  commission_no?:string;original_text?:string;original_language?:string;translated_text?:string;translated_language?:string;is_simulated?:boolean;
}
export function ReviewDesk({kind}:{kind:'moderation'|'translations'}) {
  const session=useSession();const action=useAction();
  const permission=kind==='moderation'?'moderation.act':'translations.review';
  const allowed=session.data?.permissions?.includes(permission);
  const endpoint=kind==='moderation'?'/staff/moderation':'/staff/translations/review';
  const data=useQuery({queryKey:['review',kind],queryFn:()=>api<{items:ReviewItem[]}>(endpoint),enabled:!!allowed});
  return <SignInNeeded session={session}>
    {session.data&&!allowed&&<StatusBanner tone="error">This page requires review access.</StatusBanner>}
    <ErrorNotice error={data.error}/><Notices state={action}/>
    {data.data?.items.length===0&&<EmptyState title="Nothing is awaiting review"/>}
    <div className="stack">{data.data?.items.map(item=><article className="work-card" key={item.id}>
      <h3>{item.title??item.commission_no??label(item.source??'Review item')} {item.is_simulated&&<SimulatedMarker/>}</h3>
      <p lang={item.original_language}>{item.body??item.original_text}</p>
      {item.translated_text&&<p lang={item.translated_language}>{item.translated_text}</p>}
      {item.report_reason&&<p>{label(item.report_reason)} · {item.report_details}</p>}
      <form className="form stack" onSubmit={event=>{
        event.preventDefault();const fields=new FormData(event.currentTarget);
        const value=String(fields.get('outcome'));const reason=String(fields.get('reason'));
        const payload=kind==='moderation'?{action:value,reason}:value==='reviewed_corrected'?{outcome:value,reason,corrected_text:String(fields.get('correction'))}:{outcome:value,reason};
        void action.run(async()=>{
          await api(kind==='moderation'?endpoint+'/'+item.id+'/act':'/staff/translations/'+item.id+'/review','POST',payload,session.data?.csrfToken);
          action.setNotice('Review recorded.');await data.refetch();
        });
      }}>
        <label>Outcome<select name="outcome">{(kind==='moderation'?['publish','hide','limit','request_clarification','restore','remove']:['reviewed_ok','reviewed_corrected'])
          .map(value=><option key={value} value={value}>{label(value)}</option>)}</select></label>
        {kind==='translations'&&<label>Corrected translation, if applicable<textarea name="correction" maxLength={4000}/></label>}
        <label>Reason<input name="reason" minLength={4} required/></label>
        <div><button className="button-secondary" disabled={action.busy}>Record review</button></div>
      </form>
    </article>)}</div>
  </SignInNeeded>;
}
