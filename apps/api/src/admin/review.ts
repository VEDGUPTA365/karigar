import { Body,Controller,Get,Param,Post,Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { one,pool,transaction } from '../common/db';
import { conflict,denied,missing,parse } from '../common/http';
import { audit,idempotent,uuid } from '../common/policy';
import { staff } from '../iam/auth';
import { areaAccess } from '../cases/controller';

const reason=z.string().trim().min(4).max(1000);
@Controller('staff')
export class ReviewController {
  @Get('moderation')
  async moderation(@Req() req:Request) {
    const actor=await staff(req,'moderation.act');
    if(actor.role!=='admin')throw denied();
    return {items:(await pool.query(`SELECT m.id,m.source,m.target_type,m.target_id,m.status,m.opened_at,
      p.title,p.body,p.trust_label,p.status AS post_status,r.reason AS report_reason,r.details AS report_details
      FROM moderation_items m LEFT JOIN posts p ON m.target_type='post' AND p.id=m.target_id
      LEFT JOIN reports r ON r.id=m.report_id WHERE m.status<>'resolved' ORDER BY m.opened_at LIMIT 100`)).rows};
  }
  @Post('moderation/:id/act')
  async moderate(@Req() req:Request,@Param('id') raw:string,@Body() body:unknown) {
    const actor=await staff(req,'moderation.act'),id=parse(uuid,raw);
    if(actor.role!=='admin')throw denied();
    const data=parse(z.object({action:z.enum(['publish','limit','hide','request_clarification','restore','remove']),reason}).strict(),body);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const item=await one<{id:string;target_type:string;target_id:string;status:string}>(db,
        'SELECT id,target_type,target_id,status FROM moderation_items WHERE id=$1 FOR UPDATE',[id]);
      if(!item)throw missing();
      if(item.status==='resolved')throw conflict('This review is already resolved.');
      if(!['post','comment'].includes(item.target_type))throw conflict('Maker identity reports must be resolved through the case workflow.');
      if(data.action!=='request_clarification') {
        const status={publish:'published',limit:'limited',hide:'hidden',restore:'published',remove:'removed'}[data.action];
        if(item.target_type==='post') {
          await db.query(`UPDATE posts SET status=$2,published_at=CASE WHEN $2='published' THEN coalesce(published_at,now()) ELSE published_at END WHERE id=$1`,[item.target_id,status]);
          await db.query(`UPDATE media_assets SET visibility=$2 WHERE id IN (SELECT media_id FROM post_media WHERE post_id=$1)`,[item.target_id,status==='published'?'public':'private']);
        }
        else {
          if(data.action==='limit')throw conflict('A comment can only be restored, hidden or removed.');
          await db.query('UPDATE post_comments SET status=$2 WHERE id=$1',[item.target_id,status==='published'?'visible':status]);
        }
      }
      await db.query(`INSERT INTO moderation_actions(item_id,actor_id,action,reason) VALUES ($1,$2,$3,$4)`,[id,actor.id,data.action,data.reason]);
      await db.query(`UPDATE moderation_items SET status=$2,resolved_at=CASE WHEN $2='resolved' THEN now() END WHERE id=$1`,
        [id,data.action==='request_clarification'?'clarification_requested':'resolved']);
      await audit(db,{actor:'staff',actorId:actor.id,action:'moderation.'+data.action,entity:'moderation_item',id,reason:data.reason,req});
      return {recorded:true};
    }));
  }
  @Get('translations/review')
  async translations(@Req() req:Request) {
    const actor=await staff(req,'translations.review');
    return {items:(await pool.query(`SELECT t.id,t.speaker,t.original_language,t.original_text,t.translated_text,t.translated_language,
      t.translation_confidence::float8,t.created_at,c.commission_no,coalesce(tr.is_simulated,false) AS is_simulated
      FROM thread_turns t JOIN commissions c ON c.id=t.commission_id JOIN makers m ON m.id=c.maker_id
      LEFT JOIN translations tr ON tr.id=t.translation_id WHERE t.review_status='pending_human_review'
      AND ($1 OR m.area_id IN (SELECT area_id FROM staff_areas WHERE user_id=$2)) ORDER BY t.created_at LIMIT 100`,[actor.role==='admin',actor.id])).rows};
  }
  @Post('translations/:turnId/review')
  async review(@Req() req:Request,@Param('turnId') raw:string,@Body() body:unknown) {
    const actor=await staff(req,'translations.review'),id=parse(uuid,raw);
    const data=parse(z.discriminatedUnion('outcome',[z.object({outcome:z.literal('reviewed_ok'),reason}),z.object({outcome:z.literal('reviewed_corrected'),
      corrected_text:z.string().trim().min(1).max(4000),reason})]),body);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const turn=await one<{area_id:string;review_status:string}>(db,`SELECT m.area_id,t.review_status FROM thread_turns t
        JOIN commissions c ON c.id=t.commission_id JOIN makers m ON m.id=c.maker_id WHERE t.id=$1 FOR UPDATE OF t`,[id]);
      if(!turn||!await areaAccess(db,actor,turn.area_id))throw missing();
      if(turn.review_status!=='pending_human_review')throw conflict('This translation has already been reviewed.');
      await db.query(`UPDATE thread_turns SET review_status=$2,translated_text=coalesce($3,translated_text) WHERE id=$1`,
        [id,data.outcome,data.outcome==='reviewed_corrected'?data.corrected_text:null]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'translation.'+data.outcome,entity:'thread_turn',id,reason:data.reason,req});
      return {review_status:data.outcome};
    }));
  }
}
