'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocale } from 'next-intl';
import { StatusBanner } from '@karigar/ui';
import { api,ApiFailure,type Session } from '../../lib/api';
import { Field,Notices,ErrorNotice,formValues,useAction,useSession } from './common';
import { AccountWorkspace } from './workspaces';

type DemoAccount={role:'buyer'|'maker'|'coordinator'|'admin';identifier:string;name:string};
function DemoAccess({current}:{current?:Session}) {
  const action=useAction();
  const [selected,setSelected]=useState('');
  const query=useQuery({queryKey:['demo-accounts'],queryFn:()=>api<{items:DemoAccount[]}>('/auth/demo-accounts'),retry:false,staleTime:60_000});
  if(!query.data?.items.length)return null;
  const accounts=query.data.items;
  const value=selected||accounts[0].identifier;
  const roleName:Record<DemoAccount['role'],string>={buyer:'Buyer',maker:'Maker',coordinator:'Local coordinator',admin:'Central admin'};
  return <section className="demo-access">
    <h2>Enter the demo</h2>
    <p>Choose a sample role to explore its workspace.</p>
    <form className="demo-access-form" onSubmit={event=>{event.preventDefault();void action.run(async()=>{
      const target=accounts.find(item=>item.identifier===value);
      if(!target)throw new Error('Choose a demo account.');
      // Studio and regular accounts use separate sessions. Close both before switching roles.
      let studio:{csrfToken:string}|null=null;
      try {studio=await api<{csrfToken:string}>('/studio/dashboard');}
      catch(error) {if(!(error instanceof ApiFailure&&error.status===401))throw error;}
      if(studio)await api('/studio/logout','POST',undefined,studio.csrfToken);
      if(current)await api('/auth/logout','POST',undefined,current.csrfToken);
      if(target.role==='maker') {
        await api('/studio/login','POST',{login_identifier:target.identifier,password:'Karigar-demo-2026'});
      } else {
        await api('/auth/login','POST',{email:target.identifier,password:'Karigar-demo-2026'});
      }
      const next=new URLSearchParams(window.location.search).get('returnTo');
      const destination=target.role==='maker'?'/studio':target.role==='admin'?'/admin':target.role==='coordinator'?'/coordinator':
        next&&/^\/(?![\/\\])[^\\]*$/.test(next)?next:'/orders';
      window.location.assign(destination);
    });}}>
      <label>Presentation account<select value={value} onChange={event=>setSelected(event.target.value)}>
        {accounts.map(account=><option key={account.identifier} value={account.identifier}>{roleName[account.role]} · {account.name}</option>)}
      </select></label>
      <div><button className="demo-use-button" disabled={action.busy}>{action.busy?'Opening workspace…':'Use this demo account'}</button></div>
      <Notices state={action}/>
    </form>
  </section>;
}

export function Account() {
  const query=useSession();
  const client=useQueryClient();
  const router=useRouter();
  const action=useAction();
  const [mode,setMode]=useState<'login'|'register'|'reset'>('login');
  const locale=useLocale();
  if(query.isPending)return <StatusBanner>Checking your account…</StatusBanner>;
  if(query.data) {
    const s=query.data;
    return <section className="form stack">
      <h2>{s.user.display_name}</h2><p>{s.user.email}</p>
      <nav className="actions" aria-label="Account actions">
        {s.roles.includes('buyer')&&<Link className="button" href="/orders">My orders</Link>}
        {s.roles.includes('admin')&&<><Link className="button" href="/admin">Administration</Link><Link className="button-secondary" href="/admin/simulation">Simulation controller</Link></>}
        {s.roles.includes('coordinator')&&<Link className="button" href="/coordinator">Coordinator workspace</Link>}
        <button className="button-secondary" onClick={()=>void action.run(async()=>{
          await api('/auth/logout','POST',undefined,s.csrfToken);
          client.clear();await client.invalidateQueries();
          router.refresh();
        })}>Sign out</button></nav><Notices state={action}/><DemoAccess current={s}/><AccountWorkspace csrf={s.csrfToken}/>
    </section>;
  }
  if (query.error && (!(query.error instanceof ApiFailure) || query.error.status!==401)) return <ErrorNotice error={query.error}/>;
  return <section className="account-entry">
    <div className="account-entry-art"><img src="/reference/tailor.webp" alt="A tailor at a sewing table"/><div><p className="eyebrow">KARIGAR</p><p className="account-art-title">Your place in the workshop.</p></div></div>
    <div className="account-entry-content">
    <p className="eyebrow">ACCOUNT ACCESS</p>
    <h1>Welcome to Karigar</h1>
    <p className="account-intro">Sign in or create an account to explore Karigar.</p>
    <DemoAccess/>
    <div className="account-tabs" aria-label="Account options">
      <button type="button" aria-pressed={mode==='login'} onClick={()=>setMode('login')}>Sign in</button>
      <button type="button" aria-pressed={mode==='register'} onClick={()=>setMode('register')}>Register</button>
      <button type="button" aria-pressed={mode==='reset'} onClick={()=>setMode('reset')}>Recovery</button>
    </div>
    <form className="account-login-form stack" onSubmit={event=>{
      event.preventDefault();
      const data=formValues(event);
      void action.run(async()=>{
        if (mode==='login') {
          await api<Session>('/auth/login','POST',data);
          await client.invalidateQueries({queryKey:['session']});
          const next=new URLSearchParams(window.location.search).get('returnTo');
          if (next && /^\/(?![\/\\])[^\\]*$/.test(next)) router.replace(next);
        } else if(mode==='register') {
          await api('/auth/register','POST',{...data,preferred_language:locale});
          await api<Session>('/auth/login','POST',{email:data.email,password:data.password});
          await client.invalidateQueries({queryKey:['session']});
          const next=new URLSearchParams(window.location.search).get('returnTo');
          if (next && /^\/(?![\/\\])[^\\]*$/.test(next)) router.replace(next);
          else action.setNotice('You are signed in.');
        } else {
          await api('/auth/password-reset/request','POST',{email:data.email});
          action.setNotice('A reset link will be sent if this account exists.');
        }
      });
    }}>
      <h2>{mode==='register'?'Create a buyer account':mode==='reset'?'Reset your password':'Sign in to Karigar'}</h2>
      {mode==='register'&&<Field name="display_name" label="Name" autoComplete="name" maxLength={120}/>}
      <Field name="email" label="Email address" type="email" autoComplete="email"/>
      {mode==='register'&&<Field name="phone_e164" label="Mobile number with +91" type="tel" autoComplete="tel"/>}
      {mode!=='reset'&&<Field name="password" label="Password" type="password" minLength={mode==='register'?10:1}
        autoComplete={mode==='register'?'new-password':'current-password'}/>}
      <div><button className="button" disabled={action.busy}>{mode==='register'?'Create account':mode==='reset'?'Send reset link':'Sign in'}</button></div>
      {mode==='login'&&<button type="button" className="text-link" onClick={()=>setMode('reset')}>Forgot your password?</button>}
    </form><Notices state={action}/>
    <p className="account-studio-link">Are you a maker? <Link className="text-link" href="/studio">Sign in to Maker Studio</Link></p>
    </div>
  </section>;
}

export function AuthLink({secret}:{secret:string}) {
  const action=useAction();
  if (!secret) return <StatusBanner tone="error">This link is missing its token.</StatusBanner>;
  return <form className="form stack" onSubmit={event=>{
    event.preventDefault();
    const data=formValues(event);
    void action.run(async()=>{
      await api('/auth/password-reset/confirm','POST',{token:secret,new_password:data.password});
      history.replaceState(null,'',location.pathname);
      action.setNotice('Your password changed. Sign in with the new password.');
    });
  }}>
    <Field name="password" label="New password" type="password" minLength={10} autoComplete="new-password"/>
    <div className="actions"><button className="button" disabled={action.busy||!!action.notice}>Set a new password</button>
      <Link href="/account" className="button-secondary">Go to account</Link></div>
    <Notices state={action}/>
  </form>;
}
