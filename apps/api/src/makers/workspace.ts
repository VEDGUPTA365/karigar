import { Body,Controller,Get,HttpCode,Param,Post,Put,Req,Res,UploadedFile,UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request,Response } from 'express';
import { z } from 'zod';
import { type DB,one,pool,transaction } from '../common/db';
import { conflict,missing,parse } from '../common/http';
import { audit,idempotent,requireConfig,uuid } from '../common/policy';
import { type ImageUpload,prepareImage,recordImage,uploadLimits } from '../common/media';
import { storagePort,translationPort } from '../comms/ports';
import { makerResponse } from '../orders/service';
import { addTurn,recordProposalApproval } from '../commissions/call-results';
import { proposalForLock } from '../commissions/controller';
import { studioActor } from './studio';

const message=z.object({text:z.string().trim().min(1).max(4000),language:z.enum(['hi','en'])}).strict();
async function ownedCommission(db:DB,id:string,maker:string) {
  const c=await one<{id:string;status:string;buyer_id:string;buyer_language:string;current_proposal_id:string|null;agreed_proposal_id:string|null}>(db,`
    SELECT c.id,c.status,c.buyer_id,u.preferred_language AS buyer_language,c.current_proposal_id,c.agreed_proposal_id
    FROM commissions c JOIN users u ON u.id=c.buyer_id WHERE c.id=$1 AND c.maker_id=$2 FOR UPDATE OF c`,[id,maker]);
  if(!c)throw missing();
  return c;
}
async function notifyBuyer(db:DB,id:string,user:string,title:string,body:string) {
  await db.query(`INSERT INTO notifications(user_id,kind,title,body,link,subject_type,subject_id)
    VALUES ($1,'request',$2,$3,$4,'commission',$5)`,[user,title,body,'/commissions/'+id,id]);
}

@Controller('studio')
export class MakerWorkspaceController {
  @Get('profile')
  async profile(@Req() req:Request) {
    const actor=await studioActor(req);
    return {maker:await one(pool,`SELECT m.id,m.display_name,m.biography,m.techniques,m.primary_language,m.accepts_commissions,
      m.commission_open_limit,m.story_status,m.selling_status,m.version,
      active_maker_approval('maker_story',m.id,NULL,m.id) AS story_consent,
      active_maker_approval('maker_selling',m.id,NULL,m.id) AS selling_consent FROM makers m WHERE m.id=$1`,[actor.id])};
  }
  @Put('profile')
  async saveProfile(@Req() req:Request,@Body() input:unknown) {
    const actor=await studioActor(req);
    const data=parse(z.object({display_name:z.string().trim().min(2).max(120),biography:z.string().max(4000),techniques:z.string().max(1000),
      primary_language:z.enum(['hi','en']),accepts_commissions:z.boolean(),commission_open_limit:z.number().int().min(0).max(100)}).strict(),input);
    return transaction(async db=>{
      await db.query(`UPDATE makers SET display_name=$2,biography=$3,techniques=$4,primary_language=$5,accepts_commissions=$6,commission_open_limit=$7
        WHERE id=$1`,[actor.id,data.display_name,data.biography,data.techniques,data.primary_language,data.accepts_commissions,data.commission_open_limit]);
      await audit(db,{actor:'maker_token',actorId:actor.session_id,action:'maker.profile',entity:'maker',id:actor.id,req});
      return {saved:true};
    });
  }
  @Post('consents')
  async consent(@Req() req:Request,@Body() input:unknown) {
    const actor=await studioActor(req);
    const data=parse(z.object({subject_type:z.enum(['maker_story','maker_selling']),acknowledge:z.literal(true)}).strict(),input);
    return transaction(db=>idempotent(db,req,'studio:'+actor.id,async()=>{
      await db.query('SELECT id FROM makers WHERE id=$1 FOR UPDATE',[actor.id]);
      const active=await one<{ok:boolean}>(db,'SELECT active_maker_approval($1,$2,NULL,$2) AS ok',[data.subject_type,actor.id]);
      if(!active?.ok)await db.query(`INSERT INTO approvals(subject_type,subject_id,subject_version,party,actor_type,maker_id,method,language,statement_text,is_simulated)
        SELECT $1,$2,coalesce(max(subject_version),0)+1,'maker','maker',$2,'studio_login',$3,$4,false FROM approvals
        WHERE subject_type=$1 AND subject_id=$2`,[data.subject_type,actor.id,actor.primary_language,
        data.subject_type==='maker_story'?'I consent to Karigar publishing my maker profile and craft story.':'I consent to offering my work for sale through Karigar.']);
      await audit(db,{actor:'maker_token',actorId:actor.session_id,action:'maker.consent',entity:'maker',id:actor.id,req,after:data});
      return {saved:true};
    }));
  }
  @Post('orders/:id/respond') @HttpCode(200)
  async respondOrder(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await studioActor(req),id=parse(uuid,raw);
    const {decision}=parse(z.object({decision:z.enum(['accept','decline'])}).strict(),input);
    return transaction(db=>idempotent(db,req,'studio:'+actor.id,async()=>{
      const o=await one<{id:string;order_type:string;availability_id:string|null}>(db,`SELECT o.id,o.order_type,a.id AS availability_id FROM orders o
        LEFT JOIN availability_requests a ON a.order_id=o.id WHERE o.id=$1 AND o.maker_id=$2 FOR UPDATE OF o`,[id,actor.id]);
      if(!o)throw missing();
      if(o.order_type==='store_held')throw conflict('Store-held orders are managed by Karigar.');
      const ok=await makerResponse(db,{subject:o.order_type==='maker_held'?'availability_request':'order_mfy',id:o.availability_id??id,
        result:decision==='accept'?'accepted':'declined',source:'studio',sourceId:actor.session_id,makerId:actor.id});
      if(!ok)throw conflict('This request is no longer awaiting your response.');
      return {saved:true};
    }));
  }
  @Get('commissions/:id/workspace')
  async commission(@Req() req:Request,@Param('id') raw:string) {
    const actor=await studioActor(req),id=parse(uuid,raw);
    const c=await one(pool,`SELECT c.id,c.status,c.commission_no,c.current_proposal_id,c.references_reviewed_at,b.object_use,b.dimensions_text,b.material_text,
      b.budget_min_paise::float8,b.budget_max_paise::float8,u.display_name AS buyer_name FROM commissions c JOIN users u ON u.id=c.buyer_id
      JOIN LATERAL (SELECT * FROM commission_briefs WHERE commission_id=c.id ORDER BY brief_version DESC LIMIT 1) b ON true
      WHERE c.id=$1 AND c.maker_id=$2`,[id,actor.id]);
    if(!c)throw missing();
    const turns=await pool.query(`SELECT id,speaker,original_language,review_status,
      CASE WHEN review_status<>'pending_human_review' THEN original_text END AS original_text,
      CASE WHEN review_status<>'pending_human_review' THEN translated_text END AS translated_text FROM thread_turns WHERE commission_id=$1 ORDER BY seq`,[id]);
    const images=await pool.query(`SELECT i.media_id,i.note,i.visually_essential FROM brief_images i JOIN commission_briefs b ON b.id=i.brief_id WHERE b.commission_id=$1 ORDER BY i.position`,[id]);
    return {commission:c,thread:turns.rows,images:images.rows};
  }
  @Get('commissions/:id/images/:media')
  async reference(@Req() req:Request,@Res() res:Response,@Param('id') raw:string,@Param('media') image:string) {
    const actor=await studioActor(req),id=parse(uuid,raw),media=parse(uuid,image);
    const file=await one<{storage_key:string}>(pool,`SELECT m.storage_key FROM media_assets m JOIN brief_images i ON i.media_id=m.id
      JOIN commission_briefs b ON b.id=i.brief_id JOIN commissions c ON c.id=b.commission_id WHERE m.id=$1 AND c.id=$2 AND c.maker_id=$3`,[media,id,actor.id]);
    if(!file)throw missing();
    res.type('image/jpeg').send(await storagePort.get(file.storage_key));
  }
  @Post('commissions/:id/references-reviewed')
  async reviewed(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await studioActor(req),id=parse(uuid,raw);
    parse(z.object({acknowledge:z.literal(true)}).strict(),input);
    return transaction(async db=>{
      await ownedCommission(db,id,actor.id);
      await db.query(`UPDATE commissions SET image_page_viewed_at=coalesce(image_page_viewed_at,now()),references_reviewed_at=now(),references_reviewed_via='image_page' WHERE id=$1`,[id]);
      await audit(db,{actor:'maker_token',actorId:actor.session_id,action:'commission.references_reviewed',entity:'commission',id,req});
      return {saved:true};
    });
  }
  @Post('commissions/:id/respond')
  async respond(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await studioActor(req),id=parse(uuid,raw);
    const {decision}=parse(z.object({decision:z.enum(['accept','decline'])}).strict(),input);
    return transaction(db=>idempotent(db,req,'studio:'+actor.id,async()=>{
      const c=await ownedCommission(db,id,actor.id);
      if(c.status!=='request_sent')throw conflict('This brief has already been answered.');
      const status=decision==='accept'?'maker_interested':'declined';
      await db.query('UPDATE commissions SET status=$2 WHERE id=$1',[id,status]);
      await notifyBuyer(db,id,c.buyer_id,decision==='accept'?'Maker is interested':'Maker declined','The maker responded to your commission brief.');
      await audit(db,{actor:'maker_token',actorId:actor.session_id,action:'commission.respond',entity:'commission',id,after:{status},req});
      return {status};
    }));
  }
  @Post('commissions/:id/turns')
  async reply(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await studioActor(req),id=parse(uuid,raw),data=parse(message,input);
    return transaction(db=>idempotent(db,req,'studio:'+actor.id,async()=>{
      const c=await ownedCommission(db,id,actor.id);
      if(!['request_sent','maker_interested','proposal_sent','both_approved_advance_due','in_progress','ready'].includes(c.status))throw conflict('This conversation is closed.');
      const translated=await translationPort.translate({text:data.text,from:data.language,to:c.buyer_language});
      const turn=await addTurn(db,{commissionId:id,makerId:actor.id,speaker:'maker',text:data.text,language:data.language,target:c.buyer_language,translated});
      if(!turn.quarantine)await notifyBuyer(db,id,c.buyer_id,'New message from your maker',data.text.slice(0,240));
      await audit(db,{actor:'maker_token',actorId:actor.session_id,action:'commission.reply',entity:'thread_turn',id:turn.id,req});
      return {turn_id:turn.id};
    }));
  }
  @Post('commissions/:id/proposals/:v/readback')
  async readback(@Req() req:Request,@Param('id') raw:string,@Param('v') revision:string,@Body() input:unknown) {
    const actor=await studioActor(req),id=parse(uuid,raw),v=parse(z.coerce.number().int().positive(),revision);
    parse(z.object({acknowledge:z.literal(true)}).strict(),input);
    return transaction(async db=>{
      const c=await ownedCommission(db,id,actor.id);
      const p=await one<{id:string}>(db,`UPDATE proposals SET maker_readback_at=now() WHERE id=$1 AND version_no=$2 AND status='draft' RETURNING id`,[c.current_proposal_id,v]);
      if(!p)throw conflict('Review the current draft version.');
      await audit(db,{actor:'maker_token',actorId:actor.session_id,action:'proposal.readback',entity:'proposal',id:p.id,req,after:{version:v}});
      return {saved:true};
    });
  }
  @Post('commissions/:id/proposals/:v/approve')
  async approveProposal(@Req() req:Request,@Param('id') raw:string,@Param('v') revision:string,@Body() input:unknown) {
    const actor=await studioActor(req),id=parse(uuid,raw),v=parse(z.coerce.number().int().positive(),revision);
    parse(z.object({acknowledge:z.literal(true)}).strict(),input);
    return transaction(db=>idempotent(db,req,'studio:'+actor.id,async()=>{
      const cfg=await requireConfig(db,['approvals.enabled_methods'],req);
      if(!(cfg['approvals.enabled_methods'] as string[]).includes('studio_login'))throw conflict('Studio approvals are disabled by policy.');
      const c=await ownedCommission(db,id,actor.id);
      if(c.status!=='proposal_sent'||!c.current_proposal_id)throw conflict('There is no offered proposal to approve.');
      const proposal=await proposalForLock(db,c.current_proposal_id,v);
      const agreed=await recordProposalApproval(db,{proposal,commissionId:id,makerId:actor.id,method:'studio_login'});
      return {both_approved:agreed};
    }));
  }
  @Post('commissions/:id/milestones')
  async milestone(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await studioActor(req),id=parse(uuid,raw);
    const data=parse(z.object({kind:z.enum(['materials_bought','started','progress_update','ready']),note:z.string().trim().min(4).max(2000)}).strict(),input);
    return transaction(db=>idempotent(db,req,'studio:'+actor.id,async()=>{
      const c=await ownedCommission(db,id,actor.id);
      if(c.status!=='in_progress')throw conflict('Production updates require an active commission with a paid advance.');
      await db.query(`INSERT INTO milestones(commission_id,kind,shown_to_buyer,maker_approved_stage,note,recorded_by_type,recorded_by_id)
        VALUES ($1,$2,true,true,$3,'maker',$4)`,[id,data.kind,data.note,actor.id]);
      if(data.kind==='ready')await db.query(`UPDATE commissions SET status='ready' WHERE id=$1`,[id]);
      await notifyBuyer(db,id,c.buyer_id,'Commission progress update',data.note);
      await audit(db,{actor:'maker_token',actorId:actor.session_id,action:'commission.milestone',entity:'commission',id,after:data,req});
      return {saved:true};
    }));
  }
  @Post('listings/:id/approve')
  async approveListing(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await studioActor(req),id=parse(uuid,raw);
    const data=parse(z.object({version:z.number().int().positive(),acknowledge:z.literal(true)}).strict(),input);
    return transaction(db=>idempotent(db,req,'studio:'+actor.id,async()=>{
      const t=await one<{id:string;version_no:number}>(db,`SELECT t.id,t.version_no FROM listings l JOIN listing_terms_versions t
        ON t.id=coalesce(l.pending_terms_version_id,l.live_terms_version_id) WHERE l.id=$1 AND l.maker_id=$2 FOR UPDATE OF l`,[id,actor.id]);
      if(!t)throw missing();
      if(t.version_no!==data.version)throw conflict('The listing has changed. Review the latest version.');
      await db.query(`INSERT INTO approvals(subject_type,subject_id,subject_version,party,actor_type,maker_id,method,language,statement_text,is_simulated)
        VALUES ('listing_terms',$1,$2,'maker','maker',$3,'studio_login',$4,'I approve this exact listing terms version, including price and payout.',false)
        ON CONFLICT(subject_type,subject_id,subject_version,party) DO NOTHING`,[t.id,t.version_no,actor.id,actor.primary_language]);
      await audit(db,{actor:'maker_token',actorId:actor.session_id,action:'listing.approve',entity:'listing',id,after:{version:t.version_no},req});
      return {saved:true};
    }));
  }
  @Post('listings/:id/images')
  @UseInterceptors(FileInterceptor('file',{limits:uploadLimits}))
  async upload(@Req() req:Request,@Param('id') raw:string,@UploadedFile() file:ImageUpload|undefined) {
    const actor=await studioActor(req),id=parse(uuid,raw);
    const listing=await one<{piece_id:string;created_by:string}>(pool,`SELECT l.piece_id,m.created_by FROM listings l JOIN makers m ON m.id=l.maker_id
      WHERE l.id=$1 AND l.maker_id=$2 AND l.status NOT IN ('sold','withdrawn')`,[id,actor.id]);
    if(!listing)throw missing();
    const image=await prepareImage(file);
    return transaction(async db=>{
      const media=await recordImage(db,image,{type:'piece',id:listing.piece_id,uploadedBy:listing.created_by,role:'staff'});
      await db.query(`INSERT INTO piece_media(piece_id,media_id,position,represents) SELECT $1,$2,coalesce(max(position),-1)+1,'exact_piece' FROM piece_media WHERE piece_id=$1`,[listing.piece_id,media]);
      await audit(db,{actor:'maker_token',actorId:actor.session_id,action:'listing.image',entity:'listing',id,req});
      return {media_id:media};
    });
  }
  @Get('listings/:id/images')
  async images(@Req() req:Request,@Param('id') raw:string) {
    const actor=await studioActor(req),id=parse(uuid,raw);
    return {items:(await pool.query(`SELECT m.id,m.storage_key,m.visibility FROM listings l JOIN piece_media p ON p.piece_id=l.piece_id
      JOIN media_assets m ON m.id=p.media_id WHERE l.id=$1 AND l.maker_id=$2 ORDER BY p.position`,[id,actor.id])).rows};
  }
  @Get('listings/:id/images/:media')
  async image(@Req() req:Request,@Res() res:Response,@Param('id') raw:string,@Param('media') image:string) {
    const actor=await studioActor(req),id=parse(uuid,raw),media=parse(uuid,image);
    const file=await one<{storage_key:string}>(pool,`SELECT m.storage_key FROM listings l JOIN piece_media p ON p.piece_id=l.piece_id
      JOIN media_assets m ON m.id=p.media_id WHERE l.id=$1 AND l.maker_id=$2 AND m.id=$3`,[id,actor.id,media]);
    if(!file||file.storage_key.startsWith('/photos/'))throw missing();
    res.type('image/jpeg').send(await storagePort.get(file.storage_key));
  }
}
