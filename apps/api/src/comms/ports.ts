import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export interface CallPort {
  placeCall(input:{ callRef:string;to:string;language:string;scriptRef:string;scriptVars:Record<string,unknown> }):Promise<{providerRef:string}>;
}
export interface SttPort {
  transcribe(input:{audioRef:string;language:string}):Promise<{text:string;confidence:number;isSimulated:boolean}>;
}
export interface TtsPort {
  synthesise(input:{text:string;language:string}):Promise<{audioRef:string;isSimulated:boolean}>;
}
export interface TranslationPort {
  translate(input:{text:string;from:string;to:string;domainHints?:{confidence?:number}}):Promise<{text:string;confidence:number;isSimulated:boolean}>;
}
export interface MessagingPort {
  send(input:{messageRef:string;channel:string;to:string;templateRef:string;vars:Record<string,unknown>;language:string}):Promise<{providerRef:string}>;
}
export interface StoragePort {
  put(content:Buffer):Promise<string>;
  get(ref:string):Promise<Buffer>;
}
export interface PaymentPort {
  createIntent(input:{paymentId:string;amountPaise:number}):Promise<{providerRef:string}>;
}
export const callPort:CallPort={async placeCall({callRef}) {return {providerRef:'sim_call_'+callRef};}};
export const messagePort:MessagingPort={async send({messageRef}) {return {providerRef:'sim_msg_'+messageRef};}};
export const paymentPort:PaymentPort={async createIntent({paymentId}) {return {providerRef:'sim_pay_'+paymentId};}};
export const sttPort:SttPort={async transcribe({audioRef,language}) {
  const low=audioRef==='AUD-TURN-M02';
  return {text:language==='hi'?'नमस्ते। यह एक परीक्षण उत्तर है।':'Namaste. This is a test reply.',confidence:low?0.61:0.94,isSimulated:true};
}};
export const ttsPort:TtsPort={async synthesise() { return {audioRef:'/audio/simulated.wav',isSimulated:true}; }};
export const translationPort:TranslationPort={async translate({text,from,to,domainHints}) {
  const confidence=domainHints?.confidence ?? 0.94;
  return {text:from===to?text:(to==='hi'?'[सिम्युलेटेड अनुवाद] ':'[Simulated translation] ')+text,confidence,isSimulated:true};
}};
const storageDirectory=()=>resolve(process.env.MEDIA_DIRECTORY ?? './local-media');
export const storagePort:StoragePort={
  async put(content) {
    const ref=randomUUID();
    await mkdir(storageDirectory(),{recursive:true,mode:0o700});
    await writeFile(resolve(storageDirectory(),ref),content,{flag:'wx',mode:0o600});
    return ref;
  },
  async get(ref) {
    if (!/^[a-f0-9-]{36}$/.test(ref)) throw new Error('Invalid media reference.');
    return readFile(resolve(storageDirectory(),ref));
  },
};
