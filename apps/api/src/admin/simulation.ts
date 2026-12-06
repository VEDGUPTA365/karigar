import { Body,Controller,Get,HttpCode,Param,Post,Req } from '@nestjs/common';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { one,pool } from '../common/db';
import { ApiError,conflict,missing,parse } from '../common/http';
import { uuid,requireConfig } from '../common/policy';
import { signWebhook,simulationEnabled } from '../common/security';
import { staff } from '../iam/auth';
import { handleWebhook } from '../comms/webhooks';

const callOutcomes=['accepted','declined','callback_requested','question','no_answer','busy','spoken_reply','low_confidence','keypad_approval','voice_approval'] as const;
async function guard(req:Request) {
  if (!simulationEnabled()) throw missing();
  return staff(req,'simulation.control');
}
async function dispatch(kind:'call'|'payment'|'message',data:object) {
  const buffer=Buffer.from(JSON.stringify(data));
  return handleWebhook(kind,buffer,signWebhook(buffer),data);
}

@Controller('admin/simulation')
export class SimulationController {
  @Get('pending')
  async pending(@Req() req:Request) {
    await guard(req);
    const [calls,payments,messages]=await Promise.all([
      pool.query(`SELECT c.id,c.subject_type,c.subject_id,c.status,c.result,c.attempt_no,c.language,c.script_ref,c.scheduled_for,c.is_simulated,m.display_name AS maker,
        (SELECT payload->>'rendered' FROM domain_event_outbox WHERE aggregate_id=c.id AND event_type='comms.place_call' ORDER BY id DESC LIMIT 1) AS script_text
        FROM call_attempts c JOIN makers m ON m.id=c.maker_id WHERE c.is_simulated ORDER BY c.created_at DESC LIMIT 50`),
      pool.query(`SELECT id,status,amount_paise::float8,order_id,commission_id,is_simulated FROM payments WHERE is_simulated ORDER BY created_at DESC LIMIT 50`),
      pool.query(`SELECT id,channel,template_ref,body_rendered,status,is_simulated,created_at FROM messages WHERE is_simulated ORDER BY created_at DESC LIMIT 50`),
    ]);
    return {calls:calls.rows,payments:payments.rows,messages:messages.rows};
  }
  @Post('calls/:id') @HttpCode(200)
  async call(@Req() req:Request,@Param('id') raw:string,@Body() body:unknown) {
    await guard(req);
    const id=parse(uuid,raw);
    const input=parse(z.object({outcome:z.enum(callOutcomes),payload:z.object({text:z.string().min(1).max(4000).optional(),
      language:z.enum(['en','hi']).optional(),confidence:z.number().min(0).max(1).optional(),version:z.number().int().positive().optional()}).strict().optional()}).strict(),body);
    const call=await one<{provider_ref:string|null;status:string;language:'hi'|'en';subject_type:string;subject_id:string}>(pool,
      `SELECT provider_ref,status,language,subject_type,subject_id FROM call_attempts WHERE id=$1 AND is_simulated`,[id]);
    if (!call) throw missing();
    if (!call.provider_ref || !['ringing','in_conversation'].includes(call.status)) throw conflict('This call is not ready for a simulated outcome.');
    const scoped={provider:'simulated',occurred_at:new Date().toISOString(),call_ref:id,provider_ref:call.provider_ref};
    if (input.outcome==='no_answer'||input.outcome==='busy') {
      if(call.status!=='ringing') throw conflict('No-answer and busy apply before the call is answered.');
      return dispatch('call',{...scoped,event_id:randomUUID(),type:'call.failed',result:input.outcome,result_payload:{failure_reason:input.outcome}});
    }
    if (input.outcome==='keypad_approval' || input.outcome==='voice_approval') {
      if (call.subject_type!=='proposal_approval') throw conflict('An explicit binding approval challenge is required.');
      const method=input.outcome==='keypad_approval'?'call_keypad':'call_voice';
      const cfg=await requireConfig(pool,['approvals.enabled_methods'],req);
      if (!(cfg['approvals.enabled_methods'] as string[]).includes(method)) throw new ApiError('APPROVAL_METHOD_DISABLED',403,'This approval method is disabled.');
      const target=await one<{id:string;version:number;method:string}>(pool,`SELECT p.id,p.version_no AS version,t.second_step_method AS method
        FROM maker_tokens t JOIN proposals p ON p.id=t.subject_id AND p.version_no=t.subject_version
        JOIN commissions c ON c.current_proposal_id=p.id AND c.maker_id=t.maker_id AND c.status='proposal_sent'
        WHERE t.id=$1 AND t.tier=3 AND t.use_count=0 AND t.expires_at>now() AND t.revoked_at IS NULL`,[call.subject_id]);
      if (!target || target.version!==(input.payload?.version ?? target.version)) {
        throw new ApiError('APPROVAL_VERSION_MISMATCH',409,'The approval challenge covers a different proposal version.');
      }
      if (target.method!==method) throw new ApiError('APPROVAL_METHOD_DISABLED',403,'This challenge uses a different approval method.');
      if (call.status==='ringing') await dispatch('call',{...scoped,event_id:randomUUID(),type:'call.answered'});
      return dispatch('call',{...scoped,event_id:randomUUID(),type:'call.completed',result:input.outcome,
        result_payload:{challenge_id:call.subject_id,confirmed_subject:{type:'commission_proposal',id:target.id,version:target.version},
          ...(method==='call_keypad'?{dtmf:'1'}:{})}});
    }
    const spoken=['spoken_reply','low_confidence'].includes(input.outcome);
    if (spoken && call.subject_type!=='commission_turn') throw new ApiError('CONFLICT_STATE',409,'Voice replies are available on commission calls.');
    if (call.status==='ringing') await dispatch('call',{...scoped,event_id:randomUUID(),type:'call.answered'});
    return dispatch('call',{...scoped,event_id:randomUUID(),type:'call.completed',result:spoken?'proposal_spoken':input.outcome,
      ...(spoken?{result_payload:{text:input.payload?.text ?? (call.language==='hi'?'मुझे 40 सेंटीमीटर चौड़ा सूती कपड़ा चाहिए।':'I can make the cotton piece 40 centimetres wide.'),
        language:input.payload?.language ?? call.language,confidence:input.outcome==='low_confidence'?0.61:input.payload?.confidence ?? 0.94}}:{})});
  }
  @Post('payments/:id') @HttpCode(200)
  async payment(@Req() req:Request,@Param('id') raw:string,@Body() body:unknown) {
    await guard(req);
    const id=parse(uuid,raw);
    const {outcome}=parse(z.object({outcome:z.enum(['success','failure','duplicate','late'])}).strict(),body);
    const p=await one<{provider_ref:string|null;amount_paise:string;status:string}>(pool,
      `SELECT provider_ref,amount_paise,status FROM payments WHERE id=$1 AND is_simulated`,[id]);
    if (!p) throw missing();
    if (!p.provider_ref) throw conflict('The payment intent is still being prepared.');
    if (outcome==='late' && p.status!=='expired') throw conflict('Wait until the payment window has expired, then simulate a late success.');
    const event={event_id:outcome==='duplicate'?'duplicate-payment-'+id:randomUUID(),provider:'simulated',
      type:outcome==='failure'?'payment.failed':'payment.succeeded',payment_ref:p.provider_ref,amount_paise:Number(p.amount_paise),
      occurred_at:new Date().toISOString()};
    const first=await dispatch('payment',event);
    if (outcome==='duplicate') return {first,replayed:await dispatch('payment',event)};
    return first;
  }
  @Post('messages/:id') @HttpCode(200)
  async message(@Req() req:Request,@Param('id') raw:string,@Body() body:unknown) {
    await guard(req);
    const id=parse(uuid,raw);
    const {outcome}=parse(z.object({outcome:z.enum(['delivered','failed'])}).strict(),body);
    const msg=await one<{provider_ref:string|null}>(pool,`SELECT provider_ref FROM messages WHERE id=$1 AND is_simulated`,[id]);
    if (!msg) throw missing();
    if (!msg.provider_ref) throw conflict('The message is still in the outbox.');
    return dispatch('message',{event_id:randomUUID(),provider:'simulated',type:'message.'+outcome,
      message_ref:msg.provider_ref,occurred_at:new Date().toISOString()});
  }
}
