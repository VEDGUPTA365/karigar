import { Body,Controller,Get,Param,Post,Put,Req } from '@nestjs/common';
import type { Request } from 'express';
import { registration } from '@karigar/shared';
import { z } from 'zod';
import { json,one,pool,transaction } from '../common/db';
import { conflict,denied,invalid,missing,parse } from '../common/http';
import { audit,uuid } from '../common/policy';
import { hashPassword } from '../common/security';
import { staff } from '../iam/auth';
import { quietHours,retryPolicy } from '../comms/timing';

const gates:Record<string,string[]> = {
  'Maker onboarding':['pilot.area_ids','pilot.languages','onboarding.verification_procedure'],
  'Store-held checkout':['stores.points','inventory.acceptance_rules','reservation.checkout_expiry_min'],
  'Maker-held requests':['avail.response_window_min','avail.payment_window_min','holds.max_active_per_buyer'],
  'Delivery':['shipping.serviceable_pincodes','shipping.carrier','shipping.price_rules','packing.standards'],
  'Payments':['fees.schedule_id','payments.provider','payments.fund_flow','tax.treatment'],
  'Payouts':['payouts.timing','payments.materials_advance_timing'],
  'Commissions':['commission.quote_expiry_h','commission.cancellation_templates','commission.advance_range','comms.language_quality_signoff'],
  'Visual briefs':['fees.visual_brief','commission.print_service_area'],
  'Maker calls':['comms.provider','comms.quiet_hours','comms.retry_policy','recording.notice_text_id','retention.recording_days'],
  'Cases':['cases.sla_targets','cases.capacity','cases.routing_rules','help.remedy_rules'],
};
const configInput=z.object({value:z.unknown(),status:z.enum(['UNSET','TEST_VALUE','APPROVED']),reason:z.string().trim().min(4).max(500),
  source_decision_entry:z.string().trim().min(1).max(300).optional()}).strict()
  .refine(input=>input.status==='UNSET'?input.value===null:input.value!==null && input.value!==undefined,'The value must match the configuration status.')
  .refine(input=>input.status!=='APPROVED'||!!input.source_decision_entry,'An approved policy requires a decision reference.');
const numericKeys=['orders.max_quantity','reservation.checkout_expiry_min','avail.response_window_min','avail.payment_window_min',
  'holds.max_active_per_buyer','tokens.request_ttl_h','tokens.simple_view_ttl_d','tokens.binding_ttl_min','commission.quote_expiry_h'];
const boolKeys=['community.anonymous_report_enabled','content.alternate_language_versions','content.machine_translation_public','orders.buyer_can_cancel_before_response'];
const schemaFor=(key:string)=>{
  if(numericKeys.includes(key))return z.number().int().positive().max(100_000);
  if(boolKeys.includes(key))return z.boolean();
  if(key==='comms.quiet_hours')return quietHours.refine(cfg=>{try {new Intl.DateTimeFormat('en',{timeZone:cfg.tz});return true;}catch{return false;}},'Use a valid IANA timezone.');
  if(key==='comms.retry_policy')return retryPolicy;
  if(key==='comms.high_impact_min_confidence')return z.number().min(0).max(1);
  if(key==='makers.studio_access_mode')return z.enum(['invite_only','disabled']);
  if(key==='community.login_required_actions')return z.array(z.enum(['post.create','comment.create','reaction.create','interest.create','claim.create','report.create','save.create']));
  if(key==='shipping.price_rules')return z.object({flat_paise:z.number().int().nonnegative()}).strict();
  if(key==='commission.advance_range')return z.object({min:z.number().min(1).max(100),max:z.number().min(1).max(100)}).refine(x=>x.min<=x.max);
  return z.unknown();
};

@Controller('admin')
export class AdminController {
  @Get('dashboard')
  async dashboard(@Req() req:Request) {
    const actor=await staff(req,'launch_gates.view');
    if(actor.role!=='admin')throw denied();
    return one(pool,`SELECT (SELECT count(*)::int FROM cases WHERE status NOT IN ('resolved','closed')) AS open_cases,
      (SELECT count(*)::int FROM tasks WHERE status IN ('open','in_progress')) AS open_tasks,
      (SELECT count(*)::int FROM call_attempts WHERE status IN ('scheduled','ringing','in_conversation')) AS active_calls,
      (SELECT count(*)::int FROM config_parameters WHERE status='UNSET') AS unset_policies,
      (SELECT count(*)::int FROM moderation_items WHERE status<>'resolved') AS moderation_items,
      (SELECT count(*)::int FROM cases WHERE next_action_due_at<now() AND status NOT IN ('resolved','closed')) AS overdue_cases`);
  }
  @Get('config')
  async config(@Req() req:Request) {
    await staff(req,'config.read');
    return {items:(await pool.query('SELECT key,value,status,source_decision,label,updated_at FROM config_parameters ORDER BY source_decision,key')).rows};
  }
  @Put('config/:key')
  async update(@Req() req:Request,@Param('key') key:string,@Body() input:unknown) {
    const actor=await staff(req,'config.write');
    if(actor.role!=='admin')throw denied();
    const data=parse(configInput,input);
    if(data.status!=='UNSET') parse(schemaFor(key),data.value);
    return transaction(async db=>{
      const row=await one<{value:unknown;status:string;source_decision:string}>(db,`SELECT value,status,source_decision FROM config_parameters WHERE key=$1 FOR UPDATE`,[key]);
      if(!row)throw missing();
      const header=req.get('If-Match');
      if(header) {
        const version=await one<{updated_at:Date}>(db,'SELECT updated_at FROM config_parameters WHERE key=$1',[key]);
        if(header!==version?.updated_at.toISOString())throw conflict('The configuration changed. Refresh before editing.');
      }
      const updated=await one(db,`UPDATE config_parameters SET value=$2,status=$3,updated_by=$4 WHERE key=$1
        RETURNING key,value,status,source_decision,updated_at`,[key,data.value===null?null:json(data.value),data.status,actor.id]);
      await db.query(`INSERT INTO config_history(key,old_value,new_value,old_status,new_status,changed_by,reason,decision_log_ref)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,[key,row.value===null?null:json(row.value),data.value===null?null:json(data.value),
        row.status,data.status,actor.id,data.reason,data.source_decision_entry ?? null]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'config.update',entity:'config',after:{key,status:data.status},reason:data.reason,req});
      return updated;
    });
  }
  @Get('launch-gates')
  async launchGates(@Req() req:Request) {
    await staff(req,'launch_gates.view');
    const {rows}=await pool.query<{key:string;status:'UNSET'|'TEST_VALUE'|'APPROVED';source_decision:string;label:string}>(
      'SELECT key,status,source_decision,label FROM config_parameters ORDER BY source_decision,key');
    const lookup=new Map(rows.map(row=>[row.key,row.status]));
    const flows=Object.entries(gates).map(([label,keys])=>({label,keys,blocked:keys.filter(key=>lookup.get(key)!=='APPROVED')}));
    return {items:rows,flows};
  }
  @Get('audit')
  async log(@Req() req:Request) {
    const actor=await staff(req,'audit.read');
    if(actor.role!=='admin')throw denied();
    const {rows}=await pool.query(`SELECT id,occurred_at,actor_type,action,entity_type,entity_id,reason,request_id,is_simulated
      FROM audit_log ORDER BY id DESC LIMIT 100`);
    return {items:rows};
  }
  @Get('staff')
  async listStaff(@Req() req:Request) {
    const actor=await staff(req,'staff.manage');
    if(actor.role!=='admin')throw denied();
    return {items:(await pool.query(`SELECT u.id,u.display_name,u.email,u.status,p.staff_role,p.deactivated_at
      FROM users u JOIN staff_profiles p ON p.user_id=u.id ORDER BY u.display_name`)).rows};
  }
  @Post('staff')
  async newStaff(@Req() req:Request,@Body() input:unknown) {
    const actor=await staff(req,'staff.manage');
    if(actor.role!=='admin')throw denied();
    const data=parse(registration.extend({staff_role:z.enum(['admin','coordinator']),area_ids:z.array(uuid).default([])}),input);
    if(data.staff_role==='coordinator'&&!data.area_ids.length)throw invalid('Assign at least one pilot area to the coordinator.');
    const hash=await hashPassword(data.password);
    return transaction(async db=>{
      const available=await db.query('SELECT id FROM areas WHERE id=ANY($1) AND in_pilot',[data.area_ids]);
      if(available.rows.length!==new Set(data.area_ids).size)throw invalid('Choose existing pilot areas.');
      const account=await one<{id:string}>(db,`INSERT INTO users(email,display_name,password_hash,phone_e164,preferred_language,email_verified_at,user_kind)
        VALUES ($1,$2,$3,$4,$5,now(),'staff') ON CONFLICT DO NOTHING RETURNING id`,[data.email,data.display_name,hash,data.phone_e164,data.preferred_language]);
      if(!account)throw conflict('An account already uses this email address.');
      await db.query('INSERT INTO staff_profiles(user_id,staff_role,created_by,must_change_password) VALUES ($1,$2,$3,false)',[account.id,data.staff_role,actor.id]);
      for(const area of new Set(data.area_ids))await db.query('INSERT INTO staff_areas(user_id,area_id) VALUES ($1,$2)',[account.id,area]);
      if(data.staff_role==='admin')await db.query('INSERT INTO user_permissions(user_id,permission_code,granted_by) SELECT $1,code,$2 FROM permissions',[account.id,actor.id]);
      else await db.query(`INSERT INTO user_permissions(user_id,permission_code,granted_by) SELECT $1,code,$2 FROM permissions
        WHERE code=ANY($3)`,[account.id,actor.id,['cases.manage','maker.onboard','maker.view_private','custody.record','claims.verify','outreach.manage']]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'staff.create',entity:'user',id:account.id,req,after:{role:data.staff_role}});
      return {id:account.id,staff_role:data.staff_role};
    });
  }
  @Put('staff/:id')
  async deactivate(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'staff.manage');
    if(actor.role!=='admin')throw denied();
    const id=parse(uuid,raw);
    const {reason}=parse(z.object({status:z.literal('deactivated'),reason:z.string().trim().min(4).max(500)}).strict(),input);
    if(id===actor.id)throw conflict('Another administrator must deactivate your account.');
    return transaction(async db=>{
      const row=await one(db,`UPDATE staff_profiles SET deactivated_at=now() WHERE user_id=$1 AND deactivated_at IS NULL RETURNING user_id`,[id]);
      if(!row)throw missing();
      await db.query(`UPDATE users SET status='deactivated' WHERE id=$1`,[id]);
      await audit(db,{actor:'staff',actorId:actor.id,action:'staff.deactivate',entity:'user',id,reason,req});
      return {deactivated:true};
    });
  }
}
