'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EmptyState,StatusBanner } from '@karigar/ui';
import { api,decode,formatMoney,label } from '../../lib/api';
import { ErrorNotice,Field,Notices,SignInNeeded,formValues,useAction,useSession } from './common';
import { Catalogue } from './catalogue';

type Area={id:string;name:string};
type Maker={id:string;display_name:string;story_status:string;selling_status:string;primary_language:string;area:string;version:number};
type MakerDetail=Maker&{phone_e164:string;address_line:string;story_consent:boolean;selling_consent:boolean;assigned_coordinator_id:string|null};
type StaffUser={id:string;display_name:string;email:string;status:string;staff_role:string;deactivated_at:string|null};

export function MakerManagement() {
  const session=useSession(),action=useAction();
  const [selected,setSelected]=useState<string|null>(null);
  const [localLink,setLocalLink]=useState('');
  const allowed=session.data?.permissions.includes('maker.onboard');
  const makers=useQuery({queryKey:['staff-makers'],queryFn:()=>api<{items:Maker[]}>('/staff/makers'),enabled:!!allowed});
  const areas=useQuery({queryKey:['staff-areas'],queryFn:()=>api<{items:Area[]}>('/staff/areas'),enabled:!!allowed});
  return <SignInNeeded session={session}>
    {!allowed&&<StatusBanner>Maker operations require a staff account with maker access.</StatusBanner>}
    <ErrorNotice error={makers.error}/><Notices state={action}/>
    {localLink&&<StatusBanner tone="success"><p>Invitation created. Open this link in the maker’s browser profile.</p><a href={localLink} className="text-link">Open local maker access</a></StatusBanner>}
    {allowed&&<div className="stack">
      <details className="work-card"><summary>Add a maker</summary><form className="form stack section-space" onSubmit={event=>{
        event.preventDefault();const form=event.currentTarget,v=formValues(event);
        void action.run(async()=>{
          const result=await api<{maker:{id:string}}>('/staff/makers','POST',{display_name:v.display_name,phone_e164:v.phone_e164,area_id:v.area_id,
            primary_language:v.primary_language,address_line:v.address_line||undefined,device_capability:v.device_capability,channel_pref:v.channel_pref,
            wishes_to_sell:v.wishes_to_sell==='on',wishes_story:v.wishes_story==='on',accepts_commissions:v.accepts_commissions==='on',commission_open_limit:Number(v.commission_open_limit)},session.data?.csrfToken);
          form.reset();setSelected(result.maker.id);await makers.refetch();action.setNotice('Maker saved. Invite the maker to Studio to record their consent.');
        });
      }}>
        <div className="fields"><Field name="display_name" label="Maker name"/><Field name="phone_e164" label="Mobile number with +91" type="tel"/></div>
        <Field name="address_line" label="Workshop address" required={false}/>
        <div className="fields"><label>Pilot area<select name="area_id" required>{areas.data?.items.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
          <label>Language<select name="primary_language"><option value="hi">Hindi</option><option value="en">English</option></select></label>
          <label>Device<select name="device_capability">{['smartphone_own','smartphone_shared','feature_phone','none'].map(x=><option key={x} value={x}>{label(x)}</option>)}</select></label>
          <label>Communication<select name="channel_pref">{['studio','mixed','written','voice'].map(x=><option key={x}>{x}</option>)}</select></label></div>
        <label><input name="wishes_story" type="checkbox" defaultChecked/> Maker wants a public profile</label>
        <label><input name="wishes_to_sell" type="checkbox" defaultChecked/> Maker wishes to sell</label>
        <label><input name="accepts_commissions" type="checkbox" defaultChecked/> Accept custom commissions</label>
        <Field name="commission_open_limit" label="Maximum active commissions" type="number" defaultValue="3"/>
        <div><button className="button" disabled={action.busy}>Save maker</button></div>
      </form></details>
      {!makers.data?.items.length&&<EmptyState title="No makers in this area"/>}
      <div className="card-grid">{makers.data?.items.map(m=><article className="work-card stack" key={m.id}>
        <h2>{m.display_name}</h2><p>{m.area}</p><p>{label(m.story_status)} · {label(m.selling_status)}</p>
        <div className="actions"><button className="button" onClick={()=>setSelected(selected===m.id?null:m.id)}>Manage maker</button>
          {['studio-invite','tokens'].map(kind=><button className="button-secondary" key={kind} disabled={action.busy} onClick={()=>void action.run(async()=>{
            const r=await api<{local_link?:string}>('/staff/makers/'+m.id+'/'+kind,'POST',kind==='tokens'?{tier:2,purpose:'simple_view'}:{},session.data?.csrfToken);
            setLocalLink(r.local_link??'');action.setNotice('Access message saved in the simulation outbox.');
          })}>{kind==='studio-invite'?'Send Studio invite':'Send Simple View link'}</button>)}</div>
      </article>)}</div>
      {selected&&<MakerEditor key={selected} id={selected} csrf={session.data?.csrfToken??''} admin={session.data?.roles.includes('admin')??false} refresh={()=>makers.refetch()}/>}
    </div>}
  </SignInNeeded>;
}

function MakerEditor({id,csrf,admin,refresh}:{id:string;csrf:string;admin:boolean;refresh:()=>Promise<unknown>}) {
  const action=useAction();
  const data=useQuery({queryKey:['maker-workspace',id],queryFn:()=>api<{maker:MakerDetail;stores:{id:string;name:string}[]}>('/staff/makers/'+id+'/workspace')});
  const staff=useQuery({queryKey:['staff-accounts'],queryFn:()=>api<{items:StaffUser[]}>('/admin/staff'),enabled:admin});
  const maker=data.data?.maker;
  return <section className="work-card stack section-space">
    <ErrorNotice error={data.error}/><Notices state={action}/>
    {maker&&<><h2>{maker.display_name}</h2><p>{maker.phone_e164} · {maker.address_line}</p>
      <p>Story consent: {maker.story_consent?'Recorded':'Pending'} · Selling consent: {maker.selling_consent?'Recorded':'Pending'}</p>
      <form className="form stack" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(async()=>{
        await api('/staff/makers/'+id+'/status','POST',{story_status:v.story_status,selling_status:v.selling_status},csrf);
        action.setNotice('Maker status updated.');await data.refetch();await refresh();
      });}}>
        <div className="fields"><label>Story status<select name="story_status" defaultValue={maker.story_status}>{['unconfirmed','confirmed','withdrawn'].map(x=><option key={x} value={x}>{label(x)}</option>)}</select></label>
          <label>Selling status<select name="selling_status" defaultValue={maker.selling_status}>{['not_selling','onboarding','official_partner','paused','exited'].map(x=><option key={x} value={x}>{label(x)}</option>)}</select></label></div>
        <p className="muted">A public profile and official partner status each require the maker’s separate consent.</p>
        <div><button className="button" disabled={action.busy}>Save status</button></div>
      </form>
      {admin&&<form className="form stack" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(async()=>{
        await api('/staff/makers/'+id+'/coordinator','PUT',{coordinator_id:v.coordinator_id||null},csrf);action.setNotice('Coordinator assigned.');await data.refetch();
      });}}><label>Local coordinator<select name="coordinator_id" defaultValue={maker.assigned_coordinator_id??''}><option value="">Unassigned</option>
        {staff.data?.items.filter(u=>u.staff_role==='coordinator'&&!u.deactivated_at).map(u=><option key={u.id} value={u.id}>{u.display_name}</option>)}</select></label>
        <div><button className="button-secondary" disabled={action.busy}>Assign coordinator</button></div></form>}
      <details><summary>Record assisted maker consent</summary><form className="form stack section-space" onSubmit={event=>{
        event.preventDefault();const form=event.currentTarget,v=formValues(event),file=(form.elements.namedItem('recording') as HTMLInputElement).files?.[0];
        void action.run(async()=>{if(!file)throw new Error('Choose the maker’s consent recording.');const body=new FormData();body.set('file',file);
          const recording=await decode<{media_id:string}>(await fetch('/api/v1/staff/makers/'+id+'/approval-recording',{method:'POST',body,headers:{'X-CSRF-Token':csrf}}));
          await api('/staff/makers/'+id+'/approvals','POST',{subject_type:v.subject_type,subject_id:id,subject_version:Number(v.version),language:maker.primary_language,
            statement_text:v.statement_text,recording_ref:recording.media_id,consent_to_recording:true},csrf);
          action.setNotice('Consent recording saved.');await data.refetch();
        });
      }}><label>Consent type<select name="subject_type"><option value="maker_story">Publish maker story</option><option value="maker_selling">Sell maker work</option></select></label>
        <Field name="version" label="Consent version" type="number" defaultValue="1"/><label>Maker’s statement<textarea name="statement_text" required minLength={5}/></label>
        <label>Audio recording<input name="recording" type="file" accept="audio/*" required/></label>
        <label><input type="checkbox" required/> The maker agreed to this recording and the statement above</label><div><button className="button-secondary" disabled={action.busy}>Record approval</button></div>
      </form></details>
      <Catalogue csrf={csrf} makerId={id} stores={data.data?.stores??[]}/>
    </>}
  </section>;
}

export function StaffAccounts() {
  const session=useSession(),action=useAction();
  const allowed=session.data?.permissions.includes('staff.manage');
  const users=useQuery({queryKey:['staff-accounts'],queryFn:()=>api<{items:StaffUser[]}>('/admin/staff'),enabled:!!allowed});
  const areas=useQuery({queryKey:['staff-areas'],queryFn:()=>api<{items:Area[]}>('/staff/areas'),enabled:!!allowed});
  return <SignInNeeded session={session}>
    {!allowed&&<StatusBanner>Staff account management requires an administrator.</StatusBanner>}<ErrorNotice error={users.error}/><Notices state={action}/>
    {allowed&&<div className="stack"><form className="form stack work-card" onSubmit={event=>{event.preventDefault();const form=event.currentTarget,v=formValues(event);
      void action.run(async()=>{
        await api('/admin/staff','POST',{display_name:v.display_name,email:v.email,password:v.password,phone_e164:v.phone_e164,preferred_language:v.preferred_language,
          staff_role:v.staff_role,area_ids:v.area_id?[v.area_id]:[]},session.data?.csrfToken);
        form.reset();await users.refetch();action.setNotice('Staff account created. They can sign in immediately.');
      });
    }}><h2>Add a staff member</h2><div className="fields"><Field name="display_name" label="Name"/><Field name="email" label="Email" type="email"/>
      <Field name="phone_e164" label="Mobile number with +91"/><Field name="password" label="Initial password" type="password" minLength={10}/></div>
      <div className="fields"><label>Role<select name="staff_role"><option value="coordinator">Local coordinator</option><option value="admin">Administrator</option></select></label>
        <label>Assigned area<select name="area_id">{areas.data?.items.map(a=><option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
        <label>Language<select name="preferred_language"><option value="en">English</option><option value="hi">Hindi</option></select></label></div>
      <div><button className="button" disabled={action.busy}>Create staff account</button></div></form>
      <div className="card-grid">{users.data?.items.map(u=><article key={u.id} className="work-card stack"><h2>{u.display_name}</h2><p>{u.email}</p><p>{label(u.staff_role)} · {u.deactivated_at?'Deactivated':'Active'}</p>
        {!u.deactivated_at&&u.id!==session.data?.user.id&&<form onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(async()=>{
          await api('/admin/staff/'+u.id,'PUT',{status:'deactivated',reason:v.reason},session.data?.csrfToken);await users.refetch();
        });}} className="stack"><Field name="reason" label="Reason for deactivation" minLength={4}/><button className="button-secondary" disabled={action.busy}>Deactivate account</button></form>}
      </article>)}</div></div>}
  </SignInNeeded>;
}

type Case={id:string;case_no:string;status:string;reason:string;owner_id:string|null;next_action:string|null;resolution:string|null;version:number};
export function CaseWorkspace({id}:{id?:string}) {
  const session=useSession(),action=useAction();
  const allowed=session.data?.permissions.includes('cases.manage');
  const cases=useQuery({queryKey:['staff-cases'],queryFn:()=>api<{items:Case[]}>('/staff/cases'),enabled:!!allowed&&!id});
  const item=useQuery({queryKey:['staff-case',id],queryFn:()=>api<{case:Case;notes:{id:string;body:string;author:string;visibility:string}[];owners:{id:string;display_name:string}[]}>('/staff/cases/'+id),enabled:!!allowed&&!!id});
  async function change(path:string,body:unknown) {await api('/staff/cases/'+id+path,'POST',body,session.data?.csrfToken);await item.refetch();action.setNotice('Case updated.');}
  const c=item.data?.case;
  return <SignInNeeded session={session}><ErrorNotice error={cases.error??item.error}/><Notices state={action}/>
    {!id&&<div className="stack">{cases.data?.items.map(c=><article key={c.id} className="work-card"><Link className="text-link" href={'/'+(session.data?.roles.includes('admin')?'admin':'coordinator')+'/cases/'+c.id}>{c.case_no}</Link><p>{c.reason}</p><p>{label(c.status)}</p></article>)}{cases.data?.items.length===0&&<EmptyState title="No cases"/>}</div>}
    {c&&<div className="detail-grid"><section className="stack"><h2>{c.case_no}</h2><p>{c.reason}</p><p>{label(c.status)}</p>{c.resolution&&<StatusBanner tone="success">{c.resolution}</StatusBanner>}
      {item.data?.notes.map(n=><article key={n.id} className="work-card"><p>{n.body}</p><small>{n.author} · {label(n.visibility)}</small></article>)}
      {!['resolved','closed'].includes(c.status)&&<form className="form stack" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(()=>change('/events',{event:'note',body:v.body,visibility:v.visibility}));}}>
        <label>Case note<textarea name="body" required/></label><label>Visibility<select name="visibility"><option value="internal">Staff only</option><option value="buyer_visible">Buyer visible</option></select></label><button className="button-secondary" disabled={action.busy}>Add note</button></form>}
    </section><aside className="stack">{!['resolved','closed'].includes(c.status)&&<>
      <form className="form stack" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(()=>change('/events',{event:'assign',owner_id:v.owner_id,next_action:v.next_action,due_at:v.due_at?new Date(v.due_at).toISOString():undefined}));}}>
        <h2>Assign next action</h2><label>Owner<select name="owner_id" defaultValue={c.owner_id??''} required><option value="">Choose a staff member</option>{item.data?.owners.map(o=><option key={o.id} value={o.id}>{o.display_name}</option>)}</select></label>
        <Field name="next_action" label="Next action" minLength={3} defaultValue={c.next_action??''}/><Field name="due_at" label="Due at (optional)" type="datetime-local" required={false}/><button className="button" disabled={action.busy}>Save owner and action</button>
      </form><form className="form stack" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(()=>change('/resolve',{resolution:v.resolution}));}}><label>Resolution<textarea name="resolution" required minLength={4}/></label><button className="button-secondary" disabled={action.busy||!c.owner_id}>Resolve case</button></form>
    </>}</aside></div>}
  </SignInNeeded>;
}

export function TasksWorkspace() {
  const session=useSession(),action=useAction();
  const data=useQuery({queryKey:['staff-tasks'],queryFn:()=>api<{items:{id:string;kind:string;status:string;maker:string;area:string}[]}>('/staff/tasks'),enabled:!!session.data?.permissions.includes('cases.manage')});
  return <SignInNeeded session={session}><ErrorNotice error={data.error}/><Notices state={action}/><div className="card-grid">{data.data?.items.map(t=><article key={t.id} className="work-card stack"><h2>{label(t.kind)}</h2><p>{t.maker} · {t.area}</p><p>{label(t.status)}</p>
    <form className="form stack" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(async()=>{
      await api('/staff/tasks/'+t.id,'PUT',{status:v.status,note:v.note},session.data?.csrfToken);await data.refetch();action.setNotice('Task updated.');
    });}}><label>Update status<select name="status">{['in_progress','done','failed_attempt','cancelled'].map(x=><option key={x} value={x}>{label(x)}</option>)}</select></label><Field name="note" label="Visit note" minLength={4}/><button className="button-secondary" disabled={action.busy}>Save task update</button></form>
  </article>)}</div>{data.data?.items.length===0&&<EmptyState title="No open tasks"/>}</SignInNeeded>;
}

export function AuditWorkspace() {
  const session=useSession();
  const data=useQuery({queryKey:['audit'],queryFn:()=>api<{items:{id:number;action:string;actor_type:string;entity_type:string;occurred_at:string;reason:string|null}[]}>('/admin/audit'),enabled:!!session.data?.permissions.includes('audit.read')});
  return <SignInNeeded session={session}><ErrorNotice error={data.error}/><div className="table-wrap"><table><thead><tr><th>When</th><th>Action</th><th>Actor</th><th>Record</th><th>Reason</th></tr></thead><tbody>{data.data?.items.map(r=><tr key={r.id}><td>{new Date(r.occurred_at).toLocaleString()}</td><td>{r.action}</td><td>{r.actor_type}</td><td>{r.entity_type}</td><td>{r.reason}</td></tr>)}</tbody></table></div></SignInNeeded>;
}

export function FinanceWorkspace() {
  const session=useSession();
  const data=useQuery({queryKey:['finance'],queryFn:()=>api<{payments:{id:string;reference:string;subject_type:string;amount_paise:number;status:string;is_simulated:boolean}[];
    ledger:{id:number;account:string;direction:string;amount_paise:number;is_simulated:boolean}[]}>('/admin/finance'),enabled:!!session.data?.roles.includes('admin')});
  return <SignInNeeded session={session}><ErrorNotice error={data.error}/><section className="stack"><h2>Payments</h2><p>Prototype payments and ledger entries are labelled simulated.</p><Link className="button-secondary" href="/admin/simulation">Open payment simulator</Link>
    <div className="table-wrap"><table><thead><tr><th>Reference</th><th>Type</th><th>Amount</th><th>Status</th><th>Mode</th></tr></thead><tbody>{data.data?.payments.map(p=><tr key={p.id}><td>{p.reference}</td><td>{label(p.subject_type)}</td><td>{formatMoney(p.amount_paise)}</td><td>{label(p.status)}</td><td>{p.is_simulated?'Simulated':'Live'}</td></tr>)}</tbody></table></div>
    <h2>Ledger</h2><div className="table-wrap"><table><thead><tr><th>Account</th><th>Direction</th><th>Amount</th><th>Mode</th></tr></thead><tbody>{data.data?.ledger.map(e=><tr key={e.id}><td>{label(e.account)}</td><td>{e.direction}</td><td>{formatMoney(e.amount_paise)}</td><td>{e.is_simulated?'Simulated':'Live'}</td></tr>)}</tbody></table></div>
  </section></SignInNeeded>;
}
