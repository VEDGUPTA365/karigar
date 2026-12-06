'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { useState,type FormEvent,type ReactNode } from 'react';
import { StatusBanner } from '@karigar/ui';
import { api,ApiFailure,type Session } from '../../lib/api';

export function useSession() {
  return useQuery({queryKey:['session'],queryFn:()=>api<Session>('/auth/me'),staleTime:60_000});
}
export function formValues(event:FormEvent<HTMLFormElement>) {
  return Object.fromEntries(new FormData(event.currentTarget)) as Record<string,string>;
}
export function useAction() {
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState<unknown>(null);
  const [notice,setNotice]=useState('');
  async function run(action:()=>Promise<void>) {
    if (busy) return;
    setBusy(true);setError(null);setNotice('');
    try { await action(); } catch(problem) { setError(problem); }
    finally { setBusy(false); }
  }
  return {busy,error,notice,setNotice,run};
}
export function ErrorNotice({error}:{error:unknown}) {
  if(!error) return null;
  const fields=error instanceof ApiFailure && Array.isArray(error.details.fields)
    ? error.details.fields as {path:(string|number)[];message:string}[] : [];
  return <StatusBanner tone="error">{error instanceof Error?error.message:'An unexpected error occurred.'}
    {fields.length>0&&<ul>{fields.map(field=><li key={field.path.join('.')}>{field.path.join(' · ')} {field.message}</li>)}</ul>}
    {error instanceof ApiFailure && error.code==='FEATURE_DISABLED_UNSET_CONFIG' && Array.isArray(error.details.missingKeys)&&
      <p className="muted">Pending configuration · {error.details.missingKeys.join(', ')}</p>}
  </StatusBanner>;
}
export function Notices({state}:{state:ReturnType<typeof useAction>}) {
  return <><ErrorNotice error={state.error}/>{state.notice&&<StatusBanner tone="success">{state.notice}</StatusBanner>}</>;
}
export function SignInNeeded({session,children}:{session:ReturnType<typeof useSession>;children:ReactNode}) {
  if (session.isPending) return <StatusBanner>Checking your session…</StatusBanner>;
  if (session.error instanceof ApiFailure && session.error.status===401) {
    return <StatusBanner><p>Sign in to continue.</p><Link className="button" href={'/account?returnTo='+encodeURIComponent(typeof window==='undefined'?'/':window.location.pathname)}>Sign in</Link></StatusBanner>;
  }
  if (session.error) return <ErrorNotice error={session.error}/>;
  return children;
}
export function Field({name,label,type='text',required=true,defaultValue,autoComplete,minLength,maxLength,pattern}:{
  name:string;label:string;type?:string;required?:boolean;defaultValue?:string;autoComplete?:string;minLength?:number;maxLength?:number;pattern?:string;
}) {
  return <label>{label}<input name={name} type={type} required={required} defaultValue={defaultValue} autoComplete={autoComplete}
    minLength={minLength} maxLength={maxLength} pattern={pattern}/></label>;
}
