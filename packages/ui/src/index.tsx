import type { ReactNode } from 'react';
import type { ListingType } from '@karigar/shared';

export function SimulatedMarker({children='Simulated'}:{children?:ReactNode}) {
  return <span className="badge simulated">{children}</span>;
}
export function ListingTypeBadge({type,label}:{type:ListingType;label:string}) {
  return <span className={'badge custody '+type}>{label}</span>;
}
export function StatusBanner({children,tone='pending'}:{children:ReactNode;tone?:'pending'|'error'|'success'}) {
  return <div className={'status-banner '+tone} role={tone==='error'?'alert':'status'}>{children}</div>;
}
export function EmptyState({title,children}:{title:string;children?:ReactNode}) {
  return <section className="empty-state"><h2>{title}</h2>{children}</section>;
}
export function ImmutableCard({title,children}:{title:string;children:ReactNode}) {
  return <section className="immutable-card"><h2>{title}</h2>{children}</section>;
}
export function Timeline({events}:{events:{at:string;label:string;simulated?:boolean}[]}) {
  return <ol className="timeline">{events.map((event,index)=><li key={event.at+index}>
    <time dateTime={event.at}>{new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'short'}).format(new Date(event.at))}</time>
    <strong>{event.label}</strong>{event.simulated&&<SimulatedMarker/>}
  </li>)}</ol>;
}
export function PolicyBadge({status}:{status:'UNSET'|'TEST_VALUE'|'APPROVED'}) {
  return <span className={'badge policy-'+status.toLowerCase()}>{status==='TEST_VALUE'?'Prototype test value':status==='APPROVED'?'Approved':'Unset'}</span>;
}
