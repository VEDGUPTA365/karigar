import { Body,Controller,Get,Param,Post,Put,Req,Res,UploadedFile,UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request,Response } from 'express';
import { z } from 'zod';
import { one,pool,transaction } from '../common/db';
import { conflict,denied,invalid,missing,parse } from '../common/http';
import { audit,idempotent,uuid } from '../common/policy';
import { type ImageUpload,prepareImage,recordImage,uploadLimits } from '../common/media';
import { staff } from '../iam/auth';
import { areaAccess } from '../cases/controller';
import { makerForStaff } from '../makers/staff';
import { storagePort } from '../comms/ports';
import { sha256 } from '../common/security';

@Controller('staff')
export class StaffOperationsController {
  @Get('listings/:id/images')
  async images(@Req() req:Request,@Param('id') raw:string) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw);
    const listing=await one<{maker_id:string}>(pool,'SELECT maker_id FROM listings WHERE id=$1',[id]);
    if(!listing)throw missing();
    await makerForStaff(pool,actor,listing.maker_id);
    return {items:(await pool.query(`SELECT m.id,m.storage_key,m.visibility FROM listings l JOIN piece_media p ON p.piece_id=l.piece_id
      JOIN media_assets m ON m.id=p.media_id WHERE l.id=$1 ORDER BY p.position`,[id])).rows};
  }
  @Get('listings/:id/images/:media')
  async image(@Req() req:Request,@Res() res:Response,@Param('id') raw:string,@Param('media') image:string) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw),media=parse(uuid,image);
    const file=await one<{storage_key:string;maker_id:string}>(pool,`SELECT m.storage_key,l.maker_id FROM listings l JOIN piece_media p ON p.piece_id=l.piece_id
      JOIN media_assets m ON m.id=p.media_id WHERE l.id=$1 AND m.id=$2`,[id,media]);
    if(!file||file.storage_key.startsWith('/photos/'))throw missing();
    await makerForStaff(pool,actor,file.maker_id);
    res.type('image/jpeg').send(await storagePort.get(file.storage_key));
  }
  @Post('listings/:id/images')
  @UseInterceptors(FileInterceptor('file',{limits:uploadLimits}))
  async productPhoto(@Req() req:Request,@Param('id') raw:string,@UploadedFile() file:ImageUpload|undefined) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw);
    const listing=await one<{piece_id:string;maker_id:string;status:string}>(pool,'SELECT piece_id,maker_id,status FROM listings WHERE id=$1',[id]);
    if(!listing)throw missing();
    await makerForStaff(pool,actor,listing.maker_id);
    if(['sold','withdrawn'].includes(listing.status))throw conflict('This listing is closed.');
    const image=await prepareImage(file);
    return transaction(async db=>{
      await db.query('SELECT id FROM pieces WHERE id=$1 FOR UPDATE',[listing.piece_id]);
      const media=await recordImage(db,image,{type:'piece',id:listing.piece_id,uploadedBy:actor.id,role:'staff'});
      await db.query(`INSERT INTO piece_media(piece_id,media_id,position,represents) SELECT $1,$2,coalesce(max(position),-1)+1,'exact_piece' FROM piece_media WHERE piece_id=$1`,[listing.piece_id,media]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'listing.image',entity:'listing',id,req});
      return {media_id:media};
    });
  }
  @Get('makers/:id/workspace')
  async maker(@Req() req:Request,@Param('id') raw:string) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw);
    await makerForStaff(pool,actor,id);
    return {maker:await one(pool,`SELECT m.id,m.display_name,m.story_status,m.selling_status,m.primary_language,m.biography,m.techniques,
      m.assigned_coordinator_id,m.accepts_commissions,m.commission_open_limit,m.version,p.phone_e164,p.address_line,
      active_maker_approval('maker_story',m.id,NULL,m.id) AS story_consent,
      active_maker_approval('maker_selling',m.id,NULL,m.id) AS selling_consent FROM makers m
      LEFT JOIN maker_private p ON p.maker_id=m.id WHERE m.id=$1`,[id]),
      stores:(await pool.query(`SELECT s.id,s.name FROM store_points s JOIN makers m ON m.area_id=s.area_id WHERE m.id=$1 AND s.active`,[id])).rows};
  }
  @Put('makers/:id/coordinator')
  async assignMaker(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'staff.manage'),id=parse(uuid,raw);
    if(actor.role!=='admin')throw denied();
    const data=parse(z.object({coordinator_id:uuid.nullable()}).strict(),input);
    return transaction(async db=>{
      const maker=await makerForStaff(db,actor,id,true);
      if(data.coordinator_id) {
        const coordinator=await one(db,`SELECT p.user_id FROM staff_profiles p JOIN staff_areas a ON a.user_id=p.user_id
          WHERE p.user_id=$1 AND p.staff_role='coordinator' AND p.deactivated_at IS NULL AND a.area_id=$2`,[data.coordinator_id,maker.area_id]);
        if(!coordinator)throw invalid('Choose an active coordinator assigned to this maker’s area.');
      }
      await db.query('UPDATE makers SET assigned_coordinator_id=$2 WHERE id=$1',[id,data.coordinator_id]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'maker.assign',entity:'maker',id,after:data,req});
      return {saved:true};
    });
  }
  @Post('makers/:id/approval-recording')
  @UseInterceptors(FileInterceptor('file',{limits:{...uploadLimits,fileSize:20*1024*1024}}))
  async recording(@Req() req:Request,@Param('id') raw:string,@UploadedFile() file:ImageUpload|undefined) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw);
    await makerForStaff(pool,actor,id);
    if(!file||file.size<32||!['audio/wav','audio/x-wav','audio/webm','audio/ogg','audio/mp4','audio/mpeg'].includes(file.mimetype))throw invalid('Upload an audio recording under 20 MB.');
    const bytes=file.buffer;
    const valid=bytes.subarray(0,4).toString()==='RIFF'||bytes.subarray(0,4).toString()==='OggS'||bytes.subarray(4,8).toString()==='ftyp'
      ||bytes.subarray(0,4).toString('hex')==='1a45dfa3'||bytes.subarray(0,3).toString()==='ID3'||(bytes[0]===255&&(bytes[1]&224)===224);
    if(!valid)throw invalid('This file is not a supported audio recording.');
    const key=await storagePort.put(bytes);
    return transaction(async db=>{
      const media=await one<{id:string}>(db,`INSERT INTO media_assets(owner_type,owner_id,storage_key,mime,bytes,sha256,visibility,uploaded_by_type,uploaded_by_id)
        VALUES ('maker_approval',$1,$2,$3,$4,$5,'private','staff',$6) RETURNING id`,[id,key,file.mimetype,file.size,sha256(bytes.toString('base64')),actor.id]);
      return {media_id:media!.id};
    });
  }
  @Get('cases/:id')
  async case(@Req() req:Request,@Param('id') raw:string) {
    const actor=await staff(req,'cases.manage'),id=parse(uuid,raw);
    const c=await one<{area_id:string|null}>(pool,'SELECT area_id FROM cases WHERE id=$1',[id]);
    if(!c||!await areaAccess(pool,actor,c.area_id))throw missing();
    return {case:await one(pool,'SELECT id,case_no,status,reason,owner_id,next_action,next_action_due_at,resolution,version FROM cases WHERE id=$1',[id]),
      notes:(await pool.query(`SELECT n.id,n.visibility,n.body,n.created_at,u.display_name AS author FROM case_notes n
        LEFT JOIN users u ON u.id=n.author_id WHERE n.case_id=$1 ORDER BY n.created_at`,[id])).rows,
      events:(await pool.query(`SELECT id,event_type,occurred_at FROM case_events WHERE case_id=$1 ORDER BY occurred_at`,[id])).rows,
      owners:(await pool.query(`SELECT u.id,u.display_name FROM users u JOIN staff_profiles p ON p.user_id=u.id
        WHERE p.deactivated_at IS NULL AND (p.staff_role='admin' OR EXISTS(SELECT 1 FROM staff_areas a WHERE a.user_id=u.id AND a.area_id=$1))`,[c.area_id])).rows};
  }
  @Put('tasks/:id')
  async task(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'cases.manage'),id=parse(uuid,raw);
    const data=parse(z.object({status:z.enum(['in_progress','done','failed_attempt','cancelled']),note:z.string().trim().min(4).max(1000)}).strict(),input);
    return transaction(async db=>{
      const task=await one<{area_id:string;status:string;kind:string}>(db,'SELECT area_id,status,kind FROM tasks WHERE id=$1 FOR UPDATE',[id]);
      if(!task||!await areaAccess(db,actor,task.area_id))throw missing();
      if(['done','cancelled'].includes(task.status))throw conflict('This task is already finished.');
      if(data.status==='done'&&task.kind==='brief_delivery')throw conflict('Record the printed brief delivery and review evidence in the brief workflow.');
      await db.query(`UPDATE tasks SET status=$2,last_failure_reason=CASE WHEN $2='failed_attempt' THEN $3 ELSE NULL END,
        attempts=attempts+CASE WHEN $2 IN ('done','failed_attempt') THEN 1 ELSE 0 END WHERE id=$1`,[id,data.status,data.note]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'task.update',entity:'task',id,after:data,req});
      return {saved:true};
    });
  }
  @Get('operations/orders')
  async orders(@Req() req:Request) {
    const actor=await staff(req,'custody.record');
    return {items:(await pool.query(`SELECT o.id,o.order_no,o.order_type,o.status,o.piece_id,o.maker_id,m.display_name AS maker_name,t.title,
      o.ship_to,o.is_simulated FROM orders o JOIN makers m ON m.id=o.maker_id JOIN order_terms_snapshots s ON s.id=o.terms_snapshot_id
      JOIN listing_terms_versions t ON t.id=s.listing_terms_version_id WHERE ($1 OR m.area_id IN (SELECT area_id FROM staff_areas WHERE user_id=$2))
      ORDER BY o.created_at DESC LIMIT 100`,[actor.role==='admin',actor.id])).rows};
  }
  @Get('operations/commissions')
  async commissions(@Req() req:Request) {
    const actor=await staff(req,'custody.record');
    return {items:(await pool.query(`SELECT c.id,c.commission_no,c.status,c.is_simulated,m.display_name AS maker_name FROM commissions c
      JOIN makers m ON m.id=c.maker_id WHERE ($1 OR m.area_id IN (SELECT area_id FROM staff_areas WHERE user_id=$2))
      AND c.status IN ('in_progress','ready','dispatched','delivered') ORDER BY c.created_at DESC LIMIT 100`,[actor.role==='admin',actor.id])).rows};
  }
  @Post('operations/commissions/:id/fulfilment')
  async fulfil(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'custody.record'),id=parse(uuid,raw);
    const data=parse(z.object({status:z.enum(['dispatched','delivered']),note:z.string().trim().min(4).max(2000)}).strict(),input);
    return transaction(db=>idempotent(db,req,'staff:'+actor.id,async()=>{
      const c=await one<{area_id:string;status:string;buyer_id:string}>(db,`SELECT m.area_id,c.status,c.buyer_id FROM commissions c
        JOIN makers m ON m.id=c.maker_id WHERE c.id=$1 FOR UPDATE OF c`,[id]);
      if(!c||!await areaAccess(db,actor,c.area_id))throw missing();
      if((data.status==='dispatched'&&c.status!=='ready')||(data.status==='delivered'&&c.status!=='dispatched'))throw conflict('Complete the previous fulfilment step first.');
      if(data.status==='dispatched'&&!await one(db,`SELECT id FROM payments WHERE commission_id=$1 AND subject_type='commission_balance' AND status='succeeded'`,[id])) {
        const p=await one<{balance_paise:string}>(db,`SELECT p.balance_paise FROM proposals p JOIN commissions c ON c.agreed_proposal_id=p.id WHERE c.id=$1`,[id]);
        if(Number(p?.balance_paise)>0)throw conflict('The buyer must pay the balance before dispatch.');
      }
      await db.query('UPDATE commissions SET status=$2 WHERE id=$1',[id,data.status]);
      await db.query(`INSERT INTO milestones(commission_id,kind,shown_to_buyer,maker_approved_stage,note,recorded_by_type,recorded_by_id)
        VALUES ($1,$2,true,true,$3,'staff',$4)`,[id,data.status,data.note,actor.id]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'commission.'+data.status,entity:'commission',id,req});
      return {saved:true};
    }));
  }
}

@Controller('admin')
export class FinanceWorkspaceController {
  @Get('finance')
  async finance(@Req() req:Request) {
    const actor=await staff(req,'audit.read');
    if(actor.role!=='admin')throw denied();
    return {payments:(await pool.query(`SELECT p.id,p.subject_type,p.amount_paise::float8,p.status,p.is_simulated,p.created_at,
      coalesce(o.order_no,c.commission_no,'Printed brief') AS reference FROM payments p LEFT JOIN orders o ON o.id=p.order_id
      LEFT JOIN commissions c ON c.id=p.commission_id ORDER BY p.created_at DESC LIMIT 100`)).rows,
      ledger:(await pool.query(`SELECT id,entry_group_id,account,direction,amount_paise::float8,is_simulated,posted_at FROM ledger_entries ORDER BY id DESC LIMIT 150`)).rows,
      payouts:(await pool.query(`SELECT p.id,m.display_name,p.amount_paise::float8,p.status,p.is_simulated FROM payouts p JOIN makers m ON m.id=p.maker_id ORDER BY p.created_at DESC LIMIT 100`)).rows};
  }
}
