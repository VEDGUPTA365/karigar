export class ApiFailure extends Error {
  constructor(readonly code:string,message:string,readonly status:number,readonly details:Record<string,unknown>={}) {
    super(message);
  }
}
export async function decode<T>(response:Response) {
  const body=await response.json().catch(()=>null);
  if (!response.ok) throw new ApiFailure(body?.error?.code ?? 'UNAVAILABLE',body?.error?.message ?? 'The service is temporarily unavailable.',response.status,body?.error?.details);
  return body?.data as T;
}
export async function publicApi<T>(path:string):Promise<T> {
  const origin=process.env.API_ORIGIN ?? 'http://localhost:4000';
  const response=await fetch(origin+'/api/v1'+path,{cache:'no-store'});
  return decode<T>(response);
}
export async function api<T>(path:string,method='GET',body?:unknown,csrf?:string,requestKey?:string):Promise<T> {
  const headers:Record<string,string>={};
  if (method!=='GET') {
    if (csrf) headers['X-CSRF-Token']=csrf;
    if (body!==undefined) headers['Content-Type']='application/json';
    headers['Idempotency-Key']=requestKey ?? crypto.randomUUID();
  }
  const response=await fetch('/api/v1'+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),credentials:'same-origin',cache:'no-store'});
  if(response.status===204) return undefined as T;
  return decode<T>(response);
}

export interface Session {
  user:{id:string;display_name:string;email:string};
  roles:string[];csrfToken:string;permissions:string[];
}
export const formatMoney=(paise:number,locale='en-IN')=>new Intl.NumberFormat(locale,{style:'currency',currency:'INR',maximumFractionDigits:paise%100?2:0}).format(paise/100);
export const label=(name:string)=>name.replaceAll('_',' ').replace(/^./,letter=>letter.toUpperCase());
