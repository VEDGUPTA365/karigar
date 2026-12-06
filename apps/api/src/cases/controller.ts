import { Body,Controller,Get,Param,Post,Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { type DB,one,pool,transaction } from '../common/db';
import { conflict,missing,parse } from '../common/http';
import { audit,idempotent,uuid } from '../common/policy';
import { staff,type Actor } from '../iam/auth';

export async function areaAccess(db:DB,actor:Actor,area:string|null) {
  return actor.role==='admin' || Boolean(area && await one(db,'SELECT 1 AS ok FROM staff_areas WHERE user_id=$1 AND area_id=$2',[actor.id,area]));
}
export async function staffCase(db:DB,actor:Actor,id:string) {
  const item=await one<{id:string;owner_id:string|null;area_id:string|null;status:string;version:number}>(db,
    'SELECT id,area_id,owner_id,status,version FROM cases WHERE id=$1 FOR UPDATE',[id]);
  if(!item || !await areaAccess(db,actor,item.area_id))throw missing();
  return item;
}

@Controller('staff')
export class CasesController {
  @Get('tasks')
  async tasks(@Req() req:Request) {
    const actor=await staff(req,'cases.manage');
    const {rows}=await pool.query(`SELECT t.id,t.kind,t.status,t.due_at,t.case_id,m.display_name AS maker,a.name AS area
      FROM tasks t JOIN areas a ON a.id=t.area_id LEFT JOIN makers m ON m.id=t.maker_id
      WHERE ($1 OR t.area_id IN (SELECT area_id FROM staff_areas WHERE user_id=$2)) AND t.status NOT IN ('done','cancelled')
      ORDER BY t.due_at NULLS LAST,t.created_at LIMIT 100`,[actor.role==='admin',actor.id]);
    return {items:rows};
  }
  @Get('cases')
  async list(@Req() req:Request) {
    const actor=await staff(req,'cases.manage');
    const {rows}=await pool.query(`SELECT c.id,c.case_no,c.class,c.status,c.reason,c.owner_id,c.next_action,c.next_action_due_at,c.version,
      u.display_name AS owner,c.next_action_due_at<now() AND c.status NOT IN ('resolved','closed') AS overdue
      FROM cases c LEFT JOIN users u ON u.id=c.owner_id WHERE $1 OR c.area_id IN (SELECT area_id FROM staff_areas WHERE user_id=$2)
      ORDER BY c.next_action_due_at NULLS LAST,c.opened_at DESC LIMIT 100`,[actor.role==='admin',actor.id]);
    return {items:rows};
  }
  @Post('cases/:id/events')
  async event(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'cases.manage'),id=parse(uuid,raw);
    const data=parse(z.discriminatedUnion('event',[
      z.object({event:z.literal('assign'),owner_id:uuid,next_action:z.string().trim().min(3).max(500),due_at:z.iso.datetime().optional()}),
      z.object({event:z.literal('note'),visibility:z.enum(['internal','buyer_visible']),body:z.string().trim().min(1).max(4000)}),
    ]),input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const c=await staffCase(db,actor,id);
      const version=req.get('If-Match');
      if(version&&Number(version)!==c.version)throw conflict('The case has changed.');
      if(c.status==='closed')throw conflict('This case is closed.');
      if(data.event==='assign') {
        const owner=await one<{staff_role:string}>(db,'SELECT staff_role FROM staff_profiles WHERE user_id=$1 AND deactivated_at IS NULL',[data.owner_id]);
        if(!owner || (owner.staff_role!=='admin' && !await areaAccess(db,{...actor,id:data.owner_id,role:'coordinator'},c.area_id)))throw missing();
        await db.query(`UPDATE cases SET status='assigned',owner_id=$2,next_action=$3,next_action_due_at=$4,version=version+1 WHERE id=$1`,
          [id,data.owner_id,data.next_action,data.due_at ?? null]);
        await db.query(`INSERT INTO case_events(case_id,event_type,from_owner,to_owner,next_action,actor_id,actor_type)
          VALUES ($1,$2,$3,$4,$5,$6,'staff')`,[id,c.owner_id?'handoff':'assigned',c.owner_id,data.owner_id,data.next_action,actor.id]);
      } else {
        await db.query('INSERT INTO case_notes(case_id,visibility,body,author_id) VALUES ($1,$2,$3,$4)',[id,data.visibility,data.body,actor.id]);
        await db.query(`INSERT INTO case_events(case_id,event_type,actor_id,actor_type) VALUES ($1,'note_added',$2,'staff')`,[id,actor.id]);
      }
      await audit(db,{actor:'staff',actorId:actor.id,action:'case.'+data.event,entity:'case',id,req});
      return {saved:true};
    }));
  }
  @Post('cases/:id/resolve')
  async resolveCase(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'cases.manage'),id=parse(uuid,raw);
    const {resolution}=parse(z.object({resolution:z.string().trim().min(4).max(2500)}),input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const c=await staffCase(db,actor,id);
      if(!c.owner_id || ['resolved','closed'].includes(c.status))throw conflict('Assign a case owner before resolving the case.');
      await db.query(`UPDATE cases SET status='resolved',resolution=$2,resolved_at=now(),version=version+1 WHERE id=$1`,[id,resolution]);
      await db.query(`INSERT INTO case_events(case_id,event_type,actor_id,actor_type) VALUES ($1,'resolved',$2,'staff')`,[id,actor.id]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'case.resolve',entity:'case',id,req});
      return {resolved:true};
    }));
  }
}
