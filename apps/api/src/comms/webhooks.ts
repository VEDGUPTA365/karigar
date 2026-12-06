import { Body,Controller,HttpCode,Post,Req,RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { callResults,callTransitions,type CallEvent,type CallStatus } from '@karigar/shared';
import { z } from 'zod';
import { one,json,transaction } from '../common/db';
import { parse } from '../common/http';
import { audit,emit } from '../common/policy';
import { verifyWebhook } from '../common/security';
import { applyPaymentEvent,paymentEvent } from '../payments/service';

const envelope={ event_id:z.string().min(1).max(150),provider:z.literal('simulated'),occurred_at:z.iso.datetime() };
export const callEvent=z.object({
  ...envelope,type:z.enum(['call.ringing','call.answered','call.completed','call.failed']),
  call_ref:z.uuid(),provider_ref:z.string().min(1).max(150),result:z.enum(callResults).optional(),
  result_payload:z.object({ dtmf:z.string().max(5).optional(),challenge_id:z.uuid().optional(),
    confirmed_subject:z.object({type:z.string(),id:z.uuid(),version:z.number().int().positive()}).optional(),
    text:z.string().max(4000).optional(),language:z.enum(['hi','en']).optional(),confidence:z.number().min(0).max(1).optional(),
    failure_reason:z.enum(['no_answer','busy','rejected','network']).optional(),
  }).strict().optional(),
}).strict().refine(event=>event.type!=='call.completed' || (event.result && !['busy','no_answer'].includes(event.result)),'Completion requires a conversation result.');
const messageEvent=z.object({
  ...envelope,type:z.enum(['message.delivered','message.failed']),message_ref:z.string().min(1).max(150),
}).strict();

type Kind='call'|'payment'|'message';
export async function handleWebhook(kind:Kind,raw:Buffer | undefined,signature:string | undefined,input:unknown) {
  verifyWebhook(raw,signature);
  // Parse the signed bytes, so the validated fields always belong to the authenticated payload.
  const signed=JSON.parse(raw!.toString('utf8')) as unknown;
  const payload=kind==='payment'?parse(paymentEvent,signed):kind==='call'?parse(callEvent,signed):parse(messageEvent,signed);
  return transaction(async db=>{
    const saved=await one<{id:string}>(db,`INSERT INTO webhook_events(provider,provider_event_id,kind,signature_valid,payload,is_simulated)
      VALUES ($1,$2,$3,true,$4,true) ON CONFLICT(provider,provider_event_id) DO NOTHING RETURNING id`,
      [payload.provider,payload.event_id,kind,json(payload)]);
    if (!saved) return {duplicate:true};
    let outcome='rejected';
    if ('payment_ref' in payload) outcome=await applyPaymentEvent(db,payload);
    else if ('message_ref' in payload) {
      const changed=await one<{id:string}>(db,`UPDATE messages SET status=$2 WHERE provider_ref=$1 AND provider='simulated' AND status='sent' RETURNING id`,
        [payload.message_ref,payload.type==='message.delivered'?'delivered':'failed']);
      outcome=changed?'applied':'ignored_illegal_transition';
      if (changed) await audit(db,{actor:'simulator',action:payload.type,entity:'message',id:changed.id,simulated:true});
    } else {
      const call=await one<{id:string;status:CallStatus}>(db,'SELECT id,status FROM call_attempts WHERE id=$1 AND provider_ref=$2 AND provider=$3 FOR UPDATE',
        [payload.call_ref,payload.provider_ref,payload.provider]);
      if (call) {
        const event:CallEvent=payload.type==='call.ringing'?'dial':payload.type==='call.answered'?'answered':payload.type==='call.completed'?'completed':
          payload.result==='busy'||payload.result_payload?.failure_reason==='busy'?'busy':'no_answer';
        const target=callTransitions[call.status][event];
        if (!target) outcome='ignored_illegal_transition';
        else {
          const final=['done','failed'].includes(target);
          const result=target==='failed'?event:target==='done'?payload.result:null;
          await db.query(`UPDATE call_attempts SET status=$2,result=$3,result_payload=$4,
            ended_at=CASE WHEN $5 THEN clock_timestamp() ELSE ended_at END WHERE id=$1`,
            [call.id,target,result,json(payload.result_payload ?? null),final]);
          if (final) await emit(db,'call.result','call',call.id);
          await audit(db,{actor:'simulator',action:payload.type,entity:'call',id:call.id,simulated:true,after:{status:target,result}});
          outcome='applied';
        }
      }
    }
    await db.query('UPDATE webhook_events SET processed_at=now(),outcome=$2 WHERE id=$1',[saved.id,outcome]);
    return {duplicate:false,outcome};
  });
}

@Controller('webhooks')
export class WebhooksController {
  @Post('calls') @HttpCode(200)
  calls(@Req() req:RawBodyRequest<Request>,@Body() body:unknown) { return handleWebhook('call',req.rawBody,req.get('X-Karigar-Signature'),body); }
  @Post('payments') @HttpCode(200)
  payments(@Req() req:RawBodyRequest<Request>,@Body() body:unknown) { return handleWebhook('payment',req.rawBody,req.get('X-Karigar-Signature'),body); }
  @Post('messages') @HttpCode(200)
  messages(@Req() req:RawBodyRequest<Request>,@Body() body:unknown) { return handleWebhook('message',req.rawBody,req.get('X-Karigar-Signature'),body); }
}
