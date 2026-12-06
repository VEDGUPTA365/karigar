'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { useForm,useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { shipTo,type ListingCard } from '@karigar/shared';
import type { z } from 'zod';
import { useLocale } from 'next-intl';
import { EmptyState,ImmutableCard,SimulatedMarker,StatusBanner,Timeline } from '@karigar/ui';
import { api,formatMoney,label } from '../../lib/api';
import { ErrorNotice,Field,Notices,SignInNeeded,formValues,useAction,useSession } from './common';

type Shipping=z.infer<typeof shipTo>;
const checkoutRoutes={store_held:'/orders/store-held/reserve',maker_held:'/orders/maker-held/request',made_for_you:'/orders/made-for-you',commission:'/commissions'};
export function Checkout({listing}:{listing:ListingCard}) {
  const session=useSession();
  const action=useAction();
  const router=useRouter();
  const locale=useLocale();
  const form=useForm<Shipping>({resolver:zodResolver(shipTo),mode:'onBlur',defaultValues:{name:'',phone_e164:'',line1:'',line2:'',city:'',state:'',pincode:''}});
  const pin=useWatch({control:form.control,name:'pincode'});
  const place=useQuery({queryKey:['pincode',pin],queryFn:()=>api<{serviceable:boolean}>('/public/pincode/'+pin),enabled:/^[1-9][0-9]{5}$/.test(pin)});
  return <SignInNeeded session={session}><div className="detail-grid">
    <form className="form stack" noValidate onSubmit={event=>{
      const data=formValues(event);
      void form.handleSubmit(shipping=>action.run(async()=>{
        const choices=Object.fromEntries(Object.entries(data).filter(([key,value])=>key.startsWith('option:')&&value).map(([key,value])=>[key.slice(7),value]));
        const product={listing_id:listing.id,ship_to:shipping};
        const input=listing.listing_type==='made_for_you'?{...product,choices,quantity:1,
          ...(data.requested_date?{requested_date:data.requested_date}:{}),...(data.note?{note:data.note}:{})}:product;
        const result=await api<{order:{id:string}}>(checkoutRoutes[listing.listing_type],'POST',input,session.data?.csrfToken);
        router.push('/orders/'+result.order.id);
      }))(event);
    }}>
      {listing.options&&listing.options.length>0&&<fieldset>
        <legend>Make it yours</legend>
        {listing.options.map(group=><label key={group.code}>{group.label}<select name={'option:'+group.code} required={group.required} defaultValue="">
          <option value="">Choose an option</option>{group.values.map(item=><option key={item.code} value={item.code}>
            {item.label}{item.price_delta_paise?' ('+(item.price_delta_paise>0?'+':'')+formatMoney(item.price_delta_paise)+')':''}</option>)}</select></label>)}
      </fieldset>}
      {listing.listing_type==='made_for_you'&&<><Field name="requested_date" label="Requested date (optional)" type="date" required={false}/><label>Notes for the maker (optional)<textarea name="note" maxLength={1000}/></label></>}
      <fieldset className="stack"><legend>Delivery address</legend>
        <div className="fields"><label>Recipient name<input {...form.register('name')} autoComplete="name"/></label>
          <label>Mobile number with +91<input type="tel" {...form.register('phone_e164')} autoComplete="tel"/></label></div>
        <label>Address line 1<input {...form.register('line1')} autoComplete="address-line1"/></label>
        <label>Address line 2 (optional)<input {...form.register('line2')} autoComplete="address-line2"/></label>
        <div className="fields"><label>City<input {...form.register('city')} autoComplete="address-level2"/></label><label>State<input {...form.register('state')} autoComplete="address-level1"/></label></div>
        <label>Pincode<input {...form.register('pincode')} autoComplete="postal-code" inputMode="numeric" maxLength={6}/></label>
        {place.data&&<div role="status" className="muted">{place.data.serviceable?'Delivery is available.':'Delivery is unavailable at this pincode.'}</div>}
        {Object.keys(form.formState.errors).length>0&&<StatusBanner tone="error">
          {Object.entries(form.formState.errors).map(([key,error])=><div key={key}>{label(key)} · {error?.message}</div>)}
        </StatusBanner>}
      </fieldset>
      <div><button className="button" disabled={action.busy||place.data?.serviceable!==true}>{listing.listing_type==='store_held'?'Reserve piece':'Send to maker'}</button></div>
      <Notices state={action}/>
    </form>
    <aside><ImmutableCard title={listing.title}><p>{listing.custody_statement}</p><p className="money">{formatMoney(listing.price_paise,locale==='hi'?'hi-IN':'en-IN')}</p>
      {listing.listing_type!=='store_held'&&<p>Payment becomes available after the maker responds.</p>}</ImmutableCard></aside>
  </div></SignInNeeded>;
}

type Order={
  id:string;title:string;order_no:string;order_type:string;status:string;maker_name:string;custody_statement:string;is_simulated:boolean;
  price_paise:number;shipping_paise:number;buyer_total_paise:number;payment_due_at:string|null;response_due_at:string|null;
  spec_card:{quantity:number;choices:{group:string;label:string}[];making_days:number;requested_date:string|null;note:string|null};
  payment:{status:string;is_simulated:boolean}|null;allowedActions:string[];
  timeline:{at:string;kind:string;is_simulated:boolean}[];
};

const STATUS_LABEL:Record<string,string>={availability_pending:'Waiting for the maker to confirm availability',awaiting_maker_acceptance:'Waiting for the maker to accept',
  awaiting_payment:'Available · payment due',accepted_payment_due:'Accepted · payment due',in_production:'In production',reserved:'Reserved · payment due'};

export function OrderDetail({id}:{id:string}) {
  const session=useSession();
  const action=useAction();
  const route='/orders/'+id;
  const order=useQuery({queryKey:['order',id],queryFn:()=>api<{order:Order}>(route),enabled:!!session.data,refetchInterval:2200});
  const item=order.data?.order;
  const csrf=session.data?.csrfToken;
  async function change(path:string,body:unknown,message:string) {
    await api(route+path,'POST',body,csrf);
    action.setNotice(message);
    await order.refetch();
  }
  return <SignInNeeded session={session}>
    <Link href="/orders" className="crumb">← My orders</Link>
    {order.isPending&&<StatusBanner>Loading order…</StatusBanner>}
    <ErrorNotice error={order.error}/>
    {item&&<div className="detail-grid">
      <section className="stack"><h1>{item.title}</h1><p>{item.order_no} · {item.maker_name} {item.is_simulated&&<SimulatedMarker/>}</p>
        <StatusBanner tone={['paid','in_production','delivered'].includes(item.status)?'success':'pending'}>{STATUS_LABEL[item.status] ?? label(item.status)}</StatusBanner>
        {(item.payment_due_at || item.response_due_at)&&<p className="muted">
          {item.allowedActions.includes('pay')&&item.payment_due_at?'Payment due '+new Date(item.payment_due_at).toLocaleString():
          ['availability_pending','awaiting_maker_acceptance'].includes(item.status)&&item.response_due_at?'Maker response due '+new Date(item.response_due_at).toLocaleString():''}</p>}
        {item.payment&&<p>Payment · {label(item.payment.status)} {item.payment.is_simulated&&<SimulatedMarker/>}</p>}
        <div className="actions">
          {item.allowedActions.includes('pay')&&<button className="button" disabled={action.busy} onClick={()=>void action.run(()=>change('/pay',{method:'simulated_upi'},'Simulated payment requested. Open the simulation controller as an administrator to complete this payment.'))}>Start simulated payment</button>}
          {item.allowedActions.includes('cancel')&&<button className="button-secondary" disabled={action.busy} onClick={()=>{
            if(window.confirm('Cancel this request?'))void action.run(()=>change('/cancel',{},'Request cancelled.'));
          }}>Cancel request</button>}
        </div>
        {item.timeline.length>0&&<section><h2>Custody timeline</h2><Timeline events={item.timeline.map(event=>({at:event.at,label:label(event.kind),simulated:event.is_simulated}))}/></section>}
        {item.allowedActions.includes('help')&&<form className="form stack" onSubmit={event=>{
          event.preventDefault();const values=formValues(event);void action.run(()=>change('/help',values,'Your help request was opened.'));
        }}><h2>Get help</h2><label>Reason<select name="class"><option value="general_enquiry">General enquiry</option><option value="pickup_delivery">Pickup or delivery</option><option value="damage">Report damage</option></select></label>
          <label>Tell us what happened<textarea name="reason" required minLength={4} maxLength={2500}/></label>
          <div><button className="button-secondary" disabled={action.busy}>Open help case</button></div></form>}
        <Notices state={action}/>
      </section>
      <aside><ImmutableCard title="Order terms">
        <p>{item.custody_statement}</p><dl className="line-items"><div><dt>Piece price</dt><dd>{formatMoney(item.price_paise)}</dd></div>
        <div><dt>Delivery</dt><dd>{formatMoney(item.shipping_paise)}</dd></div>
        {item.buyer_total_paise!==item.price_paise+item.shipping_paise&&<div><dt>Charges</dt><dd>{formatMoney(item.buyer_total_paise-item.price_paise-item.shipping_paise)}</dd></div>}
        <div><dt>Total</dt><dd><strong>{formatMoney(item.buyer_total_paise)}</strong></dd></div></dl>
        {item.order_type==='made_for_you'&&<><h3 className="section-space">Specification</h3><dl className="line-items">
          {item.spec_card.choices.map(choice=><div key={choice.group}><dt>{label(choice.group)}</dt><dd>{choice.label}</dd></div>)}
          <div><dt>Quantity</dt><dd>{item.spec_card.quantity}</dd></div>
          {!!item.spec_card.making_days&&<div><dt>Estimated making time</dt><dd>{item.spec_card.making_days} days</dd></div>}
          {item.spec_card.requested_date&&<div><dt>Requested date</dt><dd>{item.spec_card.requested_date}</dd></div>}
          {item.spec_card.note&&<div><dt>Notes</dt><dd>{item.spec_card.note}</dd></div>}
        </dl></>}
      </ImmutableCard></aside>
    </div>}
  </SignInNeeded>;
}

export function BuyerOrders() {
  const session=useSession();
  const active=!!session.data;
  const orders=useQuery({queryKey:['orders'],queryFn:()=>api<{items:Order[]}>('/orders'),enabled:active});
  const commissions=useQuery({queryKey:['commissions'],queryFn:()=>api<{items:{id:string;commission_no:string;maker_name:string;status:string;is_simulated:boolean}[]}>('/commissions'),enabled:active});
  return <SignInNeeded session={session}>
    <ErrorNotice error={orders.error}/><ErrorNotice error={commissions.error}/>
    {orders.data?.items.length===0&&<EmptyState title="No orders yet"><Link className="text-link" href="/shop">Browse pieces</Link></EmptyState>}
    <div className="stack">{orders.data?.items.map(order=><article className="work-card" key={order.id}>
      <Link className="text-link" href={'/orders/'+order.id}>{order.title} · {order.order_no}</Link>
      <p>{STATUS_LABEL[order.status] ?? label(order.status)} {order.is_simulated&&<SimulatedMarker/>}</p>
    </article>)}</div>
    <section className="section-space"><h2>Commissions</h2>
      {commissions.data?.items.length===0&&<EmptyState title="No commissions yet"/>}
      {commissions.data?.items.map(item=><article className="work-card" key={item.id}><Link className="text-link" href={'/commissions/'+item.id}>{item.maker_name} · {item.commission_no}</Link>
        <p>{label(item.status)} {item.is_simulated&&<SimulatedMarker/>}</p></article>)}</section>
  </SignInNeeded>;
}
