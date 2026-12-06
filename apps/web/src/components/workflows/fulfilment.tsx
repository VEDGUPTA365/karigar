'use client';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EmptyState } from '@karigar/ui';
import { api,decode,label } from '../../lib/api';
import { ErrorNotice,Field,Notices,SignInNeeded,formValues,useAction,useSession } from './common';

export function CustodyRecorder({pieceId,orderId,csrf,onSaved,kinds=['received_into_custody','condition_checked','packed','handed_to_carrier','delivered_to_buyer','delivery_failed','damage_found']}:{
  pieceId:string;orderId?:string;csrf:string;onSaved:()=>Promise<unknown>;kinds?:string[];
}) {
  const action=useAction(),[kind,setKind]=useState(kinds[0]);
  return <details><summary>Record custody or delivery evidence</summary><form className="form stack section-space" onSubmit={event=>{
    event.preventDefault();const form=event.currentTarget,v=formValues(event),photo=(form.elements.namedItem('photo') as HTMLInputElement).files?.[0];
    void action.run(async()=>{
      const evidence:string[]=[];
      if(photo) {const body=new FormData();body.set('file',photo);const r=await decode<{media_id:string}>(await fetch('/api/v1/staff/pieces/'+pieceId+'/evidence',{method:'POST',body,headers:{'X-CSRF-Token':csrf}}));evidence.push(r.media_id);}
      await api('/staff/custody','POST',{piece_id:pieceId,order_id:orderId,kind,condition:v.condition,notes:v.notes||undefined,evidence_media_ids:evidence},csrf);
      action.setNotice('Evidence and custody event saved.');await onSaved();
    });
  }}><label>Custody event<select value={kind} onChange={e=>setKind(e.target.value)}>{kinds.map(x=><option key={x} value={x}>{label(x)}</option>)}</select></label>
    <label>Condition<select name="condition"><option value="ok">Good</option><option value="minor_issue">Minor issue</option><option value="damaged">Damaged</option></select></label>
    <label>Photo evidence<input name="photo" type="file" accept="image/jpeg,image/png,image/webp" required={['received_into_custody','packed','handed_to_carrier','delivered_to_buyer'].includes(kind)}/></label>
    <Field name="notes" label="Notes" required={false}/><div><button className="button-secondary" disabled={action.busy}>Record custody event</button></div><Notices state={action}/>
  </form></details>;
}

export function FulfilmentWorkspace() {
  const session=useSession(),action=useAction();
  const active=!!session.data?.permissions.includes('custody.record');
  const orders=useQuery({queryKey:['fulfilment-orders'],queryFn:()=>api<{items:{id:string;order_no:string;title:string;status:string;piece_id:string;maker_name:string;ship_to:{name:string;line1:string;city:string;pincode:string}}[]}>('/staff/operations/orders'),enabled:active});
  const commissions=useQuery({queryKey:['fulfilment-commissions'],queryFn:()=>api<{items:{id:string;commission_no:string;status:string;maker_name:string}[]}>('/staff/operations/commissions'),enabled:active});
  return <SignInNeeded session={session}><ErrorNotice error={orders.error??commissions.error}/><Notices state={action}/><div className="stack"><h2>Orders</h2>
    {orders.data?.items.length===0&&<EmptyState title="No orders yet"/>}
    {orders.data?.items.map(o=><article key={o.id} className="work-card stack"><h3>{o.order_no} · {o.title}</h3><p>{o.maker_name} · {label(o.status)}</p>
      <p>{o.ship_to.name}, {o.ship_to.line1}, {o.ship_to.city} {o.ship_to.pincode}</p>
      {['paid','preparing','in_production','ready_to_ship','packed','shipped','exception'].includes(o.status)&&<CustodyRecorder key={o.status} pieceId={o.piece_id} orderId={o.id} csrf={session.data?.csrfToken??''} onSaved={()=>orders.refetch()}
        kinds={o.status==='packed'?['handed_to_carrier','damage_found']:o.status==='shipped'?['delivered_to_buyer','delivery_failed','damage_found']:['paid','preparing','in_production','ready_to_ship'].includes(o.status)?['packed','condition_checked','damage_found']:['delivery_failed','delivered_to_buyer']}/>}
    </article>)}
    <h2>Commissions</h2>{commissions.data?.items.map(c=><article className="work-card stack" key={c.id}><h3>{c.commission_no}</h3><p>{c.maker_name} · {label(c.status)}</p>
      {['ready','dispatched'].includes(c.status)&&<form className="form stack" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(async()=>{
        await api('/staff/operations/commissions/'+c.id+'/fulfilment','POST',{status:c.status==='ready'?'dispatched':'delivered',note:v.note},session.data?.csrfToken);await commissions.refetch();action.setNotice('Commission fulfilment updated.');
      });}}><Field name="note" label={c.status==='ready'?'Carrier and tracking reference':'Delivery confirmation'} minLength={4}/><button className="button-secondary" disabled={action.busy}>{c.status==='ready'?'Record dispatch':'Confirm delivery'}</button></form>}
    </article>)}
  </div></SignInNeeded>;
}
