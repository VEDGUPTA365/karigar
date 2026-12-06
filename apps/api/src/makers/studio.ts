import { Body,Controller,Get,HttpCode,Param,Post,Put,Req,Res } from '@nestjs/common';
import type { Request,Response } from 'express';
import { z } from 'zod';
import { password } from '@karigar/shared';
import { type DB,one,json,pool,transaction } from '../common/db';
import { ApiError,conflict,denied,missing,parse } from '../common/http';
import { audit,emit,idempotent,rateLimit,requireConfig,uuid } from '../common/policy';
import { equal,hashPassword,isProduction,randomToken,sha256,verifyPassword } from '../common/security';
import { cookie,staff } from '../iam/auth';
import { areaAccess } from '../cases/controller';
import { enqueueContact } from '../comms/enqueue';
import { makerToday } from './tokens';

const token=z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const identifier=z.string().trim().min(3).max(100).regex(/^[\p{L}\p{N}._+-]+$/u);
interface StudioActor {id:string;display_name:string;primary_language:string;session_id:string;csrf_secret_hash:Buffer}

async function studioGate(db:DB,req?:Request) {
  const config=await requireConfig(db,['makers.studio_access_mode'],req);
  if(config['makers.studio_access_mode']!=='invite_only')throw missing();
}
export async function studioActor(req:Request) {
  await studioGate(pool,req);
  const raw=cookie(req,'karigar_studio');
  const actor=raw&&token.safeParse(raw).success?await one<StudioActor>(pool,`
    SELECT m.id,m.display_name,m.primary_language,s.id AS session_id,s.csrf_secret_hash FROM studio_sessions s
    JOIN maker_credentials c ON c.maker_id=s.maker_id AND c.enabled JOIN makers m ON m.id=s.maker_id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now()`,[sha256(raw)]):undefined;
  if(!actor)throw new ApiError('AUTH_REQUIRED',401,'Sign in with your invited Studio account.');
  if(!['GET','HEAD'].includes(req.method)) {
    const csrf=cookie(req,'karigar_studio_csrf'),header=req.get('X-CSRF-Token');
    if(!csrf||!header||!equal(csrf,header)||!equal(sha256(csrf),actor.csrf_secret_hash))throw denied();
  }
  return actor;
}
const cookieOptions={httpOnly:true,secure:isProduction(),sameSite:'strict' as const,path:'/',maxAge:8*60*60*1000};

@Controller('staff')
export class StudioInvitesController {
  @Post('makers/:id/studio-invite')
  async invite(@Req() req:Request,@Param('id') raw:string) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      await studioGate(db,req);
      const maker=await one<{area_id:string;phone_e164:string;primary_language:string}>(db,`
        SELECT m.area_id,m.primary_language,p.phone_e164 FROM makers m JOIN maker_private p ON p.maker_id=m.id AND p.phone_e164 IS NOT NULL
        WHERE m.id=$1 FOR UPDATE OF m`,[id]);
      if(!maker||!await areaAccess(db,actor,maker.area_id))throw missing();
      const cfg=await requireConfig(db,['tokens.request_ttl_h'],req);
      const rawToken=randomToken();
      await db.query('UPDATE studio_invites SET used_at=now() WHERE maker_id=$1 AND used_at IS NULL',[id]);
      const invite=(await one<{id:string}>(db,`INSERT INTO studio_invites(maker_id,token_hash,issued_by,expires_at)
        VALUES ($1,$2,$3,now()+$4*interval '1 hour') RETURNING id`,[id,sha256(rawToken),actor.id,cfg['tokens.request_ttl_h']]))!;
      const msg=(await one<{id:string}>(db,`INSERT INTO messages(channel,recipient_type,recipient_id,to_address,template_ref,language,
        body_rendered,subject_type,subject_id,provider,is_simulated) VALUES ('sms','maker',$1,$2,'studio.invite.v1',$3,$4,'studio_invite',$5,'simulated',true) RETURNING id`,
        [id,maker.phone_e164,maker.primary_language,(process.env.PUBLIC_WEB_ORIGIN??'http://localhost:3000')+'/studio#'+rawToken,invite.id]))!;
      await emit(db,'comms.send_message','message',msg.id);
      await audit(db,{actor:'staff',actorId:actor.id,action:'studio.invite',entity:'maker',id,req,simulated:true});
      return {invite_id:invite.id,is_simulated:true,...(!isProduction()?{local_link:(process.env.PUBLIC_WEB_ORIGIN??'http://localhost:3000')+'/studio#'+rawToken}:{})};
    }));
  }
}

const proposalSchema=z.object({
  deliverable_text:z.string().trim().min(10).max(4000),materials_text:z.string().trim().max(500).optional(),
  dimensions_text:z.string().trim().max(500).optional(),handmade_variation_text:z.string().trim().min(1).max(1000),
  artwork_price_paise:z.number().int().positive().max(90_000_000), maker_payout_paise:z.number().int().nonnegative(),
  making_days:z.number().int().positive().max(1000),dispatch_days:z.number().int().positive().max(1000),
  advance_paise:z.number().int().positive(),revisions_included:z.number().int().nonnegative().max(20),
}).strict().refine(p=>p.maker_payout_paise<=p.artwork_price_paise && p.advance_paise<=p.artwork_price_paise,'The payout and advance cannot exceed the total.');

@Controller('studio')
export class StudioController {
  @Post('accept-invite')
  async accept(@Req() req:Request,@Body() body:unknown) {
    const input=parse(z.object({token,login_identifier:identifier,password}).strict(),body);
    await studioGate(pool,req);
    await rateLimit(req,'studio-invite',req.ip??'',12,600);
    const hash=await hashPassword(input.password);
    return transaction(async db=>{
      const invitation=await one<{id:string;maker_id:string;issued_by:string}>(db,`SELECT id,maker_id,issued_by FROM studio_invites
        WHERE token_hash=$1 AND expires_at>now() AND used_at IS NULL FOR UPDATE`,[sha256(input.token)]);
      if(!invitation)throw new ApiError('TOKEN_INVALID',401,'This Studio invitation is invalid or expired.');
      const taken=await one(db,'SELECT maker_id FROM maker_credentials WHERE login_identifier=$1 AND maker_id<>$2',[input.login_identifier,invitation.maker_id]);
      if(taken)throw conflict('Choose another Studio username.');
      await db.query(`INSERT INTO maker_credentials(maker_id,login_identifier,password_hash,enabled,invited_by,invited_at,activated_at)
        VALUES ($1,$2,$3,true,$4,now(),now()) ON CONFLICT(maker_id) DO UPDATE SET login_identifier=excluded.login_identifier,
        password_hash=excluded.password_hash,enabled=true,activated_at=now()`,[invitation.maker_id,input.login_identifier,hash,invitation.issued_by]);
      await db.query('UPDATE studio_invites SET used_at=now() WHERE id=$1',[invitation.id]);
      await db.query('UPDATE studio_sessions SET revoked_at=now() WHERE maker_id=$1 AND revoked_at IS NULL',[invitation.maker_id]);
      await audit(db,{actor:'maker_token',actorId:invitation.id,action:'studio.accept_invite',entity:'maker',id:invitation.maker_id,req});
      return {activated:true};
    });
  }
  @Post('login') @HttpCode(200)
  async login(@Req() req:Request,@Res({passthrough:true}) res:Response,@Body() body:unknown) {
    const input=parse(z.object({login_identifier:identifier,password:z.string().min(1).max(128)}).strict(),body);
    await studioGate(pool,req);
    await rateLimit(req,'studio-login-ip',req.ip??'',25,600);
    await rateLimit(req,'studio-login-user',input.login_identifier.toLowerCase(),10,600);
    const actor=await one<{maker_id:string;password_hash:string}>(pool,`SELECT maker_id,password_hash FROM maker_credentials WHERE login_identifier=$1 AND enabled`,
      [input.login_identifier]);
    if(!await verifyPassword(input.password,actor?.password_hash)||!actor)throw new ApiError('AUTH_REQUIRED',401,'The Studio credentials could not be verified.');
    const raw=randomToken(),csrf=randomToken();
    await transaction(async db=>{
      const locked=await one(db,`SELECT maker_id FROM maker_credentials WHERE maker_id=$1 AND enabled AND password_hash=$2 FOR UPDATE`,[actor.maker_id,actor.password_hash]);
      if(!locked)throw denied();
      await db.query(`INSERT INTO studio_sessions(maker_id,token_hash,csrf_secret_hash,expires_at) VALUES ($1,$2,$3,now()+interval '8 hours')`,[actor.maker_id,sha256(raw),sha256(csrf)]);
      await db.query('UPDATE maker_credentials SET last_login_at=now() WHERE maker_id=$1',[actor.maker_id]);
      await audit(db,{actor:'maker_token',action:'studio.login',entity:'maker',id:actor.maker_id,req});
    });
    res.cookie('karigar_studio',raw,cookieOptions);
    res.cookie('karigar_studio_csrf',csrf,{...cookieOptions,httpOnly:false});
    return {csrfToken:csrf};
  }
  @Post('logout') @HttpCode(204)
  async logout(@Req() req:Request,@Res({passthrough:true}) res:Response) {
    const actor=await studioActor(req);
    await pool.query('UPDATE studio_sessions SET revoked_at=now() WHERE id=$1',[actor.session_id]);
    for(const name of ['karigar_studio','karigar_studio_csrf'])res.clearCookie(name,{path:'/',secure:isProduction(),sameSite:'strict'});
  }
  @Get('dashboard')
  async dashboard(@Req() req:Request) {
    const actor=await studioActor(req);
    const preferences=await one(pool,`SELECT preferred_view,channel_pref,call_window_start,call_window_end,timezone,opt_out_calls FROM maker_preferences WHERE maker_id=$1`,[actor.id]);
    return {maker:{id:actor.id,display_name:actor.display_name,language:actor.primary_language},...await makerToday(actor.id),
      preferences,csrfToken:cookie(req,'karigar_studio_csrf')};
  }
  @Put('preferences')
  async preferences(@Req() req:Request,@Body() body:unknown) {
    const actor=await studioActor(req);
    const input=parse(z.object({channel_pref:z.enum(['voice','written','studio','mixed']),call_window_start:time.nullable(),
      call_window_end:time.nullable(),opt_out_calls:z.boolean()}).strict().refine(p=>!!p.call_window_start===!!p.call_window_end,'Enter both ends of the call window.'),body);
    await transaction(async db=>{
      await db.query(`INSERT INTO maker_preferences(maker_id,channel_pref,call_window_start,call_window_end,opt_out_calls) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT(maker_id) DO UPDATE SET channel_pref=excluded.channel_pref,call_window_start=excluded.call_window_start,
        call_window_end=excluded.call_window_end,opt_out_calls=excluded.opt_out_calls`,
        [actor.id,input.channel_pref,input.call_window_start,input.call_window_end,input.opt_out_calls]);
      await audit(db,{actor:'maker_token',actorId:actor.session_id,action:'maker.preferences',entity:'maker',id:actor.id,req});
    });
    return {saved:true};
  }
  @Get('orders')
  async orders(@Req() req:Request) {
    const actor=await studioActor(req);
    return {items:(await makerToday(actor.id)).orders};
  }
  @Get('commissions')
  async commissions(@Req() req:Request) {
    const actor=await studioActor(req);
    return {items:(await makerToday(actor.id)).commissions};
  }
  @Post('commissions/:id/proposals')
  async draft(@Req() req:Request,@Param('id') raw:string,@Body() body:unknown) {
    const actor=await studioActor(req),id=parse(uuid,raw),data=parse(proposalSchema,body);
    return transaction(db=>idempotent(db,req,'studio:'+actor.id,async()=>{
      const cfg=await requireConfig(db,['commission.quote_expiry_h','commission.cancellation_templates','commission.advance_range'],req);
      const bounds=cfg['commission.advance_range'] as {min:number;max:number};
      const advancePercent=data.advance_paise*100/data.artwork_price_paise;
      if(!bounds||advancePercent<bounds.min||advancePercent>bounds.max)throw conflict('The requested advance is outside the active policy range.');
      const c=await one<{id:string;buyer_language:string;status:string;current_proposal_id:string|null}>(db,`
        SELECT c.id,c.status,c.current_proposal_id,u.preferred_language AS buyer_language FROM commissions c JOIN users u ON u.id=c.buyer_id
        WHERE c.id=$1 AND c.maker_id=$2 FOR UPDATE OF c`,[id,actor.id]);
      if(!c)throw missing();
      if(!['maker_interested','proposal_sent'].includes(c.status))throw conflict('A proposal can be drafted after you express interest.');
      if(c.current_proposal_id)await db.query(`UPDATE proposals SET status='superseded' WHERE id=$1 AND status IN ('draft','ready_for_buyer','sent','buyer_approved')`,[c.current_proposal_id]);
      const proposal=(await one<{id:string;version_no:number}>(db,`INSERT INTO proposals(commission_id,version_no,drafted_by,deliverable_text,
        references_used,materials_text,dimensions_text,choices,handmade_variation_text,artwork_price_paise,fee_lines,maker_payout_paise,
        buyer_total_paise,making_days,dispatch_days,advance_paise,balance_paise,revisions_included,cancellation_terms,language_buyer,language_maker)
        SELECT $1,coalesce(max(version_no),0)+1,'maker',$2,'[]',$3,$4,'{}',$5,$6,'[]',$7,$6,$8,$9,$10,$6::bigint-$10::bigint,$11,$12,$13,$14
        FROM proposals WHERE commission_id=$1 RETURNING id,version_no`,[id,data.deliverable_text,data.materials_text ?? null,data.dimensions_text ?? null,
        data.handmade_variation_text,data.artwork_price_paise,data.maker_payout_paise,data.making_days,data.dispatch_days,data.advance_paise,
        data.revisions_included,json(cfg['commission.cancellation_templates']),c.buyer_language,actor.primary_language]))!;
      await db.query(`UPDATE commissions SET current_proposal_id=$2,status='maker_interested' WHERE id=$1`,[id,proposal.id]);
      const hi=actor.primary_language==='hi';
      const details=[data.deliverable_text,data.materials_text,data.dimensions_text,data.handmade_variation_text,
        (hi?'बनाने के दिन ':'Making days ')+data.making_days,(hi?'भेजने के दिन ':'Dispatch days ')+data.dispatch_days,
        (hi?'संशोधन ':'Revisions ')+data.revisions_included,(hi?'अग्रिम राशि ₹':'Advance ₹')+data.advance_paise/100,
        (hi?'शेष राशि ₹':'Balance ₹')+(data.artwork_price_paise-data.advance_paise)/100].filter(Boolean).join('. ');
      await enqueueContact(db,{makerId:actor.id,subject:'proposal_readback',id:proposal.id,script:'proposal.readback.v1',details,
        total:data.artwork_price_paise,charges:data.artwork_price_paise-data.maker_payout_paise,payout:data.maker_payout_paise});
      await audit(db,{actor:'maker_token',actorId:actor.session_id,action:'proposal.draft',entity:'proposal',id:proposal.id,after:{version:proposal.version_no},req,simulated:true});
      return {proposal,is_simulated:true};
    }));
  }
  @Post('commissions/:id/proposals/:v/send') @HttpCode(200)
  async send(@Req() req:Request,@Param('id') raw:string,@Param('v') version:string) {
    const actor=await studioActor(req),id=parse(uuid,raw),v=parse(z.coerce.number().int().positive(),version);
    return transaction(db=>idempotent(db,req,'studio:'+actor.id,async()=>{
      const cfg=await requireConfig(db,['commission.quote_expiry_h'],req);
      const c=await one<{current_proposal_id:string;references_reviewed_at:Date|null}>(db,`SELECT current_proposal_id,references_reviewed_at FROM commissions
        WHERE id=$1 AND maker_id=$2 AND status='maker_interested' FOR UPDATE`,[id,actor.id]);
      if(!c)throw missing();
      const proposal=await one<{id:string;maker_readback_at:Date|null}>(db,`SELECT id,maker_readback_at FROM proposals
        WHERE id=$1 AND version_no=$2 AND status='draft' FOR UPDATE`,[c.current_proposal_id,v]);
      if(!proposal)throw new ApiError('APPROVAL_VERSION_MISMATCH',409,'The proposal has changed.');
      if(!proposal.maker_readback_at)throw new ApiError('READBACK_REQUIRED',409,'The maker needs to confirm the proposal readback before sending.');
      if(!c.references_reviewed_at&&await one(db,`SELECT i.id FROM brief_images i JOIN commission_briefs b ON b.id=i.brief_id WHERE b.commission_id=$1 AND i.visually_essential LIMIT 1`,[id])) {
        throw new ApiError('REFERENCES_NOT_REVIEWED',409,'The maker needs to review essential references first.');
      }
      await db.query(`UPDATE proposals SET status='sent',expires_at=now()+$2*interval '1 hour' WHERE id=$1`,[proposal.id,cfg['commission.quote_expiry_h']]);
      await db.query(`UPDATE commissions SET status='proposal_sent' WHERE id=$1`,[id]);
      await audit(db,{actor:'maker_token',actorId:actor.session_id,action:'proposal.send',entity:'proposal',id:proposal.id,req,simulated:true});
      return {sent:true,is_simulated:true};
    }));
  }
}
