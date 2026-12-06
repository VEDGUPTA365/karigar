'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { EmptyState } from '@karigar/ui';
import { api,decode,formatMoney,label } from '../../lib/api';
import { ErrorNotice,Field,Notices,formValues,useAction,useSession } from './common';
import { CustodyRecorder } from './fulfilment';

type OptionValue={code:string;label_en:string;price_delta_paise:number;maker_payout_delta_paise:number;making_days_delta:number};
type Group={code:string;label_en:string;required:boolean;values:OptionValue[]};
type Rule={type:'incompatible'|'requires';from_group:string;from_value:string;to_group:string;to_value:string;message?:string};
type Listing={id:string;piece_id:string;listing_type:string;title:string;description:string;status:string;version_no:number;price_paise:number;maker_payout_paise:number;
  maker_approved:boolean;language:string;making_days:number|null;materials_text:string|null;dimensions_text:string|null;packing_by:string;store_point_id:string|null;
  options?:{groups:Group[];rules:Rule[]}};

export function Catalogue({csrf,makerId,stores=[]}:{csrf:string;makerId?:string;stores?:{id:string;name:string}[]}) {
  const action=useAction(),session=useSession();
  const [editor,setEditor]=useState<Listing|'new'|null>(null);
  const endpoint=makerId?'/staff/makers/'+makerId+'/listings':'/studio/listings';
  const query=useQuery({queryKey:['catalogue',makerId??'studio'],queryFn:()=>api<{items:Listing[]}>(endpoint),refetchInterval:6000});
  const canPublish=makerId&&session.data?.permissions.includes('catalogue.publish');
  return <section className="stack section-space"><div className="actions"><h2>Product catalogue</h2><button className="button" onClick={()=>setEditor(editor==='new'?null:'new')}>Add a product</button></div>
    <ErrorNotice error={query.error}/><Notices state={action}/>
    {editor&&<ListingEditor key={editor==='new'?'new':editor.id} item={editor==='new'?undefined:editor} stores={stores} csrf={csrf} endpoint={endpoint} onSaved={async()=>{setEditor(null);await query.refetch();}}/>}
    {query.data?.items.length===0&&<EmptyState title="No products yet"/>}
    <div className="stack">{query.data?.items.map(item=><article key={item.id} className="work-card stack">
      <h3>{item.title}</h3><p>{label(item.listing_type)} · {label(item.status)} · Version {item.version_no}</p><p>{item.description}</p>
      <p>Buyer price: {formatMoney(item.price_paise)} · Maker payout: {formatMoney(item.maker_payout_paise)}</p>
      <p>Maker approval: {item.maker_approved?'Recorded for this version':'Pending'}</p>
      <div className="actions">{!['sold','withdrawn'].includes(item.status)&&<button className="button-secondary" onClick={()=>setEditor(item)}>Draft a new version</button>}
        {item.status==='published'&&<Link className="text-link" href={'/pieces/'+item.id}>View in shop</Link>}
        {canPublish&&!['sold','withdrawn'].includes(item.status)&&<form className="actions" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(async()=>{
          await api('/staff/listings/'+item.id+'/review','POST',{decision:v.decision,reason:v.reason},csrf);await query.refetch();action.setNotice('Publication status saved.');
        });}}><select name="decision" aria-label="Publication decision"><option value="publish">Publish approved version</option><option value="pause">Pause listing</option></select>
          <input aria-label="Publication reason" name="reason" placeholder="Reason" required minLength={4}/><button className="button" disabled={action.busy}>Save review</button></form>}
      </div>
      {!makerId&&!item.maker_approved&&<form className="stack" onSubmit={event=>{event.preventDefault();void action.run(async()=>{
        await api('/studio/listings/'+item.id+'/approve','POST',{version:item.version_no,acknowledge:true},csrf);await query.refetch();action.setNotice('Your approval is recorded. Karigar can now review and publish this version.');
      });}}><label><input type="checkbox" required/> I approve version {item.version_no}, including the description, price, options, and my payout shown above.</label><div><button className="button-secondary" disabled={action.busy}>Approve listing version {item.version_no}</button></div></form>}
      <ProductPhotos id={item.id} csrf={csrf} staff={!!makerId}/>
      {makerId&&item.listing_type==='store_held'&&<CustodyRecorder pieceId={item.piece_id} csrf={csrf} onSaved={()=>query.refetch()} kinds={['received_into_custody','condition_checked','damage_found']}/>}
    </article>)}</div>
  </section>;
}

function ListingEditor({item,csrf,endpoint,stores,onSaved}:{item?:Listing;csrf:string;endpoint:string;stores:{id:string;name:string}[];onSaved:()=>Promise<void>}) {
  const action=useAction();
  const [kind,setKind]=useState(item?.listing_type??'maker_held');
  const [groups,setGroups]=useState<Group[]>(item?.options?.groups??[]);
  const [rules,setRules]=useState<Rule[]>(item?.options?.rules??[]);
  function group(index:number,value:Partial<Group>) {setGroups(g=>g.map((x,i)=>i===index?{...x,...value}:x));}
  function option(gi:number,vi:number,value:Partial<OptionValue>) {setGroups(g=>g.map((x,i)=>i===gi?{...x,values:x.values.map((v,j)=>j===vi?{...v,...value}:v)}:x));}
  const allValues=groups.flatMap(g=>g.values.map(v=>({key:g.code+'|'+v.code,label:g.label_en+': '+v.label_en})));
  return <form className="form stack work-card" onSubmit={event=>{event.preventDefault();const v=formValues(event);void action.run(async()=>{
    await api(endpoint+(item?'/'+item.id+'/versions':''),'POST',{listing_type:kind,title:v.title,description:v.description,language:v.language,
      price_paise:Math.round(Number(v.price)*100),maker_payout_paise:Math.round(Number(v.payout)*100),packing_by:v.packing_by,policy_text_version:'prototype-v1',
      materials_text:v.materials||undefined,dimensions_text:v.dimensions||undefined,making_days:v.making_days?Number(v.making_days):undefined,
      store_point_id:kind==='store_held'?v.store_point_id:undefined,options:kind==='made_for_you'&&groups.length?{groups,rules}:undefined},csrf);
    await onSaved();
  });}}>
    <h3>{item?'Draft the next version':'Add a product'}</h3>
    <div className="fields"><label>Product type<select value={kind} onChange={e=>setKind(e.target.value)} disabled={!!item}>
      <option value="maker_held">Finished piece with the maker</option><option value="made_for_you">Made for you design</option>
      {stores.length>0&&<option value="store_held">Finished piece at Karigar store</option>}
    </select></label><label>Language<select name="language" defaultValue={item?.language??'en'}><option value="en">English</option><option value="hi">Hindi</option></select></label></div>
    <Field name="title" label="Title" defaultValue={item?.title} maxLength={300}/><label>Description<textarea name="description" defaultValue={item?.description} minLength={10} maxLength={4000} required/></label>
    <div className="fields"><label>Buyer price (₹)<input name="price" type="number" required min="0.01" step="0.01" defaultValue={item?item.price_paise/100:undefined}/></label>
      <label>Maker payout (₹)<input name="payout" type="number" required min="0" step="0.01" defaultValue={item?item.maker_payout_paise/100:undefined}/></label>
      <Field name="materials" label="Materials" required={false} defaultValue={item?.materials_text??''}/><Field name="dimensions" label="Dimensions" required={false} defaultValue={item?.dimensions_text??''}/>
      <Field name="making_days" label="Making time in days" type="number" required={kind==='made_for_you'} defaultValue={String(item?.making_days??14)}/>
      <label>Packing by<select name="packing_by" defaultValue={item?.packing_by??'maker'}><option value="maker">Maker</option><option value="karigar">Karigar</option></select></label></div>
    {kind==='store_held'&&<label>Karigar store<select name="store_point_id" defaultValue={item?.store_point_id??''} required>{stores.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
    {kind==='made_for_you'&&<section className="stack"><h3>Buyer options</h3>
      {groups.map((g,gi)=><fieldset className="stack" key={gi}><legend>Option group {gi+1}</legend><div className="fields">
        <label>Group name<input value={g.label_en} onChange={e=>group(gi,{label_en:e.target.value})} required/></label>
        <label>Group code<input value={g.code} pattern="[a-z][a-z0-9_-]*" onChange={e=>group(gi,{code:e.target.value})} required/></label></div>
        <label><input type="checkbox" checked={g.required} onChange={e=>group(gi,{required:e.target.checked})}/> Required choice</label>
        {g.values.map((v,vi)=><div className="work-card stack" key={vi}><div className="fields">
          <label>Choice name<input value={v.label_en} onChange={e=>option(gi,vi,{label_en:e.target.value})} required/></label>
          <label>Choice code<input value={v.code} pattern="[a-z][a-z0-9_-]*" onChange={e=>option(gi,vi,{code:e.target.value})} required/></label>
          <label>Price change (₹)<input type="number" step="0.01" value={v.price_delta_paise/100} onChange={e=>option(gi,vi,{price_delta_paise:Math.round(Number(e.target.value)*100)})}/></label>
          <label>Payout change (₹)<input type="number" step="0.01" value={v.maker_payout_delta_paise/100} onChange={e=>option(gi,vi,{maker_payout_delta_paise:Math.round(Number(e.target.value)*100)})}/></label>
          <label>Extra days<input type="number" value={v.making_days_delta} onChange={e=>option(gi,vi,{making_days_delta:Number(e.target.value)})}/></label>
        </div><button type="button" className="text-link" onClick={()=>group(gi,{values:g.values.filter((_,i)=>i!==vi)})}>Remove choice</button></div>)}
        <div className="actions"><button type="button" className="button-secondary" onClick={()=>group(gi,{values:[...g.values,{code:'choice_'+(g.values.length+1),label_en:'',price_delta_paise:0,maker_payout_delta_paise:0,making_days_delta:0}]})}>Add choice</button>
          <button type="button" className="text-link" onClick={()=>{setGroups(groups.filter((_,i)=>i!==gi));setRules([]);}}>Remove option group</button></div>
      </fieldset>)}
      <div><button type="button" className="button-secondary" onClick={()=>setGroups([...groups,{code:'option_'+(groups.length+1),label_en:'',required:true,values:[{code:'choice_1',label_en:'',price_delta_paise:0,maker_payout_delta_paise:0,making_days_delta:0}]}])}>Add option group</button></div>
      {rules.map((r,ri)=><div className="work-card stack" key={ri}><label>Rule<select value={r.type} onChange={e=>setRules(rules.map((x,i)=>i===ri?{...x,type:e.target.value as Rule['type']}:x))}><option value="incompatible">Choices cannot be combined</option><option value="requires">First choice requires second choice</option></select></label>
        {(['from','to'] as const).map(side=><label key={side}>{side==='from'?'First':'Second'} choice<select required value={r[side+'_group' as 'from_group']+'|'+r[side+'_value' as 'from_value']} onChange={e=>{const [g,v]=e.target.value.split('|');setRules(rules.map((x,i)=>i===ri?{...x,[side+'_group']:g,[side+'_value']:v}:x));}}><option value="|">Choose</option>{allValues.map(v=><option key={v.key} value={v.key}>{v.label}</option>)}</select></label>)}
        <button className="text-link" type="button" onClick={()=>setRules(rules.filter((_,i)=>i!==ri))}>Remove rule</button></div>)}
      {groups.length>0&&<div><button type="button" className="button-secondary" onClick={()=>setRules([...rules,{type:'incompatible',from_group:'',from_value:'',to_group:'',to_value:''}])}>Add combination rule</button></div>}
    </section>}
    <Notices state={action}/><div><button className="button" disabled={action.busy}>Save terms for maker approval</button></div>
  </form>;
}

function ProductPhotos({id,csrf,staff}:{id:string;csrf:string;staff:boolean}) {
  const action=useAction(),endpoint=(staff?'/staff':'/studio')+'/listings/'+id+'/images';
  const data=useQuery({queryKey:['listing-images',id,staff],queryFn:()=>api<{items:{id:string;storage_key:string;visibility:string}[]}>(endpoint)});
  return <details><summary>Product photos</summary><div className="stack section-space"><ErrorNotice error={data.error}/>
    <div className="card-grid">{data.data?.items.map(p=><figure key={p.id}><img alt="Product photo" src={p.storage_key.startsWith('/photos/')?p.storage_key:'/api/v1'+endpoint+'/'+p.id} loading="lazy"/><figcaption>{p.visibility==='public'?'Published photo':'Awaiting publication'}</figcaption></figure>)}</div>
    <form className="form stack" onSubmit={event=>{event.preventDefault();const form=event.currentTarget,body=new FormData(form);void action.run(async()=>{
      await decode(await fetch('/api/v1'+endpoint,{method:'POST',body,headers:{'X-CSRF-Token':csrf}}));form.reset();await data.refetch();action.setNotice('Photo uploaded. It will be shown in the shop after publication.');
    });}}><label>Product photo (JPEG, PNG or WebP, up to 8 MB)<input name="file" type="file" accept="image/jpeg,image/png,image/webp" required/></label><div><button className="button-secondary" disabled={action.busy}>Upload photo</button></div><Notices state={action}/></form>
  </div></details>;
}
