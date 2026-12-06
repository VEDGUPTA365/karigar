import { Body,Controller,Get,Param,Post,Req,UploadedFile,UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { type DB,json,one,pool,transaction } from '../common/db';
import { conflict,invalid,missing,parse } from '../common/http';
import { audit,idempotent,requireConfig,uuid } from '../common/policy';
import { type ImageUpload,prepareImage,recordImage,uploadLimits } from '../common/media';
import { buyer,staff,type Actor } from '../iam/auth';
import { areaAccess } from '../cases/controller';
import { enqueueContact } from '../comms/enqueue';
import { createPayment } from '../payments/service';
import { buyerCommission } from './controller';

type Brief={id:string;commission_id:string;brief_id:string;maker_id:string;area_id:string;status:string;delivered_at:Date|null;
  payment_id:string|null;task_id:string|null;fee_paise:string};
async function fieldBrief(db:DB,actor:Actor,id:string,lock=false) {
  const row=await one<Brief>(db,`SELECT v.id,v.commission_id,v.brief_id,c.maker_id,m.area_id,v.status,v.delivered_at,v.payment_id,
    v.fee_paise,v.task_id FROM visual_brief_deliveries v JOIN commissions c ON c.id=v.commission_id JOIN makers m ON m.id=c.maker_id
    WHERE v.id=$1 ${lock?'FOR UPDATE OF v':''}`,[id]);
  if(!row||!await areaAccess(db,actor,row.area_id))throw missing();
  return row;
}
@Controller()
export class VisualBriefController {
  @Get('commissions/:id/visual-brief')
  async get(@Req() req:Request,@Param('id') raw:string) {
    const actor=await buyer(req),id=parse(uuid,raw);
    await buyerCommission(pool,id,actor.id);
    const visual=await one(pool,`SELECT v.id,v.status,v.fee_paise::float8,v.prepared_at,v.delivered_at,v.reviewed_at,v.failure_reason,
      p.status AS payment_status,coalesce(p.is_simulated,false) AS is_simulated FROM visual_brief_deliveries v
      LEFT JOIN payments p ON p.id=v.payment_id WHERE v.commission_id=$1`,[id]);
    const config=await pool.query<{key:string;status:string;value:unknown}>(`SELECT key,status,value FROM config_parameters
      WHERE key IN ('fees.visual_brief','commission.print_service_area')`);
    const fee=config.rows.find(item=>item.key==='fees.visual_brief');
    const cfgArea=config.rows.find(item=>item.key==='commission.print_service_area');
    const maker=await one<{id:string;code:string}>(pool,`SELECT a.id,a.code FROM areas a JOIN makers m ON m.area_id=a.id JOIN commissions c ON c.maker_id=m.id WHERE c.id=$1`,[id]);
    const imageCount=await one<{n:number}>(pool,`SELECT count(*)::int AS n FROM brief_images i JOIN commission_briefs b ON b.id=i.brief_id WHERE b.commission_id=$1`,[id]);
    const areaValues=Array.isArray(cfgArea?.value)?cfgArea.value:[];
    const feeAmount=typeof fee?.value==='number'?fee.value:(fee?.value as {fee_paise?:number}|null)?.fee_paise;
    const hasPaid=!!visual && ['fee_paid','prepared','delivered','reviewing','reviewed_with_maker','fee_refunded','failed'].includes(visual.status);
    return {visual:visual??null,quote:feeAmount && maker && areaValues.some(area=>area===maker.id||area===maker.code) && (imageCount?.n ?? 0)>0
      ? {fee_paise:feeAmount,is_test:fee?.status==='TEST_VALUE'||cfgArea?.status==='TEST_VALUE'} : null,allowedActions:hasPaid?[]:['order_printout']};
  }

  @Post('commissions/:id/visual-brief')
  async request(@Req() req:Request,@Param('id') raw:string,@Body() body:unknown) {
    const actor=await buyer(req),id=parse(uuid,raw);
    const input=parse(z.object({approved_images:z.array(uuid).min(1).max(8),acknowledge_delivery_terms:z.literal(true)}).strict(),body);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async key=>{
      const c=await buyerCommission(db,id,actor.id,true);
      if(!['draft','request_sent','maker_interested'].includes(c.status))throw conflict('A visual brief must be selected before a proposal is offered.');
      const config=await requireConfig(db,['fees.visual_brief','commission.print_service_area','payments.provider'],req);
      if(config['payments.provider']!=='simulated')throw conflict('The prototype payment provider is unavailable.');
      const maker=(await one<{id:string;code:string}>(db,`SELECT a.id,a.code FROM areas a JOIN makers m ON m.area_id=a.id WHERE m.id=$1`,[c.maker_id]))!;
      const areas=parse(z.array(z.string()).min(1),config['commission.print_service_area']);
      if(!areas.some(area=>area===maker.id||area===maker.code))throw conflict('Printed brief delivery is unavailable in this maker’s area.');
      const feeValue=config['fees.visual_brief'];
      const fee=parse(z.number().int().positive(),typeof feeValue==='number'?feeValue:(feeValue as {fee_paise:number}).fee_paise);
      const brief=(await one<{id:string}>(db,`SELECT id FROM commission_briefs WHERE commission_id=$1 ORDER BY brief_version DESC LIMIT 1`,[id]))!;
      const {rows}=await db.query<{media_id:string}>(`SELECT media_id FROM brief_images WHERE brief_id=$1 ORDER BY position`,[brief.id]);
      if(rows.length!==input.approved_images.length||rows.some((row,index)=>row.media_id!==input.approved_images[index]))throw invalid('Review and approve the exact set of images in the brief.');
      let visual=await one<{id:string;status:string;fee_paise:string}>(db,'SELECT id,status,fee_paise FROM visual_brief_deliveries WHERE commission_id=$1 FOR UPDATE',[id]);
      if(!visual) {
        const visualId=randomUUID();
        const disclosure=(await one<{id:string}>(db,`INSERT INTO fee_disclosures(subject_type,subject_id,lines,total_paise,language)
          VALUES ('visual_brief',$1,$2,$3,$4) RETURNING id`,[visualId,json([{code:'reference_delivery',label:'Print and deliver the reference brief',amount_paise:fee,paid_by:'buyer'}]),
          fee,actor.preferred_language]))!;
        visual=(await one<{id:string;status:string;fee_paise:string}>(db,`INSERT INTO visual_brief_deliveries(id,commission_id,brief_id,
          fee_paise,fee_disclosure_id,buyer_approved_images_at) VALUES ($1,$2,$3,$4,$5,now()) RETURNING id,status,fee_paise`,[visualId,id,brief.id,fee,disclosure.id]))!;
      }
      if(visual.status!=='awaiting_fee')throw conflict('This visual brief already has a recorded fee.');
      const payment=await createPayment(db,{subject:'visual_brief',id:visual.id,payer:actor.id,total:Number(visual.fee_paise),expiresAt:null,idempotencyKey:key});
      await db.query('UPDATE visual_brief_deliveries SET payment_id=$2 WHERE id=$1',[visual.id,payment.id]);
      await audit(db,{actor:'user',actorId:actor.id,action:'visual_brief.purchase',entity:'visual_brief',id:visual.id,req,simulated:true});
      return {visual_brief_id:visual.id,payment};
    }));
  }
  @Post('staff/briefs/:id/evidence')
  @UseInterceptors(FileInterceptor('file',{limits:uploadLimits}))
  async evidence(@Req() req:Request,@Param('id') raw:string,@UploadedFile() file:ImageUpload|undefined) {
    const actor=await staff(req,'custody.record'),id=parse(uuid,raw);
    await fieldBrief(pool,actor,id);
    const image=await prepareImage(file);
    return transaction(async db=>{
      const media_id=await recordImage(db,image,{type:'visual_brief',id,uploadedBy:actor.id,role:'staff'});
      await audit(db,{actor:'staff',actorId:actor.id,action:'visual_brief.evidence',entity:'visual_brief',id,req});
      return {media_id};
    });
  }
  @Post('staff/briefs/:id/deliver')
  async delivery(@Req() req:Request,@Param('id') raw:string,@Body() body:unknown) {
    const actor=await staff(req,'custody.record'),id=parse(uuid,raw);
    const input=parse(z.discriminatedUnion('outcome',[z.object({outcome:z.literal('prepared')}),z.object({outcome:z.literal('delivered'),evidence_media_id:uuid}),
      z.object({outcome:z.literal('failed'),reason:z.string().trim().min(4).max(1000)})]),body);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const v=await fieldBrief(db,actor,id,true);
      if(input.outcome==='prepared'&&v.status==='fee_paid') {
        await db.query(`UPDATE visual_brief_deliveries SET status='prepared',prepared_at=now(),assigned_coordinator_id=$2 WHERE id=$1`,[id,actor.id]);
      } else if(input.outcome==='delivered'&&v.status==='prepared') {
        const media=await one(db,`SELECT id FROM media_assets WHERE id=$1 AND owner_type='visual_brief' AND owner_id=$2 AND visibility='private'`,[input.evidence_media_id,id]);
        if(!media)throw missing();
        await db.query(`UPDATE visual_brief_deliveries SET status='delivered',delivered_at=now(),delivered_by=$2,delivery_evidence_media_id=$3 WHERE id=$1`,[id,actor.id,input.evidence_media_id]);
        if(v.task_id)await db.query(`UPDATE tasks SET status='done' WHERE id=$1`,[v.task_id]);
        await enqueueContact(db,{makerId:v.maker_id,subject:'visual_brief',id,script:'brief.printout.v1'});
      } else if(input.outcome==='failed'&&['fee_paid','prepared'].includes(v.status)) {
        await db.query(`UPDATE visual_brief_deliveries SET status='failed',failure_reason=$2 WHERE id=$1`,[id,input.reason]);
        if(v.task_id)await db.query(`UPDATE tasks SET status='failed_attempt',attempts=attempts+1,last_failure_reason=$2 WHERE id=$1`,[v.task_id,input.reason]);
      } else throw conflict('The brief is not ready for that delivery action.');
      await audit(db,{actor:'staff',actorId:actor.id,action:'visual_brief.'+input.outcome,entity:'visual_brief',id,req});
      return {status:input.outcome};
    }));
  }
  @Post('staff/briefs/:id/record-review')
  async review(@Req() req:Request,@Param('id') raw:string,@Body() body:unknown) {
    const actor=await staff(req,'custody.record'),id=parse(uuid,raw);
    const {note,reviewed}=parse(z.object({note:z.string().trim().min(4).max(1000),reviewed:z.literal(true)}),body);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const v=await fieldBrief(db,actor,id,true);
      if(!reviewed || !['delivered','reviewing'].includes(v.status))throw conflict('Record successful delivery first.');
      await db.query(`UPDATE visual_brief_deliveries SET status='reviewed_with_maker',reviewed_at=now(),reviewed_note=$2 WHERE id=$1`,[id,note]);
      await db.query(`UPDATE commissions SET references_reviewed_at=now(),references_reviewed_via='printout_shown' WHERE id=$1`,[v.commission_id]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'visual_brief.review',entity:'visual_brief',id,req});
      return {reviewed:true};
    }));
  }
  @Post('staff/briefs/:id/refund')
  async refund(@Req() req:Request,@Param('id') raw:string,@Body() body:unknown) {
    const actor=await staff(req,'refunds.issue'),id=parse(uuid,raw);
    const {reason}=parse(z.object({reason:z.string().trim().min(4).max(500)}).strict(),body);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const v=await fieldBrief(db,actor,id,true);
      if(v.delivered_at || !['failed','fee_paid','prepared'].includes(v.status)||!v.payment_id)throw conflict('The print fee can only be refunded before delivery.');
      const payment=await one<{id:string;amount_paise:string;is_simulated:boolean}>(db,`SELECT id,amount_paise,is_simulated FROM payments WHERE id=$1 AND status='succeeded' FOR UPDATE`,[v.payment_id]);
      if(!payment||!payment.is_simulated)throw conflict('The successful simulated payment was not found.');
      const refund=(await one<{id:string}>(db,`INSERT INTO refunds(payment_id,kind,amount_paise,reason_code,status,approved_by,is_simulated,issued_at)
        VALUES ($1,'visual_brief',$2,'visual_brief_not_delivered','issued',$3,true,now()) RETURNING id`,[payment.id,payment.amount_paise,actor.id]))!;
      await db.query(`INSERT INTO ledger_entries(entry_group_id,account,direction,amount_paise,payment_id,refund_id,commission_id,is_simulated)
        VALUES ($1,'visual_brief_revenue','debit',$2,$3,$4,$5,true),($1,'karigar_clearing','credit',$2,$3,$4,$5,true)`,[randomUUID(),payment.amount_paise,payment.id,refund.id,v.commission_id]);
      await db.query(`UPDATE visual_brief_deliveries SET status='fee_refunded' WHERE id=$1`,[id]);
      await db.query(`UPDATE payments SET status='refunded' WHERE id=$1`,[payment.id]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'visual_brief.refund',entity:'refund',id:refund.id,req,reason,simulated:true});
      return {refund_id:refund.id,is_simulated:true};
    }));
  }
}
