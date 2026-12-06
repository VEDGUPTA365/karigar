'use client';

import Link from 'next/link';
import { useEffect,useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { EmptyState,ImmutableCard,SimulatedMarker,StatusBanner } from '@karigar/ui';
import { api,ApiFailure,formatMoney,label } from '../../lib/api';
import { ErrorNotice,Field,Notices,formValues,useAction } from './common';

interface MakerSubject { title:string;status:string;kind:string;buyer_total_paise?:number;maker_payout_paise?:number;brief?:string;reply?:string;
  spec_card?:{choices:{group:string;label:string}[]};allowedActions:string[] }
export function MakerRequest({token}:{token:string}) {
  const action=useAction();
  const endpoint='/m/requests/'+encodeURIComponent(token);
  const data=useQuery({queryKey:['maker-request',token],queryFn:()=>api<{request:MakerSubject;maker:{display_name:string;language:string};is_simulated:boolean}>(endpoint)});
  const item=data.data?.request;
  const hindi=data.data?.maker.language==='hi';
  async function change(path:string,body:unknown,notice:string) {
    await api(endpoint+path,'POST',body);action.setNotice(notice);await data.refetch();
  }
  function read() {
    const contents=[item?.title,item?.brief,item?.reply,
      item?.buyer_total_paise!==undefined?(hindi?'खरीदार का भुगतान ':'Buyer total ')+formatMoney(item.buyer_total_paise):'',
      item?.maker_payout_paise!==undefined?(hindi?'आपको मिलेगा ':'Your payout ')+formatMoney(item.maker_payout_paise):''].filter(Boolean).join('. ');
    if ('speechSynthesis' in window) {
      const message=new SpeechSynthesisUtterance(contents);message.lang=hindi?'hi-IN':'en-IN';window.speechSynthesis.cancel();window.speechSynthesis.speak(message);
    } else action.setNotice(hindi?'इस फ़ोन में पढ़कर सुनाने की सुविधा उपलब्ध नहीं है।':'Read aloud is unavailable on this device.');
  }
  return <div className="stack" lang={hindi?'hi':'en'}>
    {data.isPending&&<StatusBanner>Loading maker request…</StatusBanner>}<ErrorNotice error={data.error}/>
    {item&&<><p><SimulatedMarker>{hindi?'सिम्युलेटेड':'Simulated'}</SimulatedMarker></p><h1>{item.title}</h1><p>{data.data?.maker.display_name}</p>
      <StatusBanner>{hindi&&['availability_pending','awaiting_maker_acceptance'].includes(item.status)?'आपके उत्तर का इंतज़ार है':label(item.status)}</StatusBanner>
      <ImmutableCard title={hindi?'अनुरोध का विवरण':'Request details'}>
        {(item.reply||item.brief)&&<p>{item.reply??item.brief}</p>}
        <dl className="line-items">
          {item.buyer_total_paise!==undefined&&<div><dt>{hindi?'खरीदार का भुगतान':'Buyer total'}</dt><dd>{formatMoney(item.buyer_total_paise)}</dd></div>}
          {item.maker_payout_paise!==undefined&&<><div><dt>{hindi?'शुल्क':'Charges'}</dt><dd>{formatMoney((item.buyer_total_paise??0)-item.maker_payout_paise)}</dd></div>
            <div><dt>{hindi?'आपको मिलेगा':'Your payout'}</dt><dd>{formatMoney(item.maker_payout_paise)}</dd></div></>}
          {item.spec_card?.choices?.map(choice=><div key={choice.group}><dt>{label(choice.group)}</dt><dd>{choice.label}</dd></div>)}
        </dl>
        <button className="button-secondary section-space" onClick={read}>{hindi?'सुनें':'Read aloud'}</button>
      </ImmutableCard>
      <div className="actions">
        {item.allowedActions.includes('accept')&&<button className="button" disabled={action.busy} onClick={()=>void action.run(()=>change('/respond',{decision:'accept'},hindi?'आपका उत्तर दर्ज किया गया।':'Your response was recorded.'))}>{hindi?'हाँ':'Accept'}</button>}
        {item.allowedActions.includes('decline')&&<button className="button-secondary" disabled={action.busy} onClick={()=>void action.run(()=>change('/respond',{decision:'decline'},hindi?'आपका उत्तर दर्ज किया गया।':'Your response was recorded.'))}>{hindi?'नहीं':'Decline'}</button>}
        {item.allowedActions.includes('callback')&&<button className="button-secondary" disabled={action.busy} onClick={()=>void action.run(()=>change('/callback',{},hindi?'आपने फ़ोन करने का अनुरोध भेजा है। अनुरोध अभी लंबित है।':'Callback requested. The order is still awaiting a maker response.'))}>{hindi?'वापस फ़ोन करें':'Request a callback'}</button>}
      </div>
    </>}<Notices state={action}/>
  </div>;
}

interface Today {
  maker:{display_name:string;language:string};
  orders:{id:string;title:string;order_no:string;status:string;is_simulated:boolean;allowed_actions:string[];buyer_total_paise:number;maker_payout_paise:number}[];
  tasks:{id:string;kind:string;status:string}[];
  commissions:{id:string;commission_no:string;status:string;proposal_id:string|null;version_no:number|null;proposal_status:string|null;is_simulated:boolean;
    deliverable_text:string|null;buyer_total_paise:number|null;advance_paise:number|null;balance_paise:number|null;making_days:number|null}[];
}
export function MakerToday() {
  const action=useAction();
  const data=useQuery({queryKey:['maker-today'],queryFn:()=>api<Today>('/m/today'),refetchInterval:5000});
  const [fragment,setFragment]=useState('');
  const [challenge,setChallenge]=useState<{id:string;proposal:string;version:number}|null>(null);
  useEffect(()=>{
    if(location.hash.length>1) {
      setFragment(location.hash.slice(1));
      history.replaceState(null,'',location.pathname);
    }
  },[]);
  const today=data.data;
  const hindi=today?.maker.language==='hi';
  return <section className="stack" lang={hindi?'hi':'en'}>
    <h1>{today?.maker.display_name??'Maker access'}</h1>
    {data.error instanceof ApiFailure && (data.error.status===401||data.error.status===422)?
      <form className="form stack" onSubmit={event=>{
        event.preventDefault();const input=formValues(event);
        void action.run(async()=>{await api('/m/redeem','POST',{token:input.token});await data.refetch();});
      }}><label>Maker access code<input name="token" key={fragment} defaultValue={fragment} required autoComplete="off"/></label><div><button className="button" disabled={action.busy}>Open Simple View</button></div></form>:
      <ErrorNotice error={data.error}/>}
    {today&&<><div className="filters"><Link className="button-secondary" href="/studio">Maker Studio</Link></div><h2>{hindi?'आज के ऑर्डर':'Today’s orders'}</h2>
      {!today.orders.length&&<EmptyState title={hindi?'कोई ऑर्डर नहीं है':'No orders at present'}/>}
      {today.orders.map(item=><article className="work-card" key={item.id}><h3>{item.title}</h3><p>{item.order_no} · {label(item.status)} {item.is_simulated&&<SimulatedMarker/>}</p>
        {!!item.allowed_actions.length&&<><dl className="line-items">
          <div><dt>{hindi?'खरीदार का भुगतान':'Buyer total'}</dt><dd>{formatMoney(item.buyer_total_paise)}</dd></div>
          <div><dt>{hindi?'आपको मिलेगा':'Your payout'}</dt><dd>{formatMoney(item.maker_payout_paise)}</dd></div>
        </dl><div className="actions">
          <button className="button-secondary" onClick={()=>{
            const speech=new SpeechSynthesisUtterance([item.title,hindi?'कुल भुगतान':'Buyer total',formatMoney(item.buyer_total_paise),
              hindi?'आपको मिलेगा':'Your payout',formatMoney(item.maker_payout_paise)].join('. '));
            speech.lang=hindi?'hi-IN':'en-IN';window.speechSynthesis?.speak(speech);
          }}>{hindi?'सुनें':'Read aloud'}</button>
          {item.allowed_actions.map(value=><button className={value==='accept'?'button':'button-secondary'} key={value} disabled={action.busy}
            onClick={()=>void action.run(async()=>{
              await api('/m/orders/'+item.id+'/respond','POST',{decision:value});await data.refetch();
              action.setNotice(value==='callback'?(hindi?'वापस फ़ोन करने का अनुरोध भेजा गया।':'Callback requested.'):(hindi?'आपका उत्तर दर्ज किया गया।':'Response recorded.'));
            })}>{hindi?({accept:'हाँ',decline:'नहीं',callback:'वापस फ़ोन करें'}[value]??label(value)):label(value)}</button>)}
        </div></>}
      </article>)}
      <h2>{hindi?'काम':'Tasks'}</h2>
      {today.tasks.map(task=><article className="work-card" key={task.id}><h3>{label(task.kind)}</h3><p>{label(task.status)}</p></article>)}
      {today.commissions.length>0&&<><h2>{hindi?'खास अनुरोध':'Commissions'}</h2>
        {today.commissions.map(item=><article className="work-card" key={item.id}><h3>{item.commission_no}</h3><p>{label(item.status)} {item.is_simulated&&<SimulatedMarker/>}</p>
          {item.proposal_id&&item.version_no&&['sent','buyer_approved'].includes(item.proposal_status??'')&&<>
            <ImmutableCard title={'Proposal version '+item.version_no}><p>{item.deliverable_text}</p><dl className="line-items">
              <div><dt>Total</dt><dd>{formatMoney(item.buyer_total_paise??0)}</dd></div>
              <div><dt>Advance</dt><dd>{formatMoney(item.advance_paise??0)}</dd></div>
              <div><dt>Balance</dt><dd>{formatMoney(item.balance_paise??0)}</dd></div>
              <div><dt>Making time</dt><dd>{item.making_days} days</dd></div>
            </dl></ImmutableCard>
            <button className="button-secondary" disabled={action.busy} onClick={()=>void action.run(async()=>{
              const result=await api<{challenge_id:string}>('/m/approve/start','POST',{subject_type:'commission_proposal',subject_id:item.proposal_id,subject_version:item.version_no,method:'otp_simulated'});
              setChallenge({id:result.challenge_id,proposal:item.proposal_id!,version:item.version_no!});
              action.setNotice('Simulated code sent. It appears in the simulation outbox.');
            })}>Send a code to approve this version</button>
            <button className="button-secondary" disabled={action.busy} onClick={()=>void action.run(async()=>{
              await api('/m/approve/start','POST',{subject_type:'commission_proposal',subject_id:item.proposal_id,subject_version:item.version_no,method:'call_keypad'});
              action.setNotice('A simulated confirmation call was queued.');
            })}>Approve by keypad call</button>
          </>}
        </article>)}</>}
      {challenge&&<form className="form stack" onSubmit={event=>{
        event.preventDefault();const values=formValues(event);void action.run(async()=>{
          await api('/m/approve','POST',{challenge_id:challenge.id,subject_type:'commission_proposal',subject_id:challenge.proposal,subject_version:challenge.version,code:values.code});
          setChallenge(null);action.setNotice('Maker approval has been recorded.');await data.refetch();
        });
      }}><Field name="code" label="Six-digit approval code" autoComplete="one-time-code" pattern="[0-9]{6}"/><div><button className="button" disabled={action.busy}>Approve this proposal</button></div></form>}
    </>}<Notices state={action}/>
  </section>;
}

export function MakerImages({token}:{token:string}) {
  const action=useAction();
  const endpoint='/m/images/'+encodeURIComponent(token);
  const query=useQuery({queryKey:['maker-images',token],queryFn:()=>api<{items:{media_id:string;note:string;visually_essential:boolean}[];language:string;is_simulated:boolean}>(endpoint)});
  const hindi=query.data?.language==='hi';
  return <section className="stack" lang={hindi?'hi':'en'}>
    <h1>{hindi?'संदर्भ चित्र':'Reference images'}</h1>
    <ErrorNotice error={query.error}/>
    {query.data?.items.map((image,index)=><figure className="work-card" key={image.media_id}>
      <img src={'/api/v1'+endpoint+'/file/'+image.media_id} alt={image.note||(hindi?'संदर्भ चित्र ':'Reference image ')+(index+1)}/>
      {image.note&&<figcaption>{image.note}</figcaption>}
    </figure>)}
    {!!query.data?.items.length&&<div><button className="button" disabled={action.busy||!!action.notice} onClick={()=>void action.run(async()=>{
      await api(endpoint+'/confirm','POST',{reviewed:true});action.setNotice(hindi?'आपकी पुष्टि दर्ज हो गई है।':'Your reference review was recorded.');
    })}>{hindi?'मैंने चित्र देख लिए हैं':'I have reviewed the images'}</button></div>}
    <Notices state={action}/>
  </section>;
}
