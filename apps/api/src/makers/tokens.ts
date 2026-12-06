import { Body,Controller,Get,HttpCode,Param,Post,Req,Res } from '@nestjs/common';
import type { Request,Response } from 'express';
import { createHmac,randomInt,randomUUID } from 'node:crypto';
import { z } from 'zod';
import { type DB,one,pool,transaction } from '../common/db';
import { ApiError,conflict,denied,missing,parse } from '../common/http';
import { audit,emit,idempotent,rateLimit,requireConfig,uuid } from '../common/policy';
import { equal,isProduction,randomToken,sha256 } from '../common/security';
import { cookie,staff } from '../iam/auth';
import { areaAccess } from '../cases/controller';
import { callbackTask } from '../cases/service';
import { enqueueContact } from '../comms/enqueue';
import { makerResponse } from '../orders/service';
import { proposalForLock } from '../commissions/controller';
import { recordProposalApproval } from '../commissions/call-results';

const rawToken=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const scopes=z.enum(['view','respond_requests','approve_terms','upload_images','receive_calls']);
export interface MakerToken {
  id:string;tier:number;maker_id:string;purpose:string;subject_type:string|null;subject_id:string|null;subject_version:number|null;
  delegation_id:string|null;scopes:z.infer<typeof scopes>[]|null;expires_at:Date;revoked_at:Date|null;
  use_count:number;max_uses:number|null;display_name:string;language:string;active_delegation:boolean|null;token_hash:Buffer;second_step_method:string|null;
}
const tokenProjection=`SELECT t.*,m.display_name,m.primary_language AS language,d.scopes,
  (d.revoked_at IS NULL AND d.valid_from<=now() AND (d.valid_until IS NULL OR d.valid_until>now()) AND NOT EXISTS(
    SELECT 1 FROM approval_withdrawals w WHERE w.approval_id=d.granted_via_approval_id)) AS active_delegation
  FROM maker_tokens t JOIN makers m ON m.id=t.maker_id LEFT JOIN delegations d ON d.id=t.delegation_id`;
function checked(token:MakerToken|undefined,tiers:number[],scope:'view'|'respond_requests'|'approve_terms') {
  if (!token||token.revoked_at) throw new ApiError('TOKEN_INVALID',401,'This maker link is invalid or has been revoked.');
  if(token.expires_at.getTime()<=Date.now())throw new ApiError('TOKEN_EXPIRED',401,'This maker link has expired.');
  if(!tiers.includes(token.tier))throw new ApiError('TOKEN_TIER_INSUFFICIENT',403,'This link does not allow this action.');
  if(token.max_uses!==null&&token.use_count>=token.max_uses)throw new ApiError('TOKEN_INVALID',401,'This maker link has already been used.');
  if(token.delegation_id && (!token.active_delegation || !token.scopes?.includes(scope)))throw denied();
  return token;
}
export async function makerAccess(req:Request,secret:string|undefined,tiers:number[],scope:'view'|'respond_requests'|'approve_terms'='view',db:DB=pool) {
  const raw=parse(rawToken,secret ?? cookie(req,'karigar_maker') ?? '');
  const fingerprint=sha256(raw);
  await rateLimit(req,'maker-token',fingerprint.toString('hex'),160,600);
  await rateLimit(req,'maker-ip',req.ip ?? '',250,600);
  const row=await one<MakerToken>(db,tokenProjection+' WHERE t.token_hash=$1',[fingerprint]);
  return checked(row,tiers,scope);
}
async function recordUse(db:DB,token:MakerToken,action:string) {
  await db.query(`INSERT INTO token_uses(token_id,action,result) VALUES ($1,$2,'ok')`,[token.id,action]);
  await db.query('UPDATE maker_tokens SET use_count=use_count+1,first_used_at=coalesce(first_used_at,now()) WHERE id=$1',[token.id]);
}
async function subject(db:DB,token:MakerToken) {
  if(!token.subject_id)throw missing();
  if(token.subject_type==='availability_request'||token.subject_type==='order_mfy') {
    const item=await one<{id:string;status:string;title:string;buyer_total_paise:number;maker_payout_paise:number;spec_card:unknown;due_at:Date}>(db,`
      SELECT o.id,o.status,t.title,s.buyer_total_paise::float8,s.maker_payout_paise::float8,s.spec_card,o.response_due_at AS due_at
      FROM orders o JOIN order_terms_snapshots s ON s.id=o.terms_snapshot_id JOIN listing_terms_versions t ON t.id=s.listing_terms_version_id
      WHERE o.maker_id=$1 AND o.id=CASE WHEN $3='order_mfy' THEN $2::uuid ELSE (SELECT order_id FROM availability_requests WHERE id=$2) END`,
      [token.maker_id,token.subject_id,token.subject_type]);
    if(!item)throw missing();
    const pending=item.due_at.getTime()>Date.now()&&['availability_pending','awaiting_maker_acceptance'].includes(item.status);
    return {...item,kind:token.subject_type,allowedActions:pending?['accept','decline','callback']:[]};
  }
  if(token.subject_type==='commission_turn') {
    const item=await one(db,`SELECT c.id,'Commission brief' AS title,c.status,b.object_use AS brief,t.translated_text AS reply
      FROM commissions c JOIN LATERAL (SELECT object_use FROM commission_briefs WHERE commission_id=c.id ORDER BY brief_version DESC LIMIT 1) b ON true
      LEFT JOIN thread_turns t ON t.id=$2 AND t.review_status<>'pending_human_review'
      WHERE c.maker_id=$1 AND (c.id=$2 OR t.commission_id=c.id)`,[token.maker_id,token.subject_id]);
    if(!item)throw missing();
    return {...item,kind:'commission_turn',allowedActions:['callback']};
  }
  throw missing();
}
export async function makerToday(makerId:string) {
  const [orders,tasks,commissions]=await Promise.all([
    pool.query(`SELECT o.id,o.order_no,o.order_type,o.status,o.is_simulated,t.title,
      s.buyer_total_paise::float8,s.maker_payout_paise::float8,s.spec_card,
      CASE WHEN o.status IN ('availability_pending','awaiting_maker_acceptance') AND o.response_due_at>clock_timestamp()
        THEN ARRAY['accept','decline','callback'] ELSE ARRAY[]::text[] END AS allowed_actions FROM orders o
      JOIN order_terms_snapshots s ON s.id=o.terms_snapshot_id JOIN listing_terms_versions t ON t.id=s.listing_terms_version_id
      WHERE o.maker_id=$1 AND o.status NOT IN ('cancelled','expired','timed_out','declined') ORDER BY o.created_at DESC LIMIT 100`,[makerId]),
    pool.query(`SELECT id,kind,status,due_at FROM tasks WHERE maker_id=$1 AND status IN ('open','in_progress') ORDER BY due_at NULLS LAST`,[makerId]),
    pool.query(`SELECT c.id,c.commission_no,c.status,c.is_simulated,p.id AS proposal_id,p.version_no,p.status AS proposal_status,p.maker_readback_at,
      p.deliverable_text,p.buyer_total_paise::float8,p.advance_paise::float8,p.balance_paise::float8,p.making_days,p.dispatch_days,
      p.materials_text,p.dimensions_text,p.handmade_variation_text
      FROM commissions c LEFT JOIN proposals p ON p.id=c.current_proposal_id
      WHERE c.maker_id=$1 AND c.status NOT IN ('draft','withdrawn','expired','cancelled','declined') ORDER BY c.created_at DESC LIMIT 100`,[makerId]),
  ]);
  return {orders:orders.rows,tasks:tasks.rows,commissions:commissions.rows};
}
function otpHash(challenge:string,code:string) {
  return createHmac('sha256',process.env.SESSION_SECRET ?? 'karigar-local-session-otp-secret').update(challenge).update(':').update(code).digest();
}

@Controller('m')
export class MakerTokensController {
  @Post('redeem') @HttpCode(200)
  async redeem(@Req() req:Request,@Res({passthrough:true}) res:Response,@Body() input:unknown) {
    const {token}=parse(z.object({token:rawToken}).strict(),input);
    const scope=await makerAccess(req,token,[1,2]);
    await transaction(async db=>{
      await recordUse(db,scope,'redeem');await audit(db,{actor:'maker_token',actorId:scope.id,action:'token.redeem',entity:'maker',id:scope.maker_id,req});
    });
    if(scope.tier===2)res.cookie('karigar_maker',token,{httpOnly:true,secure:isProduction(),sameSite:'strict',path:'/',expires:scope.expires_at});
    return {tier:scope.tier,maker:{display_name:scope.display_name,language:scope.language},scope:scope.purpose};
  }
  @Get('today')
  async today(@Req() req:Request) {
    const token=await makerAccess(req,undefined,[2]);
    return {maker:{display_name:token.display_name,language:token.language},...await makerToday(token.maker_id)};
  }
  @Get('orders/:id')
  async order(@Req() req:Request,@Param('id') raw:string) {
    const token=await makerAccess(req,undefined,[2]),id=parse(uuid,raw);
    const data=await makerToday(token.maker_id);
    const order=data.orders.find(item=>item.id===id);
    if(!order)throw missing();
    return {order};
  }
  @Post('orders/:id/respond') @HttpCode(200)
  async respondToday(@Req() req:Request,@Param('id') raw:string,@Body() body:unknown) {
    const token=await makerAccess(req,undefined,[2],'respond_requests'),id=parse(uuid,raw);
    const {decision}=parse(z.object({decision:z.enum(['accept','decline','callback'])}).strict(),body);
    return transaction(db=>idempotent(db,req,'token:'+token.id,async()=>{
      const live=checked(await one<MakerToken>(db,tokenProjection+' WHERE t.id=$1 FOR UPDATE OF t',[token.id]),[2],'respond_requests');
      const order=await one<{order_type:string;request_id:string|null;status:string;eligible:boolean}>(db,`
        SELECT o.order_type,a.id AS request_id,o.status,o.response_due_at>clock_timestamp() AS eligible
        FROM orders o LEFT JOIN availability_requests a ON a.order_id=o.id WHERE o.id=$1 AND o.maker_id=$2 FOR UPDATE OF o`,[id,live.maker_id]);
      if(!order)throw missing();
      if(!order.eligible || !['availability_pending','awaiting_maker_acceptance'].includes(order.status))throw conflict('This request is no longer pending.');
      if(decision==='callback') {
        const task=await callbackTask(db,live.maker_id);
        await audit(db,{actor:'maker_token',actorId:live.id,action:'request.callback',entity:'task',id:task?.id,req,simulated:true});
      } else {
        const recorded=await makerResponse(db,{subject:order.request_id?'availability_request':'order_mfy',id:order.request_id??id,
          result:decision==='accept'?'accepted':'declined',source:'token',sourceId:live.id,makerId:live.maker_id});
        if(!recorded)throw conflict('This request has expired or already received a response.');
      }
      await recordUse(db,live,'order.respond');
      return {recorded:true};
    }));
  }
  @Get('requests/:token')
  async request(@Req() req:Request,@Param('token') raw:string) {
    const token=await makerAccess(req,raw,[1]);
    return {request:await subject(pool,token),maker:{display_name:token.display_name,language:token.language},is_simulated:true};
  }
  @Post('requests/:token/respond') @HttpCode(200)
  async respond(@Req() req:Request,@Param('token') raw:string,@Body() body:unknown) {
    const token=await makerAccess(req,raw,[1],'respond_requests');
    const {decision}=parse(z.object({decision:z.enum(['accept','decline'])}).strict(),body);
    return transaction(db=>idempotent(db,req,'token:'+token.id,async()=>{
      const live=checked(await one<MakerToken>(db,tokenProjection+' WHERE t.id=$1 FOR UPDATE OF t',[token.id]),[1],'respond_requests');
      if(!live.subject_id || (live.subject_type!=='availability_request'&&live.subject_type!=='order_mfy'))throw denied();
      const accepted=await makerResponse(db,{subject:live.subject_type,id:live.subject_id,source:'token',sourceId:live.id,
        makerId:live.maker_id,result:decision==='accept'?'accepted':'declined'});
      if(!accepted)throw conflict('This request has expired or already received a response.');
      await recordUse(db,live,'request.respond');
      return {recorded:true};
    }));
  }
  @Post('requests/:token/callback')
  async callback(@Req() req:Request,@Param('token') raw:string) {
    const token=await makerAccess(req,raw,[1],'respond_requests');
    return transaction(db=>idempotent(db,req,'token:'+token.id,async()=>{
      await subject(db,token);
      const task=await callbackTask(db,token.maker_id);
      await recordUse(db,token,'request.callback');
      await audit(db,{actor:'maker_token',actorId:token.id,action:'request.callback',entity:'task',id:task?.id,req,simulated:true});
      return {requested:true};
    }));
  }
  @Post('approve/start') @HttpCode(202)
  async challenge(@Req() req:Request,@Body() body:unknown) {
    const token=await makerAccess(req,undefined,[2],'approve_terms');
    const input=parse(z.object({subject_type:z.literal('commission_proposal'),subject_id:uuid,subject_version:z.number().int().positive(),method:z.enum(['otp_simulated','call_keypad','call_voice'])}).strict(),body);
    await rateLimit(req,'maker-approval-start',token.id,6,900);
    if(token.delegation_id)throw denied();
    return transaction(db=>idempotent(db,req,'token:'+token.id,async()=>{
      const cfg=await requireConfig(db,['approvals.enabled_methods','tokens.binding_ttl_min'],req);
      if(!(cfg['approvals.enabled_methods'] as string[]).includes(input.method)) throw new ApiError('APPROVAL_METHOD_DISABLED',403,'This approval method is disabled.');
      const p=await one<{id:string}>(db,`SELECT p.id FROM proposals p JOIN commissions c ON c.id=p.commission_id WHERE p.id=$1
        AND c.maker_id=$2 AND c.current_proposal_id=p.id AND c.status='proposal_sent'`,[input.subject_id,token.maker_id]);
      if(!p)throw missing();
      const proposal=await proposalForLock(db,p.id,input.subject_version);
      const challenge=randomUUID();
      const code=String(randomInt(100000,1000000));
      await db.query(`INSERT INTO maker_tokens(id,tier,token_hash,maker_id,purpose,subject_type,subject_id,subject_version,
        second_step_method,issued_by_type,expires_at,max_uses) VALUES ($1,3,$2,$3,'binding_approval',$4,$5,$6,$7,'maker',
        now()+$8*interval '1 minute',1)`,[challenge,input.method==='otp_simulated'?otpHash(challenge,code):sha256(randomToken()),
        token.maker_id,input.subject_type,input.subject_id,input.subject_version,input.method,cfg['tokens.binding_ttl_min']]);
      if (input.method!=='otp_simulated') {
        const hi=token.language==='hi';
        const details=[(hi?'प्रस्ताव का संस्करण ':'Proposal version ')+proposal.version_no,proposal.deliverable_text,
          (hi?'कुल राशि ₹':'Total ₹')+Number(proposal.buyer_total_paise)/100,
          (hi?'अग्रिम राशि ₹':'Advance ₹')+Number(proposal.advance_paise)/100,
          (hi?'शेष राशि ₹':'Balance ₹')+Number(proposal.balance_paise)/100,(hi?'बनाने के दिन ':'Making days ')+proposal.making_days].join('. ');
        await enqueueContact(db,{makerId:token.maker_id,subject:'proposal_approval',id:challenge,script:'approval.confirm.v1',details});
        await audit(db,{actor:'maker_token',actorId:token.id,action:'approval.challenge',entity:'proposal',id:p.id,req,simulated:true});
        return {challenge_id:challenge,is_simulated:true};
      }
      const msg=await one<{id:string}>(db,`INSERT INTO messages(channel,recipient_type,recipient_id,to_address,template_ref,language,body_rendered,
        subject_type,subject_id,provider,is_simulated) SELECT 'sms','maker',m.id,p.phone_e164,'approval.otp.v1',m.primary_language,$2,
        'maker_token',$3,'simulated',true FROM makers m JOIN maker_private p ON p.maker_id=m.id WHERE m.id=$1 AND p.phone_e164 IS NOT NULL RETURNING id`,
        [token.maker_id,(token.language==='hi'?'मंज़ूरी कोड: ':'Approval code: ')+code,challenge]);
      if(!msg)throw conflict('A maker contact is required for this approval.');
      await db.query('UPDATE maker_tokens SET delivery_message_id=$2 WHERE id=$1',[challenge,msg.id]);
      await emit(db,'comms.send_message','message',msg.id);
      await audit(db,{actor:'maker_token',actorId:token.id,action:'approval.challenge',entity:'proposal',id:p.id,req,simulated:true});
      return {challenge_id:challenge,is_simulated:true};
    }));
  }
  @Post('approve') @HttpCode(200)
  async approve(@Req() req:Request,@Body() body:unknown) {
    const token=await makerAccess(req,undefined,[2],'approve_terms');
    if(token.delegation_id)throw denied();
    const input=parse(z.object({challenge_id:uuid,subject_type:z.literal('commission_proposal'),subject_id:uuid,
      subject_version:z.number().int().positive(),code:z.string().regex(/^\d{6}$/)}).strict(),body);
    await rateLimit(req,'otp-check',input.challenge_id,6,1200);
    return transaction(db=>idempotent(db,req,'token:'+token.id,async()=>{
      const config=await requireConfig(db,['approvals.enabled_methods'],req);
      if(!(config['approvals.enabled_methods'] as string[]).includes('otp_simulated'))throw new ApiError('APPROVAL_METHOD_DISABLED',403,'This approval method is disabled.');
      const challenge=checked(await one<MakerToken>(db,tokenProjection+' WHERE t.id=$1 AND t.maker_id=$2 FOR UPDATE OF t',[input.challenge_id,token.maker_id]),[3],'approve_terms');
      if(challenge.second_step_method!=='otp_simulated'||!equal(challenge.token_hash,otpHash(input.challenge_id,input.code)))throw new ApiError('TOKEN_INVALID',401,'The approval code is invalid.');
      if(challenge.subject_type!==input.subject_type||challenge.subject_id!==input.subject_id||challenge.subject_version!==input.subject_version) {
        throw new ApiError('APPROVAL_VERSION_MISMATCH',409,'This approval covers a different version.');
      }
      const c=await one<{id:string}>(db,`SELECT id FROM commissions WHERE current_proposal_id=$1 AND maker_id=$2 AND status='proposal_sent' FOR UPDATE`,
        [input.subject_id,token.maker_id]);
      if(!c)throw new ApiError('APPROVAL_VERSION_MISMATCH',409,'The proposal has changed.');
      const p=await proposalForLock(db,input.subject_id,input.subject_version);
      const locked=await recordProposalApproval(db,{proposal:p,commissionId:c.id,makerId:token.maker_id,tokenId:challenge.id});
      await recordUse(db,challenge,'proposal.approve');
      return {both_approved:locked,is_simulated:true};
    }));
  }
}

@Controller('staff')
export class StaffTokensController {
  @Post('makers/:id/tokens')
  async issue(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw);
    parse(z.object({tier:z.literal(2),purpose:z.literal('simple_view')}).strict(),input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const m=await one<{area_id:string;primary_language:string;phone_e164:string}>(db,`SELECT m.area_id,m.primary_language,p.phone_e164
        FROM makers m JOIN maker_private p ON p.maker_id=m.id AND p.phone_e164 IS NOT NULL WHERE m.id=$1`,[id]);
      if(!m || !await areaAccess(db,actor,m.area_id))throw missing();
      const config=await requireConfig(db,['tokens.simple_view_ttl_d'],req);
      const rawToken=randomToken();
      const token=(await one<{id:string}>(db,`INSERT INTO maker_tokens(tier,token_hash,maker_id,purpose,issued_by_type,issued_by_id,expires_at)
        VALUES (2,$1,$2,'simple_view','staff',$3,now()+$4*interval '1 day') RETURNING id`,[sha256(rawToken),id,actor.id,config['tokens.simple_view_ttl_d']]))!;
      const msg=(await one<{id:string}>(db,`INSERT INTO messages(channel,recipient_type,recipient_id,to_address,template_ref,language,body_rendered,subject_type,subject_id,provider,is_simulated)
        VALUES ('sms','maker',$1,$2,'maker.simple.v1',$3,$4,'maker_token',$5,'simulated',true) RETURNING id`,
        [id,m.phone_e164,m.primary_language,(process.env.PUBLIC_WEB_ORIGIN??'http://localhost:3000')+'/m/auth#'+rawToken,token.id]))!;
      await db.query('UPDATE maker_tokens SET delivery_message_id=$2 WHERE id=$1',[token.id,msg.id]);
      await emit(db,'comms.send_message','message',msg.id);
      await audit(db,{actor:'staff',actorId:actor.id,action:'maker_token.issue',entity:'maker',id,req,simulated:true});
      return {token_id:token.id,is_simulated:true,...(!isProduction()?{local_link:(process.env.PUBLIC_WEB_ORIGIN??'http://localhost:3000')+'/m/auth#'+rawToken}:{})};
    }));
  }
  @Post('tokens/:id/revoke')
  async revoke(@Req() req:Request,@Param('id') raw:string) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw);
    return transaction(async db=>{
      const token=await one<{area_id:string}>(db,`SELECT m.area_id FROM maker_tokens t JOIN makers m ON m.id=t.maker_id WHERE t.id=$1 FOR UPDATE OF t`,[id]);
      if(!token||!await areaAccess(db,actor,token.area_id))throw missing();
      await db.query('UPDATE maker_tokens SET revoked_at=now(),revoked_by=$2 WHERE id=$1 AND revoked_at IS NULL',[id,actor.id]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'maker_token.revoke',entity:'maker_token',id,req});
      return {revoked:true};
    });
  }
}
