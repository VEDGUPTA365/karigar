import { type DB,one,json } from '../common/db';
import { audit,requireConfig } from '../common/policy';
import { openCase } from '../cases/service';
import { conflict } from '../common/http';

interface CallResult {
  id:string; subject_type:string;subject_id:string;maker_id:string;language:string;result:string|null;
  result_payload:{text?:string;language?:'hi'|'en';confidence?:number;challenge_id?:string;
    confirmed_subject?:{type:string;id:string;version:number}}|null;
}
export interface Translation {text:string;confidence:number;isSimulated:boolean}

export async function addTurn(db:DB,input:{
  commissionId:string;makerId:string;speaker:'buyer'|'maker';text:string;language:string;target:string;
  translated:Translation;sourceCall?:string; highImpact?:boolean;
}) {
  await db.query('SELECT id FROM commissions WHERE id=$1 FOR UPDATE',[input.commissionId]);
  const translation=(await one<{id:string}>(db,`INSERT INTO translations(source_language,target_language,source_text,translated_text,confidence,provider,is_simulated)
    VALUES ($1,$2,$3,$4,$5,'simulated',true) RETURNING id`,[input.language,input.target,input.text,input.translated.text,input.translated.confidence]))!;
  const threshold=await one<{value:number}>(db,`SELECT value FROM config_parameters WHERE key='comms.high_impact_min_confidence' AND status<>'UNSET'`);
  const highImpact=input.highImpact || /[\p{N}₹]|\b(price|date|cotton|silk|wood|width|height|length|material|rupees|centimetre)\b|कीमत|रुपये|सूती|रेशम|लकड़ी|तारीख/iu.test(input.text);
  const quarantine=highImpact && (!threshold || input.translated.confidence<threshold.value);
  const turn=(await one<{id:string}>(db,`INSERT INTO thread_turns(commission_id,seq,speaker,original_language,original_text,translated_language,
    translated_text,translation_id,translation_confidence,contains_high_impact,review_status,source_call_id)
    SELECT $1,coalesce(max(seq),0)+1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11 FROM thread_turns WHERE commission_id=$1 RETURNING id`,
    [input.commissionId,input.speaker,input.language,input.text,input.target,input.translated.text,translation.id,
      input.translated.confidence,highImpact,quarantine?'pending_human_review':'not_required',input.sourceCall ?? null]))!;
  if (quarantine) {
    await openCase(db,{kind:'translation_commission',origin:'thread_turn',id:turn.id,
      reason:'A high-impact translation requires human review.',makerId:input.makerId,commissionId:input.commissionId,
      actorKind:'system',simulated:true});
  }
  return {id:turn.id,quarantine};
}

export async function applyCommissionCall(db:DB,call:CallResult,translation?:Translation) {
  if (call.subject_type==='proposal_approval' && ['keypad_approval','voice_approval'].includes(call.result ?? '')) {
    const method=call.result==='keypad_approval'?'call_keypad':'call_voice';
    const given=call.result_payload?.confirmed_subject;
    if (!given || call.result_payload?.challenge_id!==call.subject_id || given.type!=='commission_proposal') return;
    const config=await requireConfig(db,['approvals.enabled_methods']);
    if (!(config['approvals.enabled_methods'] as string[]).includes(method)) return;
    const challenge=await one<{id:string;subject_id:string;subject_version:number}>(db,`
      SELECT id,subject_id,subject_version FROM maker_tokens WHERE id=$1 AND maker_id=$2 AND tier=3 AND purpose='binding_approval'
        AND subject_type='commission_proposal' AND second_step_method=$3 AND use_count=0 AND expires_at>now() AND revoked_at IS NULL
        AND delegation_id IS NULL FOR UPDATE`,[call.subject_id,call.maker_id,method]);
    if (!challenge || given.id!==challenge.subject_id || given.version!==challenge.subject_version) return;
    const c=await one<{id:string}>(db,`SELECT id FROM commissions WHERE current_proposal_id=$1 AND maker_id=$2 AND status='proposal_sent' FOR UPDATE`,
      [given.id,call.maker_id]);
    if(!c)return;
    const proposal=await one<Parameters<typeof recordProposalApproval>[1]['proposal']>(db,`
      SELECT id,version_no,deliverable_text,artwork_price_paise,advance_paise,balance_paise,buyer_total_paise,making_days,
        language_buyer,language_maker,cancellation_terms FROM proposals WHERE id=$1 AND version_no=$2
        AND status IN ('sent','buyer_approved') AND expires_at>now() FOR UPDATE`,[given.id,given.version]);
    if(!proposal)return;
    await recordProposalApproval(db,{proposal,commissionId:c.id,makerId:call.maker_id,tokenId:challenge.id,method});
    const consumed=await db.query('UPDATE maker_tokens SET use_count=1,first_used_at=now() WHERE id=$1 AND use_count=0',[challenge.id]);
    if(!consumed.rowCount)throw conflict('The binding challenge was already used.');
    await db.query(`INSERT INTO token_uses(token_id,action,result) VALUES ($1,'proposal.approve','ok')`,[challenge.id]);
    return;
  }
  if (call.subject_type==='proposal_readback'  && call.result==='accepted') {
    const updated=await db.query(`UPDATE proposals p SET maker_readback_at=now() FROM commissions c
      WHERE p.id=$1 AND c.current_proposal_id=p.id AND c.maker_id=$2 AND p.status='draft' AND p.maker_readback_at IS NULL`,[call.subject_id,call.maker_id]);
    if (updated.rowCount) await audit(db,{actor:'simulator',action:'proposal.readback',entity:'proposal',id:call.subject_id,simulated:true});
    return;
  }
  if (call.subject_type!=='commission_turn') return;
  const commission=await one<{id:string;buyer_language:string;status:string}>(db,`
    SELECT c.id,c.status,u.preferred_language AS buyer_language FROM commissions c JOIN users u ON u.id=c.buyer_id
    WHERE c.maker_id=$2 AND (c.id=$1 OR c.id=(SELECT commission_id FROM thread_turns WHERE id=$1)) FOR UPDATE OF c`,[call.subject_id,call.maker_id]);
  if (!commission) return;
  if (commission.id===call.subject_id && commission.status==='request_sent' && (call.result==='accepted'||call.result==='declined')) {
    const status=call.result==='accepted'?'maker_interested':'declined';
    await db.query('UPDATE commissions SET status=$2 WHERE id=$1',[commission.id,status]);
    await audit(db,{actor:'simulator',action:'commission.maker_interest',entity:'commission',id:commission.id,after:{status},simulated:true});
  }
  if (translation && call.result_payload?.text) {
    const turn=await addTurn(db,{commissionId:commission.id,makerId:call.maker_id,speaker:'maker',text:call.result_payload.text,
      language:call.result_payload.language ?? call.language,target:commission.buyer_language,translated:translation,sourceCall:call.id,
      highImpact:translation.confidence<0.7});
    await audit(db,{actor:'simulator',action:'commission.maker_turn',entity:'thread_turn',id:turn.id,after:{quarantine:turn.quarantine},simulated:true});
  }
}

export async function reconcileProposal(db:DB,commissionId:string,proposalId:string) {
  const locks=await one<{count:number}>(db,'SELECT count(*)::int AS count FROM proposal_approvals WHERE proposal_id=$1',[proposalId]);
  if (locks?.count!==2) return false;
  await db.query(`UPDATE proposals SET status='both_approved' WHERE id=$1`,[proposalId]);
  await db.query(`UPDATE commissions SET status='both_approved_advance_due',agreed_proposal_id=$2 WHERE id=$1 AND current_proposal_id=$2`,[commissionId,proposalId]);
  return true;
}

export async function recordProposalApproval(db:DB,input:{
  proposal:{id:string;version_no:number;deliverable_text:string;artwork_price_paise:string;advance_paise:string;balance_paise:string;
    buyer_total_paise:string;making_days:number;language_buyer:string;language_maker:string;cancellation_terms:unknown};
  commissionId:string;makerId:string;buyerId?:string;tokenId?:string;method?:'call_keypad'|'call_voice'|'studio_login';
}) {
  const p=input.proposal;
  const party=input.buyerId?'buyer':'maker';
  const evidence={deliverable:p.deliverable_text,artwork_price_paise:p.artwork_price_paise,buyer_total_paise:p.buyer_total_paise,
    advance_paise:p.advance_paise,balance_paise:p.balance_paise,making_days:p.making_days,cancellation_terms:p.cancellation_terms};
  const lock=await one<{id:string}>(db,`INSERT INTO approvals(subject_type,subject_id,subject_version,party,actor_type,actor_user_id,maker_id,
    token_id,method,language,statement_text,is_simulated) VALUES ('commission_proposal',$1,$2,$3,$3,$4,$5,$6,$7,$8,$9,true)
    ON CONFLICT(subject_type,subject_id,subject_version,party) DO NOTHING RETURNING id`,[p.id,p.version_no,party,input.buyerId ?? null,
    party==='maker'?input.makerId:null,input.tokenId ?? null,input.buyerId?'buyer_web_session':input.method ?? 'otp_simulated',
    input.buyerId?p.language_buyer:p.language_maker,json(evidence)]);
  if (lock) {
    await db.query('INSERT INTO proposal_approvals(proposal_id,party,approval_id) VALUES ($1,$2,$3)',[p.id,party,lock.id]);
    await audit(db,{actor:input.buyerId?'user':'maker_token',actorId:input.buyerId ?? input.tokenId,action:'proposal.lock',entity:'proposal',id:p.id,after:{version:p.version_no,party},simulated:true});
  }
  const agreed=await reconcileProposal(db,input.commissionId,p.id);
  if (!agreed && party==='buyer') await db.query(`UPDATE proposals SET status='buyer_approved' WHERE id=$1 AND status='sent'`,[p.id]);
  return agreed;
}
