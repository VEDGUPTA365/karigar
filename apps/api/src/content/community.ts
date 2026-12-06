import { createHmac } from 'node:crypto';
import { Body,Controller,Param,Post,Req } from '@nestjs/common';
import type { Request } from 'express';
import { phone } from '@karigar/shared';
import { z } from 'zod';
import { type DB,one,pool,transaction } from '../common/db';
import { ApiError,denied,missing,parse } from '../common/http';
import { audit,idempotent,rateLimit,requireConfig,uuid } from '../common/policy';
import { session,type Actor } from '../iam/auth';
import { openCase } from '../cases/service';

const short=z.string().trim().min(1).max(200);
const content=z.string().trim().min(1).max(4000);
function anonymous(req:Request) {
  return createHmac('sha256',process.env.ANON_ACTOR_SALT ?? 'karigar-local-anonymous-actor-salt')
    .update(req.ip ?? '').update('\0').update(req.get('User-Agent') ?? '').digest();
}
async function actorFor(req:Request,action:string,callback=false) {
  const actor=await session(req,pool,true);
  if (actor) return {actor,hash:null,scope:'user:'+actor.id};
  const hash=anonymous(req);
  const policy=await one<{value:string[]}>(pool,`SELECT value FROM config_parameters WHERE key='community.login_required_actions' AND status<>'UNSET'`);
  if (!callback && (!policy || policy.value.includes(action))) throw new ApiError('AUTH_REQUIRED',401,'Sign in to continue.');
  if (action==='report.create') {
    const config=await requireConfig(pool,['community.anonymous_report_enabled'],req);
    if (!config['community.anonymous_report_enabled']) throw denied();
  }
  await rateLimit(req,'community:'+action,hash.toString('hex'),5,3600);
  return {actor,hash,scope:'anon:'+hash.toString('hex')};
}
async function post(db:DB,id:string) {
  const row=await one<{id:string;area_id:string|null;linked_maker_id:string|null}>(db,`
    SELECT p.id,p.area_id,p.linked_maker_id FROM posts p JOIN post_public pub ON pub.id=p.id WHERE p.id=$1`,[id]);
  if (!row) throw missing();
  return row;
}
function actorLog(actor:Actor|null) {return {actor:actor?.role && actor.role!=='buyer'?'staff' as const:'user' as const,actorId:actor?.id};}

@Controller()
export class CommunityController {
  @Post('posts')
  async create(@Req() req:Request,@Body() input:unknown) {
    const data=parse(z.object({title:short,body:content,language:z.enum(['hi','en']),craft_slug:z.string().max(80).optional(),
      location_text:short.optional(),maker_credit_name:short.optional(),media_ids:z.array(uuid).max(0).default([]),
      contact:z.object({phone_e164:phone.optional(),address:short.optional()}).optional()}).strict(),input);
    const access=await actorFor(req,'post.create');
    return transaction(db=>idempotent(db,req,access.scope,async()=>{
      await requireConfig(db,['moderation.abuse_thresholds'],req);
      const item=(await one<{id:string;status:string}>(db,`INSERT INTO posts(contributor_id,anonymous_actor_hash,title,body,language_code,craft_id,
        approx_place,maker_credit_name,took_photos,status) VALUES ($1,$2,$3,$4,$5,(SELECT id FROM crafts WHERE slug=$6),$7,$8,false,'held') RETURNING id,status`,
        [access.actor?.id ?? null,access.hash,data.title,data.body,data.language,data.craft_slug ?? null,data.location_text ?? null,data.maker_credit_name ?? null]))!;
      if (data.contact) await db.query('INSERT INTO post_private_leads(post_id,maker_phone_e164,maker_address) VALUES ($1,$2,$3)',
        [item.id,data.contact.phone_e164 ?? null,data.contact.address ?? null]);
      await db.query(`INSERT INTO moderation_items(source,target_type,target_id) VALUES ('auto_check','post',$1)`,[item.id]);
      await audit(db,{...actorLog(access.actor),action:'post.submit',entity:'post',id:item.id,req});
      return item;
    }));
  }
  @Post('posts/:id/reactions')
  async react(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const id=parse(uuid,raw);
    parse(z.object({kind:z.literal('like')}).strict(),input);
    const access=await actorFor(req,'reaction.create');
    if (!access.actor) throw new ApiError('AUTH_REQUIRED',401,'Sign in to add a reaction.');
    return transaction(async db=>{
      await post(db,id);
      const result=await db.query(`INSERT INTO post_reactions(post_id,user_id,kind) VALUES ($1,$2,'like') ON CONFLICT DO NOTHING`,[id,access.actor!.id]);
      if (result.rowCount) await audit(db,{...actorLog(access.actor),action:'reaction.create',entity:'post',id,req});
      return {reacted:true};
    });
  }
  @Post('posts/:id/save')
  async save(@Req() req:Request,@Param('id') raw:string) {
    const id=parse(uuid,raw);
    const access=await actorFor(req,'save.create');
    if (!access.actor) throw new ApiError('AUTH_REQUIRED',401,'Sign in to save this story.');
    return transaction(async db=>{
      await post(db,id);
      const result=await db.query('INSERT INTO post_saves(post_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[id,access.actor!.id]);
      if (result.rowCount) await audit(db,{...actorLog(access.actor),action:'save.create',entity:'post',id,req});
      return {saved:true};
    });
  }
  @Post('posts/:id/comments')
  async comment(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const id=parse(uuid,raw);
    const {body}=parse(z.object({body:content}).strict(),input);
    const access=await actorFor(req,'comment.create');
    return transaction(async db=>{
      await post(db,id);
      const inserted=await one(db,'INSERT INTO post_comments(post_id,author_id,body) VALUES ($1,$2,$3) RETURNING id,body,created_at',[id,access.actor?.id ?? null,body]);
      await audit(db,{...actorLog(access.actor),action:'comment.create',entity:'post',id,req});
      return inserted;
    });
  }
  @Post('posts/:id/interest')
  async interest(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const id=parse(uuid,raw);
    const {kind}=parse(z.object({kind:z.enum(['learn','buy_work'])}).strict(),input);
    const access=await actorFor(req,'interest.create');
    return transaction(async db=>{
      await post(db,id);
      const result=await db.query(`INSERT INTO post_interests(post_id,user_id,anonymous_actor_hash,intent)
        SELECT $1,$2,$3,$4 WHERE $2::uuid IS NOT NULL OR NOT EXISTS(SELECT 1 FROM post_interests WHERE post_id=$1 AND anonymous_actor_hash=$3 AND intent=$4)
        ON CONFLICT DO NOTHING`,[id,access.actor?.id ?? null,access.hash,kind]);
      if (result.rowCount) await audit(db,{...actorLog(access.actor),action:'interest.create',entity:'post',id,req});
      return {recorded:true};
    });
  }
  @Post('posts/:id/claim')
  async claim(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const id=parse(uuid,raw);
    const data=parse(z.object({claimant_name:short,relationship:short.optional(),evidence_text:content.optional(),
      evidence_media_ids:z.array(uuid).max(0).optional(),wants_voice_callback:z.boolean(),phone_e164:phone.optional(),
      preferred_language:z.enum(['en','hi'])}).strict().refine(data=>!data.wants_voice_callback || !!data.phone_e164,'Enter a phone number for the callback.'),input);
    const access=await actorFor(req,'claim.create',data.wants_voice_callback);
    return transaction(db=>idempotent(db,req,access.scope,async()=>{
      const source=await post(db,id);
      const claim=(await one<{id:string}>(db,`INSERT INTO post_claims(post_id,claimant_name,claimant_contact,evidence_summary)
        VALUES ($1,$2,$3,$4) RETURNING id`,[id,data.claimant_name,data.phone_e164 ?? null,data.evidence_text ?? null]))!;
      const caseId=await openCase(db,{kind:'post_identity_dispute',origin:'claim',id:claim.id,actorKind:'user',actorId:access.actor?.id,
        reason:data.wants_voice_callback?'Claimant requested a voice callback.':'Claim submitted for attribution review.',postId:id,makerId:source.linked_maker_id ?? undefined});
      if (source.area_id) await db.query('UPDATE cases SET area_id=$2 WHERE id=$1',[caseId,source.area_id]);
      if (data.wants_voice_callback) {
        const target=source.area_id ?? (await one<{id:string}>(db,'SELECT id FROM areas WHERE in_pilot ORDER BY code LIMIT 1'))?.id;
        if (target) await db.query(`INSERT INTO tasks(kind,area_id,maker_id,case_id) VALUES ('callback',$1,$2,$3)`,[target,source.linked_maker_id,caseId]);
      }
      await db.query(`INSERT INTO moderation_items(source,target_type,target_id,case_id) VALUES ('claim','post',$1,$2)`,[id,caseId]);
      await audit(db,{...actorLog(access.actor),action:'claim.submit',entity:'post_claim',id:claim.id,req});
      return {claim_id:claim.id,status:'submitted'};
    }));
  }
  @Post('reports')
  async report(@Req() req:Request,@Body() input:unknown) {
    const data=parse(z.object({target_type:z.enum(['post','comment','maker_profile']),target_id:uuid,
      reason_code:z.enum(['copied_images','false_attribution','inaccurate','spam','offensive','duplicate','other']),details:content.optional()}).strict(),input);
    const access=await actorFor(req,'report.create');
    return transaction(async db=>{
      const targetQuery={
        post:'SELECT id FROM post_public WHERE id=$1',comment:"SELECT id FROM post_comments WHERE id=$1 AND status='visible'",
        maker_profile:'SELECT id FROM maker_public WHERE id=$1',
      }[data.target_type];
      if (!await one(db,targetQuery,[data.target_id])) throw missing();
      const report=(await one<{id:string}>(db,`INSERT INTO reports(target_type,target_id,reporter_user_id,anonymous_actor_hash,reason,details)
        VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,[data.target_type,data.target_id,access.actor?.id ?? null,access.hash,data.reason_code,data.details ?? null]))!;
      await db.query(`INSERT INTO moderation_items(source,target_type,target_id,report_id) VALUES ('report',$1,$2,$3)`,[data.target_type,data.target_id,report.id]);
      await audit(db,{...actorLog(access.actor),action:'report.submit',entity:'report',id:report.id,req});
      return {report_id:report.id};
    });
  }
}
