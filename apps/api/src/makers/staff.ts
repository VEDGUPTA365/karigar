import { Body,Controller,Get,Param,Post,Put,Req,UploadedFile,UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { createCipheriv,randomBytes } from 'node:crypto';
import { phone } from '@karigar/shared';
import { z } from 'zod';
import { type DB,one,pool,transaction } from '../common/db';
import { ApiError,conflict,invalid,missing,parse } from '../common/http';
import { audit,idempotent,requireConfig,uuid } from '../common/policy';
import { type ImageUpload,prepareImage,recordImage,uploadLimits } from '../common/media';
import { staff,type Actor } from '../iam/auth';
import { areaAccess } from '../cases/controller';

const text=z.string().trim().min(1).max(500);
const statuses=z.object({story_status:z.enum(['unconfirmed','confirmed','withdrawn']).optional(),
  selling_status:z.enum(['not_selling','onboarding','official_partner','paused','exited']).optional()}).strict();
export async function makerForStaff(db:DB,actor:Actor,id:string,lock=false) {
  const row=await one<{id:string;area_id:string;primary_language:string;version:number}>(db,`
    SELECT id,area_id,primary_language,version FROM makers WHERE id=$1 ${lock?'FOR UPDATE':''}`,[id]);
  if(!row||!await areaAccess(db,actor,row.area_id))throw missing();
  return row;
}

@Controller('staff')
export class MakerOperationsController {
  @Get('areas')
  async areas(@Req() req:Request) {
    const actor=await staff(req,'maker.onboard');
    return {items:(await pool.query(`SELECT id,code,name,state FROM areas WHERE in_pilot
      AND ($1 OR id IN (SELECT area_id FROM staff_areas WHERE user_id=$2)) ORDER BY name`,[actor.role==='admin',actor.id])).rows};
  }
  @Get('makers')
  async list(@Req() req:Request) {
    const actor=await staff(req,'maker.onboard');
    return {items:(await pool.query(`SELECT m.id,m.display_name,m.story_status,m.selling_status,m.primary_language,m.accepts_commissions,
      m.version,a.name AS area,m.area_id FROM makers m JOIN areas a ON a.id=m.area_id
      WHERE $1 OR m.area_id IN (SELECT area_id FROM staff_areas WHERE user_id=$2) ORDER BY m.display_name`,[actor.role==='admin',actor.id])).rows};
  }
  @Post('makers')
  async create(@Req() req:Request,@Body() input:unknown) {
    const actor=await staff(req,'maker.onboard');
    const data=parse(z.object({display_name:text,area_id:uuid,primary_language:z.enum(['hi','en']),
      maker_kind:z.enum(['individual','collective']).default('individual'),phone_e164:phone,address_line:text.optional(),
      channel_pref:z.enum(['voice','written','studio','mixed']).default('mixed'),device_capability:z.enum(['feature_phone','smartphone_shared','smartphone_own','none']),
      wishes_to_sell:z.boolean(),wishes_story:z.boolean(),accepts_commissions:z.boolean().default(false),commission_open_limit:z.number().int().nonnegative().optional(),
    }).strict().refine(input=>!input.accepts_commissions||input.commission_open_limit!==undefined,'A commission limit is required.'),input);
    if(!await areaAccess(pool,actor,data.area_id))throw missing();
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const cfg=await requireConfig(db,['pilot.area_ids','pilot.languages'],req);
      const area=await one<{id:string;code:string}>(db,'SELECT id,code FROM areas WHERE id=$1 AND in_pilot',[data.area_id]);
      const pilot=cfg['pilot.area_ids'] as string[],languages=cfg['pilot.languages'] as string[];
      if(!area||!pilot.some(value=>value===area.id||value===area.code)||!languages.includes(data.primary_language)) {
        throw new ApiError('OUTSIDE_PILOT_AREA',403,'The maker must be in the current pilot area and use a supported language.');
      }
      const maker=(await one<{id:string;version:number}>(db,`INSERT INTO makers(display_name,maker_kind,area_id,assigned_coordinator_id,
        selling_status,primary_language,created_by,accepts_commissions,commission_open_limit) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id,version`,
        [data.display_name,data.maker_kind,data.area_id,actor.role==='coordinator'?actor.id:null,data.wishes_to_sell?'onboarding':'not_selling',
          data.primary_language,actor.id,data.accepts_commissions,data.commission_open_limit ?? null]))!;
      await db.query(`INSERT INTO maker_private(maker_id,phone_e164,address_line,device_capability) VALUES ($1,$2,$3,$4)`,
        [maker.id,data.phone_e164,data.address_line??null,data.device_capability]);
      await db.query(`INSERT INTO maker_preferences(maker_id,channel_pref) VALUES ($1,$2)`,[maker.id,data.channel_pref]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'maker.create',entity:'maker',id:maker.id,req,
        after:{wishes_story:data.wishes_story,wishes_to_sell:data.wishes_to_sell}});
      return {maker};
    }));
  }
  @Post('makers/:id/status')
  async status(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw),data=parse(statuses,input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const maker=await makerForStaff(db,actor,id,true);
      if(req.get('If-Match')&&Number(req.get('If-Match'))!==maker.version)throw conflict('The maker profile changed.');
      if(data.story_status==='confirmed'&&!await one(db,`SELECT 1 AS ok WHERE active_maker_approval('maker_story',$1,NULL,$1)`,[id]))throw conflict('An active maker story approval is required.');
      if(data.selling_status==='official_partner'&&!await one(db,`SELECT 1 AS ok WHERE active_maker_approval('maker_selling',$1,NULL,$1)`,[id]))throw conflict('A separate maker selling approval is required.');
      const updated=await one(db,`UPDATE makers SET story_status=coalesce($2,story_status),selling_status=coalesce($3,selling_status)
        WHERE id=$1 RETURNING id,story_status,selling_status,version`,[id,data.story_status??null,data.selling_status??null]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'maker.status',entity:'maker',id,after:data,req});
      return updated;
    }));
  }
  @Post('makers/:id/approvals')
  async approve(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw);
    const data=parse(z.object({subject_type:z.enum(['maker_story','maker_selling','maker_profile','listing_terms','payout_terms','option_set','custom_capability','delegation']),
      subject_id:uuid,subject_version:z.number().int().positive(),language:z.enum(['hi','en']),statement_text:z.string().trim().min(5).max(8000),
      recording_ref:uuid,consent_to_recording:z.literal(true)}).strict(),input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      await requireConfig(db,['onboarding.verification_procedure','recording.notice_text_id','approvals.enabled_methods'],req);
      await makerForStaff(db,actor,id,true);
      const own=await one(db,`SELECT id FROM media_assets WHERE id=$1 AND owner_type='maker_approval' AND owner_id=$2 AND
        visibility='private' AND mime LIKE 'audio/%' AND uploaded_by_id=$3`,[data.recording_ref,id,actor.id]);
      if(!own)throw missing();
      if(['maker_story','maker_selling','maker_profile','payout_terms','custom_capability'].includes(data.subject_type) && data.subject_id!==id)throw invalid('This approval belongs to a different maker.');
      if(data.subject_type==='listing_terms'&&!await one(db,`
        SELECT t.id FROM listing_terms_versions t JOIN listings l ON l.id=t.listing_id
        WHERE t.id=$1 AND t.version_no=$2 AND l.maker_id=$3`,[data.subject_id,data.subject_version,id]))throw missing();
      const approval=await one(db,`INSERT INTO approvals(subject_type,subject_id,subject_version,party,actor_type,maker_id,assisting_staff_id,method,language,
        recording_ref,consent_to_recording,statement_text,is_simulated) VALUES ($1,$2,$3,'maker','staff_assisted',$4,$5,
        'coordinator_assisted_spoken',$6,$7,true,$8,false) RETURNING id,subject_version`,[data.subject_type,data.subject_id,data.subject_version,id,
        actor.id,data.language,data.recording_ref,data.statement_text]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'maker.approval',entity:'maker',id,req,after:{type:data.subject_type,version:data.subject_version}});
      return {approval};
    }));
  }
  @Put('makers/:id/payout-account')
  async payout(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'maker.view_private'),id=parse(uuid,raw);
    const data=parse(z.object({method:z.enum(['bank_account','upi']),account_holder:text,details:text}).strict(),input);
    const key=process.env.DATA_ENCRYPTION_KEY;
    if(!key || !/^[0-9a-f]{64}$/i.test(key))throw conflict('Payout account encryption is not configured.');
    const iv=randomBytes(12);
    const cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);
    cipher.setAAD(Buffer.from(id));
    const ciphertext=Buffer.concat([cipher.update(data.details,'utf8'),cipher.final()]);
    const encrypted=Buffer.concat([iv,cipher.getAuthTag(),ciphertext]);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      await requireConfig(db,['onboarding.verification_procedure'],req);
      await makerForStaff(db,actor,id,true);
      await db.query('UPDATE payout_accounts SET is_active=false WHERE maker_id=$1 AND is_active',[id]);
      const row=await one(db,`INSERT INTO payout_accounts(maker_id,method,account_holder,encrypted_details,key_version,last4)
        VALUES ($1,$2,$3,$4,1,$5) RETURNING id,method,last4,verification_status`,[id,data.method,data.account_holder,encrypted,data.details.slice(-4)]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'maker.payout_account_update',entity:'maker',id,req});
      return row;
    }));
  }
  @Post('pieces/:id/evidence')
  @UseInterceptors(FileInterceptor('file',{limits:uploadLimits}))
  async evidence(@Req() req:Request,@Param('id') raw:string,@UploadedFile() file:ImageUpload|undefined) {
    const actor=await staff(req,'custody.record'),id=parse(uuid,raw);
    const piece=await one<{maker_id:string}>(pool,'SELECT maker_id FROM pieces WHERE id=$1',[id]);
    if(!piece)throw missing();
    await makerForStaff(pool,actor,piece.maker_id);
    const image=await prepareImage(file);
    return transaction(async db=>{
      const media_id=await recordImage(db,image,{type:'custody',id,uploadedBy:actor.id,role:'staff'});
      await audit(db,{actor:'staff',actorId:actor.id,action:'custody.evidence_upload',entity:'piece',id,req});
      return {media_id};
    });
  }
  @Post('custody')
  async custody(@Req() req:Request,@Body() input:unknown) {
    const actor=await staff(req,'custody.record');
    const data=parse(z.object({piece_id:uuid,order_id:uuid.optional(),kind:z.enum(['received_into_custody','condition_checked','collected_from_maker','packed','handed_to_carrier',
      'delivered_to_buyer','delivery_failed','returned_to_custody','damage_found']),condition:z.enum(['ok','minor_issue','damaged']).optional(),
      notes:text.optional(),evidence_media_ids:z.array(uuid).max(12).default([])}).strict(),input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const piece=await one<{id:string;maker_id:string;store_point_id:string|null}>(db,'SELECT id,maker_id,store_point_id FROM pieces WHERE id=$1 FOR UPDATE',[data.piece_id]);
      if(!piece)throw missing();
      await makerForStaff(db,actor,piece.maker_id);
      if(data.kind==='received_into_custody') {
        await requireConfig(db,['stores.points','inventory.acceptance_rules'],req);
        if(!piece.store_point_id)throw conflict('Assign a Karigar store before recording receipt.');
      }
      if(['received_into_custody','packed','handed_to_carrier'].includes(data.kind)&&!data.evidence_media_ids.length)throw invalid('This custody event requires photo evidence.');
      if(['received_into_custody','packed','condition_checked','damage_found'].includes(data.kind)&&!data.condition)throw invalid('Record the physical condition of the piece.');
      const evidence=await db.query(`SELECT id FROM media_assets WHERE id=ANY($1) AND owner_type='custody' AND owner_id=$2 AND visibility='private'`,[data.evidence_media_ids,piece.id]);
      if(evidence.rowCount!==new Set(data.evidence_media_ids).size)throw missing();
      const order=data.order_id?await one<{id:string;order_type:string;status:string}>(db,'SELECT id,order_type,status FROM orders WHERE id=$1 AND piece_id=$2 FOR UPDATE',
        [data.order_id,piece.id]):undefined;
      if(data.order_id&&!order)throw missing();
      const event=(await one<{id:string}>(db,`INSERT INTO custody_events(piece_id,order_id,kind,actor_id,actor_role,store_point_id,condition,notes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[piece.id,order?.id??null,data.kind,actor.id,actor.role,piece.store_point_id,
        data.condition??null,data.notes??null]))!;
      const kind=data.kind==='packed'?'packaging_photo':data.kind==='handed_to_carrier'||data.kind==='delivered_to_buyer'?'delivery_proof':'condition_photo';
      for(const id of new Set(data.evidence_media_ids))await db.query(`INSERT INTO evidence_files(custody_event_id,media_id,kind,uploaded_by) VALUES ($1,$2,$3,$4)`,
        [event.id,id,kind,actor.id]);
      const target=({packed:'packed',handed_to_carrier:'shipped',delivered_to_buyer:'delivered',delivery_failed:'exception'} as Record<string,string>)[data.kind];
      if(order&&target) {
        if(target==='packed'&&order.order_type==='store_held'&&order.status==='paid')await db.query(`UPDATE orders SET status='preparing' WHERE id=$1`,[order.id]);
        await db.query(`UPDATE orders SET status=$2,delivered_at=CASE WHEN $2='delivered' THEN now() ELSE delivered_at END WHERE id=$1`,[order.id,target]);
      }
      if(data.kind==='received_into_custody')await db.query(`UPDATE pieces SET inventory_state='received' WHERE id=$1`,[piece.id]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'custody.record',entity:'custody_event',id:event.id,after:{kind:data.kind},req});
      return {event_id:event.id};
    }));
  }
}
