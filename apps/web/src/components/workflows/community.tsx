'use client';

import Link from 'next/link';
import { useLocale } from 'next-intl';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api,decode } from '../../lib/api';
import { Field,Notices,formValues,useAction,useSession } from './common';

export function CommunityActions({id}:{id:string}) {
  const session=useSession();
  const action=useAction();
  const router=useRouter();
  async function send(path:string,body:unknown,notice:string) {
    await api('/posts/'+id+'/'+path,'POST',body,session.data?.csrfToken);
    action.setNotice(notice);router.refresh();
  }
  return <section className="stack section-space">
    <div className="actions">
      <Link className="button-secondary" href={'/claim?post='+id}>This is my work</Link>
      <Link className="button-secondary" href={'/report?post='+id}>Report</Link>
      {session.data&&<>
        <button className="button-secondary" disabled={action.busy} onClick={()=>void action.run(()=>send('reactions',{kind:'like'},'Reaction saved.'))}>Like story</button>
        <button className="button-secondary" disabled={action.busy} onClick={()=>void action.run(()=>send('save',{},'Story saved.'))}>Save</button>
        <button className="button-secondary" disabled={action.busy} onClick={()=>void action.run(()=>send('interest',{kind:'buy_work'},'Your interest was shared with Karigar.'))}>Interested in similar work</button>
      </>}
    </div>
    {session.data&&<form className="form stack" onSubmit={event=>{
      event.preventDefault();const values=formValues(event),form=event.currentTarget;
      void action.run(async()=>{await send('comments',values,'Comment added.');form.reset();});
    }}><label>Add a comment<textarea name="body" required maxLength={4000}/></label><div><button className="button-secondary" disabled={action.busy}>Post comment</button></div></form>}
    <Notices state={action}/>
  </section>;
}

export function CommunityForm({kind,postId}:{kind:'submit'|'claim'|'report';postId?:string}) {
  const locale=useLocale();
  const session=useSession();
  const action=useAction();
  const [callback,setCallback]=useState(false);
  const [draftId,setDraftId]=useState<string|null>(null);
  const endpoint=kind==='claim'?'/posts/'+postId+'/claim':kind==='report'?'/reports':'/posts';
  return <form className="form stack" onSubmit={event=>{
    event.preventDefault();const fields=formValues(event),form=event.currentTarget;
    const photos=kind==='submit'?Array.from((form.elements.namedItem('photos') as HTMLInputElement)?.files??[]):[];
    const input=kind==='claim'?{claimant_name:fields.name,wants_voice_callback:callback,evidence_text:fields.body||undefined,
      phone_e164:fields.phone||undefined,preferred_language:locale}:kind==='report'?{target_type:'post',target_id:postId,reason_code:fields.reason,details:fields.body||undefined}:
      {title:fields.title,body:fields.body,location_text:fields.location||undefined,maker_credit_name:fields.name||undefined,language:locale,media_ids:[]};
    void action.run(async()=>{
      const result=draftId?{id:draftId}:await api<{id:string}>(endpoint,'POST',input,session.data?.csrfToken);
      if(kind==='submit') {
        setDraftId(result.id);
        for(const photo of photos) {
          const body=new FormData();body.set('file',photo);
          await decode(await fetch('/api/v1/posts/'+result.id+'/images',{method:'POST',body,headers:{'X-CSRF-Token':session.data?.csrfToken??''}}));
        }
      }
      action.setNotice(kind==='claim'?(callback?'Callback request submitted.':'Claim submitted for review.'):kind==='report'?'Report submitted for review.':'Your story was submitted for moderation.');
    });
  }}>
    {kind==='submit'&&<><Field name="title" label="Story title" maxLength={200}/><Field name="location" label="Approximate location (optional)" required={false} maxLength={200}/>
      <Field name="name" label="Credit the maker (optional)" required={false} maxLength={200}/></>}
    {kind==='claim'&&<><Field name="name" label="Your name" maxLength={200}/><label><input type="checkbox" checked={callback} onChange={event=>setCallback(event.target.checked)}/> I would prefer a voice callback</label>
      <Field name="phone" label="Phone number with +91" type="tel" required={callback}/></>}
    {kind==='report'&&<label>Reason<select name="reason" required><option value="false_attribution">Incorrect attribution</option>
      <option value="copied_images">Copied images</option><option value="inaccurate">Inaccuracy</option><option value="spam">Spam</option>
      <option value="offensive">Offensive material</option><option value="duplicate">Duplicate</option><option value="other">Other</option></select></label>}
    <label>{kind==='submit'?'Your story':kind==='claim'?'How is this work connected to you?':'Details (optional)'}<textarea name="body" required={kind==='submit'} maxLength={4000}/></label>
    {kind==='submit'&&<label>Story photos (up to six; JPEG, PNG or WebP, 8 MB each)<input type="file" name="photos" accept="image/jpeg,image/png,image/webp" multiple/></label>}
    <div className="actions"><button className="button" disabled={action.busy||!!action.notice}>{kind==='claim'&&callback?'Request callback':'Submit'}</button>
      {!session.data&&<Link className="text-link" href={'/account?returnTo='+encodeURIComponent(kind==='submit'?'/community/submit':'/'+kind+'?post='+postId)}>Sign in</Link>}</div>
    <Notices state={action}/>
  </form>;
}
