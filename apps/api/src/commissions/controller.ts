import { Body,Controller,Get,HttpCode,Param,Post,Req } from '@nestjs/common';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { shipTo } from '@karigar/shared';
import { type DB,one,json,pool,transaction } from '../common/db';
import { ApiError,conflict,missing,parse } from '../common/http';
import { audit,idempotent,requireConfig,uuid } from '../common/policy';
import { buyer } from '../iam/auth';
import { enqueueContact } from '../comms/enqueue';
import { translationPort } from '../comms/ports';
import { createPayment } from '../payments/service';
import { openCase } from '../cases/service';
import { addTurn,recordProposalApproval } from './call-results';
import { issueImageLink } from './images';

type Commission={id:string;maker_id:string;buyer_id:string;commission_no:string;status:string;current_proposal_id:string|null;agreed_proposal_id:string|null;
  maker_language:string;maker_name:string;references_reviewed_at:Date|null;is_simulated:boolean;version:number};
export async function buyerCommission(db:DB,id:string,buyer:string,lock=false) {
  const row=await one<Commission>(db,`SELECT c.id,c.maker_id,c.buyer_id,c.commission_no,c.status,c.current_proposal_id,c.agreed_proposal_id,
    c.version,c.is_simulated,c.references_reviewed_at,m.primary_language AS maker_language,m.display_name AS maker_name
    FROM commissions c JOIN makers m ON m.id=c.maker_id WHERE c.id=$1 AND c.buyer_id=$2 ${lock?'FOR UPDATE OF c':''}`,[id,buyer]);
  if (!row) throw missing();
  return row;
}
export type Proposal=Parameters<typeof recordProposalApproval>[1]['proposal'] & {status:string;expires_at:Date|null;maker_readback_at:Date|null};
export async function proposalForLock(db:DB,id:string,v:number) {
  const proposal=await one<Proposal>(db,`SELECT id,version_no,status,expires_at,deliverable_text,artwork_price_paise,advance_paise,balance_paise,buyer_total_paise,
    making_days,language_buyer,language_maker,cancellation_terms,maker_readback_at FROM proposals WHERE id=$1 AND version_no=$2 FOR UPDATE`,[id,v]);
  if (!proposal || !['sent','buyer_approved','both_approved'].includes(proposal.status)) {
    throw new ApiError('APPROVAL_VERSION_MISMATCH',409,'The proposal has changed. Review the current version before approving.');
  }
  if (proposal.expires_at && proposal.expires_at.getTime()<=Date.now()) throw conflict('This proposal has expired.');
  return proposal;
}
const commissionKeys=['commission.quote_expiry_h','commission.cancellation_templates','commission.advance_range','comms.retry_policy','comms.language_quality_signoff'];

@Controller('commissions')
export class CommissionsController {
  @Get()
  async list(@Req() req:Request) {
    const actor=await buyer(req);
    const {rows}=await pool.query(`SELECT c.id,c.commission_no,c.status,c.is_simulated,m.display_name AS maker_name
      FROM commissions c JOIN makers m ON m.id=c.maker_id WHERE c.buyer_id=$1 ORDER BY c.created_at DESC LIMIT 100`,[actor.id]);
    return {items:rows};
  }

  @Post()
  async create(@Req() req:Request,@Body() input:unknown) {
    const actor=await buyer(req);
    const data=parse(z.object({ maker_slug:uuid,brief:z.object({text:z.string().trim().min(10).max(4000),language:z.enum(['hi','en']),
      dimensions:z.string().max(200).optional(),materials:z.string().max(200).optional(),needed_by:z.iso.date().optional(),
      budget_min:z.number().int().nonnegative().optional(),budget_max:z.number().int().nonnegative().optional()}),
      image_ids:z.array(uuid).max(0).optional(),ship_to:shipTo.optional(),
    }).strict(),input);
    if (data.brief.budget_max!==undefined && data.brief.budget_min!==undefined && data.brief.budget_max<data.brief.budget_min) throw conflict('The maximum budget must be at least the minimum.');
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      await requireConfig(db,data.ship_to?[...commissionKeys,'shipping.serviceable_pincodes']:commissionKeys,req);
      const maker=await one(db,`SELECT m.id FROM makers m JOIN maker_public p ON p.id=m.id JOIN areas a ON a.id=m.area_id
        WHERE m.id=$1 AND m.accepts_commissions AND a.in_pilot AND m.commission_open_limit >
        (SELECT count(*) FROM commissions WHERE maker_id=m.id AND status IN ('request_sent','maker_interested','proposal_sent','both_approved_advance_due','in_progress','ready','dispatched')) FOR UPDATE OF m`,[data.maker_slug]);
      if (!maker) throw conflict('This maker cannot take another commission at present.');
      if (data.ship_to && !await one(db,'SELECT pincode FROM serviceable_pincodes WHERE pincode=$1 AND delivery_supported',[data.ship_to.pincode])) {
        throw new ApiError('PIN_NOT_SERVICEABLE',422,'Karigar does not deliver to this pincode.');
      }
      const id=randomUUID();
      await db.query(`INSERT INTO commissions(id,commission_no,buyer_id,maker_id,ship_to,ship_pincode,is_simulated)
        VALUES ($1,$2,$3,$4,$5,$6,true)`,[id,'K-C-'+id.slice(0,8).toUpperCase(),actor.id,data.maker_slug,
        data.ship_to?json(data.ship_to):null,data.ship_to?.pincode ?? null]);
      await db.query(`INSERT INTO commission_briefs(commission_id,object_use,language,dimensions_text,material_text,desired_date,budget_min_paise,
        budget_max_paise,source,buyer_confirmed_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'form',now())`,[id,data.brief.text,data.brief.language,
        data.brief.dimensions ?? null,data.brief.materials ?? null,data.brief.needed_by ?? null,data.brief.budget_min ?? null,data.brief.budget_max ?? null]);
      await audit(db,{actor:'user',actorId:actor.id,action:'commission.create',entity:'commission',id,req,simulated:true});
      return {commission:{id,status:'draft',is_simulated:true}};
    }));
  }
  @Post(':id/confirm-brief')
  @HttpCode(200)
  async confirm(@Req() req:Request,@Param('id') raw:string) {
    const actor=await buyer(req);
    const id=parse(uuid,raw);
    const initial=await buyerCommission(pool,id,actor.id);
    const original=await one<{object_use:string;language:string;dimensions_text:string|null;material_text:string|null;desired_date:string|null;budget_min_paise:string|null;budget_max_paise:string|null}>(pool,`
      SELECT object_use,language,dimensions_text,material_text,desired_date,budget_min_paise,budget_max_paise
      FROM commission_briefs WHERE commission_id=$1 ORDER BY brief_version DESC LIMIT 1`,[id]);
    if (!original) throw missing();
    const translated=await translationPort.translate({text:[original.object_use,original.dimensions_text,original.material_text,original.desired_date,
      original.budget_min_paise && 'Minimum budget (paise) '+original.budget_min_paise,
      original.budget_max_paise && 'Maximum budget (paise) '+original.budget_max_paise].filter(Boolean).join('. '),
      from:original.language,to:initial.maker_language});
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const c=await buyerCommission(db,id,actor.id,true);
      if (c.status!=='draft') throw conflict();
      await requireConfig(db,commissionKeys,req);
      await db.query(`UPDATE commissions SET status='request_sent' WHERE id=$1`,[id]);
      await enqueueContact(db,{makerId:c.maker_id,id,subject:'commission_turn',script:'commission.brief.v1',purpose:'commission_turn',details:translated.text});
      await issueImageLink(db,c);
      await db.query(`INSERT INTO notifications(maker_id,kind,title,body,link,subject_type,subject_id)
        VALUES ($1,'request','New commission brief',$2,'/studio','commission',$3)`,[c.maker_id,original.object_use.slice(0,240),id]);
      await audit(db,{actor:'user',actorId:actor.id,action:'commission.confirm_brief',entity:'commission',id,req,simulated:true});
      return {status:'request_sent',is_simulated:true};
    }));
  }
  @Get(':id')
  async get(@Req() req:Request,@Param('id') raw:string) {
    const actor=await buyer(req);
    const id=parse(uuid,raw);
    const c=await buyerCommission(pool,id,actor.id);
    const [brief,turns,proposal]=await Promise.all([
      one(pool,`SELECT object_use,dimensions_text,material_text,language FROM commission_briefs WHERE commission_id=$1 ORDER BY brief_version DESC LIMIT 1`,[id]),
      this.listTurns(id),
      c.current_proposal_id?one(pool,`SELECT p.id,p.version_no,p.status,p.deliverable_text,p.buyer_total_paise::float8,
        p.advance_paise::float8,p.balance_paise::float8,p.making_days,p.expires_at,
        ARRAY(SELECT party FROM proposal_approvals WHERE proposal_id=p.id ORDER BY party) AS locks
        FROM proposals p WHERE p.id=$1 AND p.status IN ('sent','buyer_approved','both_approved','expired')`,[c.current_proposal_id]):undefined,
    ]);
    const allowedActions=['help'];
    if (c.status==='draft') allowedActions.push('confirm_brief');
    if (['request_sent','maker_interested','proposal_sent','both_approved_advance_due','in_progress','ready'].includes(c.status)) allowedActions.push('turn');
    if (['request_sent','maker_interested'].includes(c.status)) allowedActions.push('withdraw');
    if (c.status==='proposal_sent' && proposal?.status==='sent' && (!proposal.expires_at || proposal.expires_at.getTime()>Date.now())) allowedActions.push('approve');
    if (c.status==='both_approved_advance_due') allowedActions.push('pay_advance');
    const [milestones,payments]=await Promise.all([
      pool.query(`SELECT id,kind,note,occurred_at FROM milestones WHERE commission_id=$1 AND shown_to_buyer ORDER BY occurred_at`,[id]),
      pool.query(`SELECT id,subject_type,status,amount_paise::float8 FROM payments WHERE commission_id=$1 ORDER BY created_at DESC`,[id]),
    ]);
    if(c.status==='ready'&&!payments.rows.some(p=>p.subject_type==='commission_balance'&&p.status==='succeeded'))allowedActions.push('pay_balance');
    return {commission:{id,commission_no:c.commission_no,status:c.status,maker_name:c.maker_name,is_simulated:c.is_simulated,
      version:c.version,brief,thread:turns,current_proposal:proposal ?? null,allowedActions,milestones:milestones.rows,payments:payments.rows}};
  }
  private async listTurns(id:string) {
    const {rows}=await pool.query(`SELECT t.id,t.seq,t.speaker,t.original_language,t.review_status,
      CASE WHEN t.review_status='pending_human_review' THEN NULL ELSE t.original_text END AS original_text,
      CASE WHEN t.review_status='pending_human_review' THEN NULL ELSE t.translated_text END AS translated_text,
      t.translated_language,coalesce(tr.is_simulated,false) AS is_simulated,t.created_at
      FROM thread_turns t LEFT JOIN translations tr ON tr.id=t.translation_id WHERE t.commission_id=$1 ORDER BY t.seq`,[id]);
    return rows;
  }
  @Get(':id/turns')
  async turns(@Req() req:Request,@Param('id') raw:string) {
    const actor=await buyer(req);
    const id=parse(uuid,raw);
    await buyerCommission(pool,id,actor.id);
    return {items:await this.listTurns(id)};
  }
  @Post(':id/turns')
  async reply(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await buyer(req);
    const id=parse(uuid,raw);
    const data=parse(z.object({text:z.string().trim().min(1).max(4000),language:z.enum(['hi','en'])}).strict(),input);
    const initial=await buyerCommission(pool,id,actor.id);
    const translated=await translationPort.translate({text:data.text,from:data.language,to:initial.maker_language});
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const c=await buyerCommission(db,id,actor.id,true);
      if (!['request_sent','maker_interested','proposal_sent','both_approved_advance_due','in_progress','ready'].includes(c.status)) throw conflict();
      const turn=await addTurn(db,{commissionId:id,makerId:c.maker_id,speaker:'buyer',text:data.text,
        language:data.language,target:c.maker_language,translated});
      if (!turn.quarantine) await enqueueContact(db,{makerId:c.maker_id,id:turn.id,subject:'commission_turn',script:'commission.reply.v1',
        purpose:'commission_turn',details:translated.text});
      if(!turn.quarantine)await db.query(`INSERT INTO notifications(maker_id,kind,title,body,link,subject_type,subject_id)
        VALUES ($1,'request','New buyer message',$2,'/studio','commission',$3)`,[c.maker_id,data.text.slice(0,240),id]);
      await audit(db,{actor:'user',actorId:actor.id,action:'commission.turn',entity:'thread_turn',id:turn.id,req,simulated:true});
      return {turn_id:turn.id,review_status:turn.quarantine?'pending_human_review':'not_required',is_simulated:true};
    }));
  }
  @Post(':id/withdraw') @HttpCode(200)
  async withdraw(@Req() req:Request,@Param('id') raw:string) {
    const actor=await buyer(req);
    const id=parse(uuid,raw);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const c=await buyerCommission(db,id,actor.id,true);
      if (!['request_sent','maker_interested'].includes(c.status)) throw conflict();
      await db.query(`UPDATE commissions SET status='withdrawn' WHERE id=$1`,[id]);
      await audit(db,{actor:'user',actorId:actor.id,action:'commission.withdraw',entity:'commission',id,req,simulated:true});
      return {status:'withdrawn'};
    }));
  }
  @Post(':id/proposals/:v/approve') @HttpCode(200)
  async approve(@Req() req:Request,@Param('id') raw:string,@Param('v') version:string,@Body() input:unknown) {
    const actor=await buyer(req);
    const id=parse(uuid,raw);
    const v=parse(z.coerce.number().int().positive(),version);
    parse(z.object({statement_ack:z.literal(true)}).strict(),input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const c=await buyerCommission(db,id,actor.id,true);
      if (!c.current_proposal_id || !['proposal_sent','both_approved_advance_due'].includes(c.status)) throw conflict();
      const proposal=await proposalForLock(db,c.current_proposal_id,v);
      const agreed=await recordProposalApproval(db,{proposal,commissionId:id,makerId:c.maker_id,buyerId:actor.id});
      return {both_approved:agreed,is_simulated:true};
    }));
  }
  @Post(':id/advance/pay') @HttpCode(202)
  async advance(@Req() req:Request,@Param('id') raw:string) {
    const actor=await buyer(req);
    const id=parse(uuid,raw);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async key=>{
      const c=await buyerCommission(db,id,actor.id,true);
      const config=await requireConfig(db,['payments.provider','fees.schedule_id'],req);
      if (config['payments.provider']!=='simulated' || c.status!=='both_approved_advance_due' || !c.agreed_proposal_id) throw conflict();
      const proposal=await one<{advance_paise:string;expires_at:Date|null}>(db,`SELECT advance_paise,expires_at FROM proposals WHERE id=$1 AND status='both_approved'`,[c.agreed_proposal_id]);
      if (!proposal || (proposal.expires_at && proposal.expires_at.getTime()<=Date.now())) throw conflict('The advance payment window has ended.');
      const payment=await createPayment(db,{subject:'commission_advance',id,payer:actor.id,total:Number(proposal.advance_paise),expiresAt:proposal.expires_at,idempotencyKey:key});
      await audit(db,{actor:'user',actorId:actor.id,action:'commission.advance',entity:'payment',id:payment.id,req,simulated:true});
      return {payment};
    }));
  }
  @Post(':id/balance/pay') @HttpCode(202)
  async balance(@Req() req:Request,@Param('id') raw:string) {
    const actor=await buyer(req),id=parse(uuid,raw);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async key=>{
      const c=await buyerCommission(db,id,actor.id,true);
      const cfg=await requireConfig(db,['payments.provider','fees.schedule_id'],req);
      if(c.status!=='ready'||!c.agreed_proposal_id||cfg['payments.provider']!=='simulated')throw conflict('The balance is payable when the commission is ready.');
      const proposal=await one<{balance_paise:string}>(db,'SELECT balance_paise FROM proposals WHERE id=$1',[c.agreed_proposal_id]);
      if(!proposal||Number(proposal.balance_paise)<=0)throw conflict('There is no balance due.');
      const payment=await createPayment(db,{subject:'commission_balance',id,payer:actor.id,total:Number(proposal.balance_paise),expiresAt:null,idempotencyKey:key});
      return {payment};
    }));
  }
  @Post(':id/help')
  async help(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await buyer(req);
    const id=parse(uuid,raw);
    const data=parse(z.object({reason:z.string().trim().min(4).max(2500)}),input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const c=await buyerCommission(db,id,actor.id,true);
      const case_id=await openCase(db,{kind:'general_enquiry',origin:'commission',id,actorKind:'user',actorId:actor.id,
        reason:data.reason,commissionId:id,makerId:c.maker_id});
      return {case_id};
    }));
  }
}
