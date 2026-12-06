import { type DB, one } from '../common/db';
import { ApiError } from '../common/http';
import { emit, requireConfig } from '../common/policy';
import { randomToken, sha256 } from '../common/security';

type Subject = 'availability_request'|'order_mfy'|'commission_turn'|'proposal_readback'|'proposal_approval'|'visual_brief'|'general';

interface CallInput {
  makerId: string; subject: Subject; id: string; script: string;
  details?: string; title?: string; city?: string;
  total?: number; charges?: number; payout?: number;
  purpose?: 'availability_response'|'mfy_response'|'commission_turn';
}

export async function enqueueContact(db: DB, input: CallInput) {
  const keys = ['comms.provider','comms.retry_policy','comms.quiet_hours','comms.language_quality_signoff'];
  if (input.purpose) keys.push('tokens.request_ttl_h');
  const config = await requireConfig(db,keys);
  const maker = await one<{ display_name:string; primary_language:string; phone_e164:string; channel_pref:string }>(db,`
    SELECT m.display_name,m.primary_language,p.phone_e164,coalesce(mp.channel_pref,'mixed') AS channel_pref
    FROM makers m JOIN maker_private p ON p.maker_id=m.id LEFT JOIN maker_preferences mp ON mp.maker_id=m.id
    WHERE m.id=$1 AND p.phone_e164 IS NOT NULL`,[input.makerId]);
  if (!maker) throw new ApiError('CONFLICT_STATE',409,'A coordinator must add a maker contact before sending this request.');
  if (config['comms.provider']!=='simulated') throw new ApiError('CONFLICT_STATE',409,'The configured prototype call adapter is unavailable.');
  const template = await one<{body:string}>(db,`SELECT body FROM message_templates WHERE ref=$1 AND language=$2 AND status='active'`,[input.script,maker.primary_language]);
  if (!template) throw new ApiError('CONFLICT_STATE',409,'The maker language does not have a call script.');
  const hi = maker.primary_language==='hi';
  const amount = (paise: number | undefined) => new Intl.NumberFormat(hi?'hi-IN':'en-IN',{ style:'currency',currency:'INR' }).format((paise ?? 0)/100);
  const money = input.total === undefined ? '' : hi
    ? `खरीदार का कुल भुगतान ${amount(input.total)}। शुल्क ${amount(input.charges)}। आपको ${amount(input.payout)} मिलेंगे।`
    : `The buyer total is ${amount(input.total)}. The charges are ${amount(input.charges)}. Your payout is ${amount(input.payout)}.`;
  const variables: Record<string,string> = {
    maker_name:maker.display_name, buyer_city:input.city ?? (hi?'स्थानीय क्षेत्र':'the local area'), piece_title:input.title ?? '',
    details:input.details ?? '', money,
  };
  const rendered = template.body.replace(/\{(\w+)\}/g,(_,key:string)=>variables[key] ?? '');
  const keypad = hi ? 'हाँ के लिए 1, नहीं के लिए 2, वापस फ़ोन के लिए 3 और दोहराने के लिए 9 दबाएँ।'
    : 'Press 1 for yes, 2 for no, 3 for a callback, or 9 to repeat.';
  const call = (await one<{id:string}>(db,`INSERT INTO call_attempts(subject_type,subject_id,maker_id,to_phone_e164,language,
    script_ref,attempt_no,scheduled_for,provider,is_simulated) VALUES ($1,$2,$3,$4,$5,$6,1,now(),'simulated',true) RETURNING id`,
    [input.subject,input.id,input.makerId,maker.phone_e164,maker.primary_language,input.script]))!;
  let link = '';
  let tokenId: string | null = null;
  if (input.purpose) {
    const raw = randomToken();
    const ttl = Number(config['tokens.request_ttl_h']);
    if (!Number.isSafeInteger(ttl) || ttl < 1) throw new ApiError('CONFLICT_STATE',409,'The token lifetime configuration is invalid.');
    const token = (await one<{id:string}>(db,`INSERT INTO maker_tokens(tier,token_hash,maker_id,purpose,subject_type,subject_id,issued_by_type,expires_at)
      VALUES (1,$1,$2,$3,$4,$5,'system',now()+$6*interval '1 hour') RETURNING id`, [sha256(raw),input.makerId,input.purpose,input.subject,input.id,ttl]))!;
    tokenId = token.id;
    link = '\n' + (process.env.PUBLIC_WEB_ORIGIN ?? 'http://localhost:3000') + '/m/requests/' + raw;
  }
  const msg = (await one<{id:string}>(db,`INSERT INTO messages(channel,recipient_type,recipient_id,to_address,template_ref,language,body_rendered,subject_type,subject_id,provider,is_simulated)
    VALUES ($1,'maker',$2,$3,$4,$5,$6,$7,$8,'simulated',true) RETURNING id`,
    [maker.channel_pref==='studio'?'in_app':'sms',input.makerId,maker.phone_e164,input.script,maker.primary_language,rendered+link,input.subject,input.id]))!;
  if (tokenId) await db.query('UPDATE maker_tokens SET delivery_message_id=$2 WHERE id=$1',[tokenId,msg.id]);
  await emit(db,'comms.place_call','call',call.id,{ rendered:rendered+' '+keypad });
  await emit(db,'comms.send_message','message',msg.id);
  return call.id;
}
