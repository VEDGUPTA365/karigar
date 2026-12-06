import { randomUUID } from 'node:crypto';
import { type DB, one } from '../common/db';
import { audit } from '../common/policy';

export async function openCase(db: DB, input: {
  kind:string; origin:string; id:string; reason:string; actorKind:'user'|'system'|'staff'|'simulator';
  actorId?:string; orderId?:string; commissionId?:string; postId?:string; makerId?:string; simulated?:boolean;
}) {
  const id=randomUUID();
  const area=input.makerId ? await one<{area_id:string}>(db,'SELECT area_id FROM makers WHERE id=$1',[input.makerId]) : undefined;
  await db.query(`INSERT INTO cases(id,case_no,class,origin_type,origin_id,reason,opened_by_type,opened_by_id,area_id,order_id,commission_id,post_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
    [id,'C-'+id.slice(0,8).toUpperCase(),input.kind,input.origin,input.id,input.reason,input.actorKind,input.actorId ?? null,
      area?.area_id ?? null,input.orderId ?? null,input.commissionId ?? null,input.postId ?? null]);
  await db.query(`INSERT INTO case_events(case_id,event_type,actor_type,actor_id) VALUES ($1,'opened',$2,$3)`,[id,input.actorKind,input.actorId ?? null]);
  await audit(db,{actor:input.actorKind,actorId:input.actorId,action:'case.open',entity:'case',id,simulated:input.simulated,after:{class:input.kind}});
  return id;
}

export async function callbackTask(db: DB, makerId: string, caseId?: string) {
  return one<{id:string}>(db,`INSERT INTO tasks(kind,maker_id,area_id,assignee_id,case_id)
    SELECT 'callback',id,area_id,assigned_coordinator_id,$2 FROM makers WHERE id=$1 RETURNING id`,[makerId,caseId ?? null]);
}
