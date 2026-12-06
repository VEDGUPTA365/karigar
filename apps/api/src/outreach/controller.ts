import { Body,Controller,Get,Param,Post,Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { type DB,json,one,pool,transaction } from '../common/db';
import { conflict,denied,missing,parse } from '../common/http';
import { audit,idempotent,requireConfig,uuid } from '../common/policy';
import { staff,type Actor } from '../iam/auth';
import { areaAccess } from '../cases/controller';

const reason=z.string().trim().min(4).max(1000);
async function candidate(db:DB,actor:Actor,id:string) {
  const row=await one<{id:string;area_id:string|null;status:string;assigned_to:string|null}>(db,`SELECT id,area_id,status,assigned_to
    FROM candidate_makers WHERE id=$1 FOR UPDATE`,[id]);
  if(!row||!await areaAccess(db,actor,row.area_id))throw missing();
  return row;
}

@Controller('staff/candidates')
export class OutreachController {
  @Get()
  async list(@Req() req:Request) {
    const actor=await staff(req,'outreach.manage');
    return {items:(await pool.query(`SELECT c.id,c.label,c.status,c.area_id,a.name AS area,c.assigned_to,u.display_name AS assignee,
      s.total::float8 AS score,s.reasons,s.components FROM candidate_makers c LEFT JOIN areas a ON a.id=c.area_id
      LEFT JOIN users u ON u.id=c.assigned_to LEFT JOIN LATERAL (SELECT total,reasons,components FROM outreach_scores WHERE candidate_id=c.id
      ORDER BY computed_at DESC LIMIT 1) s ON true
      WHERE $1 OR c.area_id IN (SELECT area_id FROM staff_areas WHERE user_id=$2) ORDER BY s.total DESC NULLS LAST,c.created_at LIMIT 100`,
      [actor.role==='admin',actor.id])).rows};
  }
  @Post()
  async create(@Req() req:Request,@Body() body:unknown) {
    const actor=await staff(req,'outreach.manage');
    const data=parse(z.object({label:z.string().trim().min(2).max(150),area_id:uuid,post_ids:z.array(uuid).min(1).max(20)}).strict(),body);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      if(!await areaAccess(db,actor,data.area_id))throw missing();
      if(!await one(db,'SELECT id FROM areas WHERE id=$1 AND in_pilot',[data.area_id]))throw conflict('The candidate needs a pilot area.');
      const id=(await one<{id:string}>(db,'INSERT INTO candidate_makers(label,area_id) VALUES ($1,$2) RETURNING id',[data.label,data.area_id]))!.id;
      for(const postId of new Set(data.post_ids)) {
        const found=await db.query(`INSERT INTO candidate_post_links(candidate_id,post_id,match_confidence,match_basis,linked_by_type)
          SELECT $1,p.id,1,'staff nomination','staff' FROM posts p WHERE p.id=$2`,[id,postId]);
        if(!found.rowCount)throw missing();
      }
      await audit(db,{actor:'staff',actorId:actor.id,action:'outreach.nominate',entity:'candidate',id,req});
      return {id,status:'unassigned'};
    }));
  }
  @Post(':id/assign')
  async assign(@Req() req:Request,@Param('id') raw:string,@Body() body:unknown) {
    const actor=await staff(req,'outreach.manage'),id=parse(uuid,raw);
    const input=parse(z.object({assigned_to:uuid,reason}).strict(),body);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const current=await candidate(db,actor,id);
      if(['declined','unreachable','closed'].includes(current.status))throw conflict('Record a new contact before reopening outreach.');
      const owner=await one<{staff_role:'admin'|'coordinator'}>(db,'SELECT staff_role FROM staff_profiles WHERE user_id=$1 AND deactivated_at IS NULL',[input.assigned_to]);
      if(!owner||!await areaAccess(db,{...actor,role:owner.staff_role,id:input.assigned_to},current.area_id))throw missing();
      await db.query(`UPDATE candidate_makers SET assigned_to=$2,status=CASE WHEN status='unassigned' THEN 'assigned' ELSE status END WHERE id=$1`,[id,input.assigned_to]);
      await db.query(`INSERT INTO outreach_events(candidate_id,event_type,actor_id,reason) VALUES ($1,'assigned',$2,$3)`,[id,actor.id,input.reason]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'outreach.assign',entity:'candidate',id,reason:input.reason,req});
      return {assigned:true};
    }));
  }
  @Post(':id/score')
  async score(@Req() req:Request,@Param('id') raw:string) {
    const actor=await staff(req,'outreach.manage'),id=parse(uuid,raw);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      await candidate(db,actor,id);
      const cfg=await requireConfig(db,['outreach.weights'],req);
      const weights=parse(z.object({buy_interest:z.number().min(0),enquiry:z.number().min(0),contact:z.number().min(0),
        evidence:z.number().min(0),coverage:z.number().min(0),waiting_days:z.number().min(0)}).strict(),cfg['outreach.weights']);
      const metrics=(await one<{post_ids:string[];buy_interest:number;enquiry:number;contact:number;evidence:number;coverage:number;waiting_days:number}>(db,`
        WITH linked AS (SELECT post_id FROM candidate_post_links WHERE candidate_id=$1)
        SELECT ARRAY(SELECT post_id FROM linked ORDER BY post_id) AS post_ids,
          (SELECT count(*)::int FROM post_interests WHERE post_id IN (SELECT post_id FROM linked) AND intent='buy_work') AS buy_interest,
          (SELECT count(*)::int FROM post_interests WHERE post_id IN (SELECT post_id FROM linked) AND (intent='learn' OR note IS NOT NULL)) AS enquiry,
          CASE WHEN EXISTS(SELECT 1 FROM post_private_leads WHERE post_id IN (SELECT post_id FROM linked)
            AND (maker_phone_e164 IS NOT NULL OR maker_address IS NOT NULL)) THEN 1 ELSE 0 END AS contact,
          (SELECT count(DISTINCT p.id)::int FROM posts p JOIN post_media pm ON pm.post_id=p.id WHERE p.id IN (SELECT post_id FROM linked)) AS evidence,
          CASE WHEN assigned_to IS NULL THEN 0 ELSE 1 END AS coverage,
          greatest(0,extract(day FROM now()-created_at)::int) AS waiting_days
        FROM candidate_makers WHERE id=$1`,[id]))!;
      const components=Object.fromEntries(Object.entries(weights).map(([key,value])=>[key,metrics[key as keyof typeof weights]*value]));
      const total=Object.values(components).reduce((a,b)=>a+b,0);
      const version=await one<{at:string}>(db,`SELECT updated_at::text AS at FROM config_parameters WHERE key='outreach.weights'`);
      const reasons=Object.keys(components).filter(key=>components[key]>0);
      await db.query(`INSERT INTO outreach_scores(candidate_id,config_version,total,components,reasons,post_ids) VALUES ($1,$2,$3,$4,$5,$6)`,
        [id,version?.at??'unknown',total,json(components),json(reasons),metrics.post_ids]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'outreach.score',entity:'candidate',id,req});
      return {total,components,reasons};
    }));
  }
  @Post(':id/override-rank')
  async override(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'outreach.manage'),id=parse(uuid,raw);
    const data=parse(z.object({score:z.number().min(0).max(99999),reason}).strict(),input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      await candidate(db,actor,id);
      await db.query(`INSERT INTO outreach_events(candidate_id,event_type,actor_id,reason) VALUES ($1,'override_rank',$2,$3)`,[id,actor.id,data.reason]);
      await db.query(`INSERT INTO outreach_scores(candidate_id,config_version,total,components,reasons,post_ids)
        VALUES ($1,'human_override',$2,'{}',$3,ARRAY(SELECT post_id FROM candidate_post_links WHERE candidate_id=$1))`,[id,data.score,json([data.reason])]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'outreach.override_rank',entity:'candidate',id,reason:data.reason,req});
      return {recorded:true};
    }));
  }
  @Post('merge')
  async merge(@Req() req:Request,@Body() input:unknown) {
    const actor=await staff(req,'outreach.manage');
    if(actor.role!=='admin')throw denied();
    const data=parse(z.object({suggestion_id:uuid,keep:uuid,reason}).strict(),input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const picked=await one<{candidate_a:string;candidate_b:string;status:string}>(db,
        'SELECT candidate_a,candidate_b,status FROM merge_suggestions WHERE id=$1 FOR UPDATE',[data.suggestion_id]);
      if(!picked)throw missing();
      if(picked.status!=='open'||![picked.candidate_a,picked.candidate_b].includes(data.keep))throw conflict('Choose one open candidate from this suggestion.');
      const removed=picked.candidate_a===data.keep?picked.candidate_b:picked.candidate_a;
      await db.query('SELECT id FROM candidate_makers WHERE id=ANY($1) ORDER BY id FOR UPDATE',[[data.keep,removed]]);
      const makers=await db.query('SELECT id FROM candidate_makers WHERE id=ANY($1) AND maker_id IS NOT NULL',[[data.keep,removed]]);
      if((makers.rowCount??0)>1)throw conflict('Two separately onboarded makers require a dedicated identity review.');
      await db.query(`INSERT INTO candidate_post_links(candidate_id,post_id,match_confidence,match_basis,linked_by_type)
        SELECT $1,post_id,match_confidence,'staff reviewed merge','staff' FROM candidate_post_links WHERE candidate_id=$2 ON CONFLICT DO NOTHING`,[data.keep,removed]);
      await db.query('UPDATE posts SET candidate_maker_id=$1 WHERE candidate_maker_id=$2',[data.keep,removed]);
      await db.query(`UPDATE candidate_makers SET status='closed',closed_reason=$2 WHERE id=$1`,[removed,data.reason]);
      await db.query(`UPDATE merge_suggestions SET status='merged',resolved_by=$2,resolved_at=now() WHERE id=$1`,[data.suggestion_id,actor.id]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'outreach.merge',entity:'candidate',id:data.keep,reason:data.reason,req});
      return {candidate_id:data.keep};
    }));
  }
}
