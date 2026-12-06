import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { password, registration } from '@karigar/shared';
import { type DB, one, pool, transaction } from '../common/db';
import { ApiError, denied, missing, parse } from '../common/http';
import { audit, emit, rateLimit } from '../common/policy';
import { equal, hashPassword, isProduction, randomToken, sha256, verifyPassword } from '../common/security';

const email = z.email().max(254);
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const authRequired = () => new ApiError('AUTH_REQUIRED', 401, 'Sign in to continue.');
export type Actor = {
  id: string; email: string; display_name: string; session_id: string;
  role: 'admin' | 'coordinator' | 'buyer'; preferred_language: string; csrf_secret_hash: Buffer; permissions: string[];
};
export function cookie(req: Request, name: string) {
  return req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(name + '='))?.slice(name.length + 1);
}
export function profile(actor: Actor) {
  return { id: actor.id, email: actor.email, display_name: actor.display_name, preferred_language: actor.preferred_language };
}
export async function session(req: Request, db: DB = pool, optional = false) {
  const raw = cookie(req, 'karigar_session');
  const actor = raw && token.safeParse(raw).success ? await one<Actor>(db, `
    SELECT u.id,u.email,u.display_name,u.preferred_language,
      s.id AS session_id,s.csrf_secret_hash,coalesce(p.staff_role,'buyer') AS role,
      ARRAY(SELECT permission_code FROM user_permissions WHERE user_id=u.id) AS permissions
    FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN staff_profiles p ON p.user_id=u.id
    WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.idle_expires_at>now() AND s.absolute_expires_at>now()
      AND u.status='active' AND p.deactivated_at IS NULL`, [sha256(raw)]) : undefined;
  if (!actor && !optional) throw authRequired();
  if (!actor) return null;
  if (!['GET','HEAD','OPTIONS'].includes(req.method)) {
    const csrf = cookie(req, 'karigar_csrf');
    const header = req.get('X-CSRF-Token');
    if (!csrf || !header || !equal(csrf,header) || !equal(sha256(header),actor.csrf_secret_hash)) throw denied();
  }
  await db.query(`UPDATE sessions SET last_seen_at=now(),idle_expires_at=least(absolute_expires_at,now()+interval '30 minutes')
    WHERE id=$1 AND last_seen_at<now()-interval '1 minute' AND revoked_at IS NULL`, [actor.session_id]);
  return actor;
}
export async function buyer(req: Request) {
  const actor = (await session(req))!;
  if (actor.role !== 'buyer') throw denied();
  return actor;
}
export async function staff(req: Request, permission: string) {
  const actor = (await session(req))!;
  if (actor.role === 'buyer' || !actor.permissions.includes(permission)) throw denied();
  return actor;
}
async function sendPasswordResetMail(db: DB, user: { id: string; email: string; preferred_language: string }) {
  const raw = randomToken();
  const digest = sha256(raw);
  await db.query(`INSERT INTO password_resets(user_id,token_hash,expires_at) VALUES ($1,$2,now()+interval '1 hour')`, [user.id,digest]);
  const url = (process.env.PUBLIC_WEB_ORIGIN ?? 'http://localhost:3000') + '/account/reset?token=' + raw;
  const message = (await one<{ id: string }>(db, `INSERT INTO messages(channel,recipient_type,recipient_id,to_address,template_ref,language,body_rendered,provider,is_simulated)
    VALUES ('email','user',$1,$2,'reset',$3,$4,'simulated',true) RETURNING id`, [user.id,user.email,user.preferred_language,url]))!;
  await emit(db,'comms.send_message','message',message.id);
}

@Controller('auth')
export class AuthController {
  @Get('demo-accounts')
  async demoAccounts() {
    if(process.env.APP_ENV!=='local'||process.env.ENABLE_DEMO_ACCOUNTS!=='true')throw missing();
    const accounts=await pool.query<{role:'buyer'|'coordinator'|'admin';identifier:string;name:string}>(`
      SELECT 'buyer' AS role,u.email::text AS identifier,u.display_name AS name FROM users u
        WHERE u.email='buyer@karigar.local' AND u.user_kind='buyer' AND u.status='active'
      UNION ALL
      SELECT p.staff_role AS role,u.email::text AS identifier,u.display_name AS name FROM users u
        JOIN staff_profiles p ON p.user_id=u.id WHERE p.is_seed AND p.deactivated_at IS NULL AND u.status='active'
        AND ((p.staff_role='coordinator' AND u.email='coordinator@karigar.local') OR (p.staff_role='admin' AND u.email='admin@karigar.local'))`);
    const makers=await pool.query<{role:'maker';identifier:string;name:string}>(`SELECT 'maker' AS role,c.login_identifier::text AS identifier,m.display_name AS name
      FROM maker_credentials c JOIN makers m ON m.id=c.maker_id WHERE c.enabled AND c.login_identifier IN ('demo-meera','demo-lakshmi')
      AND m.created_by=(SELECT id FROM users WHERE email='admin@karigar.local') ORDER BY m.display_name`);
    return {items:[...accounts.rows.filter(a=>a.role==='buyer'),...makers.rows,...accounts.rows.filter(a=>a.role!=='buyer')]};
  }
  @Post('register')
  async register(@Req() req: Request, @Body() input: unknown) {
    const data = parse(registration,input);
    await rateLimit(req,'register',req.ip ?? '',10,600);
    const hash = await hashPassword(data.password);
    await transaction(async db => {
      const row = await one<{ id: string; email: string; preferred_language: string }>(db, `INSERT INTO users(email,password_hash,display_name,phone_e164,preferred_language,email_verified_at)
        VALUES ($1,$2,$3,$4,$5,now()) ON CONFLICT (email) DO NOTHING RETURNING id,email,preferred_language`,
        [data.email,hash,data.display_name,data.phone_e164,data.preferred_language]);
      if (!row) return;
      await audit(db,{ actor:'user',actorId:row.id,action:'auth.register',entity:'user',id:row.id,req });
    });
    return { email_verification_required: false };
  }
  @Post('login')
  @HttpCode(200)
  async login(@Req() req: Request, @Res({ passthrough:true }) res: Response, @Body() input: unknown) {
    const data = parse(z.object({ email,password:z.string().min(1).max(128) }),input);
    await rateLimit(req,'login-ip',req.ip ?? '',40,300);
    await rateLimit(req,'login-account',data.email.toLowerCase(),12,300);
    const account = await one<Actor & { password_hash: string; locked_until: Date | null }>(pool, `
      SELECT u.id,u.email,u.display_name,u.preferred_language,u.password_hash,u.locked_until,
        coalesce(p.staff_role,'buyer') AS role
      FROM users u LEFT JOIN staff_profiles p ON p.user_id=u.id
      WHERE u.email=$1 AND u.status='active' AND p.deactivated_at IS NULL`, [data.email]);
    const match = await verifyPassword(data.password,account?.password_hash);
    if (!account || !match || (account.locked_until && account.locked_until.getTime() > Date.now())) {
      if (account && !match) await pool.query(`UPDATE users SET failed_login_count=failed_login_count+1, locked_until=
        CASE WHEN failed_login_count>=4 THEN greatest(locked_until,now()+least(900,power(2,least(failed_login_count,10)))*interval '1 second')
        ELSE locked_until END WHERE id=$1`, [account.id]);
      throw new ApiError('AUTH_REQUIRED',401,'The email or password could not be verified.');
    }
    const raw = randomToken();
    const csrf = randomToken();
    await transaction(async db => {
      const updated = await db.query(`UPDATE users SET last_login_at=now(),failed_login_count=0,locked_until=NULL
        WHERE id=$1 AND password_hash=$2 AND status='active'`, [account.id,account.password_hash]);
      if (!updated.rowCount) throw authRequired();
      await db.query(`INSERT INTO sessions(user_id,token_hash,csrf_secret_hash,idle_expires_at,absolute_expires_at)
        VALUES ($1,$2,$3,now()+interval '30 minutes',now()+interval '7 days')`, [account.id,sha256(raw),sha256(csrf)]);
      await audit(db,{ actor:account.role==='buyer' ? 'user':'staff',actorId:account.id,action:'auth.login',entity:'user',id:account.id,req });
    });
    const options = { sameSite:'lax' as const, secure:isProduction(), path:'/', maxAge:7*24*60*60*1000 };
    res.cookie('karigar_session',raw,{ ...options,httpOnly:true });
    res.cookie('karigar_csrf',csrf,{ ...options,httpOnly:false });
    return { user:profile(account),roles:[account.role],csrfToken:csrf };
  }
  @Get('me')
  async me(@Req() req: Request) {
    const actor = (await session(req))!;
    return { user:profile(actor),roles:[actor.role],permissions:actor.permissions,csrfToken:cookie(req,'karigar_csrf') };
  }
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough:true }) res: Response) {
    const actor = (await session(req))!;
    await transaction(async db => {
      await db.query(`UPDATE sessions SET revoked_at=now(),revoked_reason='logout' WHERE id=$1`, [actor.session_id]);
      await audit(db,{ actor:actor.role==='buyer' ? 'user':'staff',actorId:actor.id,action:'auth.logout',entity:'user',id:actor.id,req });
    });
    for (const name of ['karigar_session','karigar_csrf']) res.clearCookie(name,{ path:'/',secure:isProduction(),sameSite:'lax' });
  }
  @Post('password-reset/request')
  @HttpCode(202)
  async resetRequest(@Req() req: Request, @Body() input: unknown) {
    const { email: address } = parse(z.object({ email }),input);
    await rateLimit(req,'reset-ip',req.ip ?? '',10,600);
    await rateLimit(req,'reset-address',address.toLowerCase(),3,3600);
    await transaction(async db => {
      const user = await one<Actor>(db,`SELECT id,email,preferred_language FROM users WHERE email=$1 AND status='active'`,[address]);
      if (user) await sendPasswordResetMail(db,user);
    });
    return { accepted:true };
  }
  @Post('password-reset/confirm')
  @HttpCode(200)
  async resetConfirm(@Req() req: Request, @Body() input: unknown) {
    const data = parse(z.object({ token,new_password:password }),input);
    await rateLimit(req,'reset-confirm',req.ip ?? '',20,600);
    const hash = await hashPassword(data.new_password);
    return transaction(async db => {
      const row = await one<{ id:string; user_id:string }>(db,`SELECT id,user_id FROM password_resets WHERE token_hash=$1 AND used_at IS NULL AND expires_at>now() FOR UPDATE`,[sha256(data.token)]);
      if (!row) throw new ApiError('TOKEN_INVALID',401,'This password reset link is invalid or expired.');
      await db.query('UPDATE users SET password_hash=$2,failed_login_count=0,locked_until=NULL WHERE id=$1',[row.user_id,hash]);
      await db.query('UPDATE password_resets SET used_at=now() WHERE user_id=$1 AND used_at IS NULL',[row.user_id]);
      await db.query(`UPDATE sessions SET revoked_at=now(),revoked_reason='password_reset' WHERE user_id=$1 AND revoked_at IS NULL`,[row.user_id]);
      await audit(db,{ actor:'user',actorId:row.user_id,action:'auth.reset',entity:'user',id:row.user_id,req });
      return { changed:true };
    });
  }
}
