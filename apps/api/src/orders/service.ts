import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { placeOrder } from '@karigar/shared';
import type { z } from 'zod';
import { type DB, one, json, transaction } from '../common/db';
import { ApiError, conflict, invalid, missing } from '../common/http';
import { audit, idempotent, requireConfig } from '../common/policy';
import type { Actor } from '../iam/auth';
import { enqueueContact } from '../comms/enqueue';

export type OrderType = 'store_held'|'maker_held'|'made_for_you';
type OrderInput = z.infer<typeof placeOrder>;
type Listing = {
  id:string; maker_id:string; piece_id:string; terms_id:string; option_set_id:string|null; title:string;
  price_paise:string; maker_payout_paise:string; fee_lines:FeeLine[]; making_estimate_days_min:number|null;
  policy_text_version:string; custody_statement:string; availability_model:string;
};
interface FeeLine { code:string; label?:string; amount_paise:number; paid_by:'buyer'|'maker'|'karigar' }
interface Choice { id:string; group:string; code:string; label:string; price:string; payout:string; days:number }
const gate: Record<OrderType,string[]> = {
  store_held:['stores.points','inventory.acceptance_rules','reservation.checkout_expiry_min'],
  maker_held:['avail.response_window_min','avail.payment_window_min','holds.max_active_per_buyer'],
  made_for_you:['avail.response_window_min','avail.payment_window_min','orders.max_quantity'],
};

export async function expireOrder(db: DB, id: string) {
  const row = await one<{status:string; motion_expired:boolean; pay_expired:boolean}>(db,`SELECT status,
    coalesce(response_due_at<=clock_timestamp(),false) AS motion_expired,
    coalesce(payment_due_at<=clock_timestamp(),false) AS pay_expired FROM orders WHERE id=$1 FOR UPDATE`,[id]);
  if (!row) return;
  const {status,motion_expired,pay_expired} = row;
  let next: string | null = null;
  if (status==='reserved' && pay_expired) {
    next='cancelled';
    await db.query(`UPDATE reservations SET status='expired',released_reason='reservation_expiry' WHERE order_id=$1 AND status='active'`,[id]);
  } else if ((status==='availability_pending' && motion_expired) || (status==='awaiting_payment' && pay_expired)) {
    next='cancelled';
    await db.query('UPDATE availability_requests SET status=$2 WHERE order_id=$1',[id,status==='availability_pending'?'timed_out':'expired']);
  } else if (status==='awaiting_maker_acceptance' && motion_expired) next='timed_out';
  else if (status==='accepted_payment_due' && pay_expired) next='expired';
  if (!next) return;
  await db.query(`UPDATE orders SET status=$2,cancel_reason='window_expired' WHERE id=$1`,[id,next]);
  await db.query(`UPDATE payments SET status='expired' WHERE order_id=$1 AND status IN ('created','pending')`,[id]);
  await audit(db,{ actor:'system',action:'order.expire',entity:'order',id,after:{status:next} });
}

async function calculateChoices(db: DB, listing: Listing, choices: Record<string,string>, qty: number) {
  const {rows:groups} = await db.query<{id:string;code:string;required:boolean}>(`
    SELECT id,code,required FROM option_groups WHERE listing_terms_version_id=$1 ORDER BY position`,[listing.terms_id]);
  if (Object.keys(choices).some(code=>!groups.some(group=>group.code===code))) throw invalid('The specification includes an unknown option group.');
  const selected: Choice[] = [];
  for (const group of groups) {
    const code=choices[group.code];
    if (!code && !group.required) continue;
    const choice = await one<Choice>(db,`SELECT id,$3::text AS "group",code,label_en AS label,price_delta_paise AS price,
      maker_payout_delta_paise AS payout,making_days_delta AS days FROM option_values WHERE group_id=$1 AND code=$2 AND active`,[group.id,code,group.code]);
    if (!choice) throw invalid('Choose an available option in every required group.');
    selected.push(choice);
  }
  const selectedIds=selected.map(choice=>choice.id);
  const invalidRule=await one<{message_en:string|null}>(db,`SELECT message_en FROM option_rules WHERE set_id=$1 AND value_a_id=ANY($2::uuid[]) AND
    ((rule_type='incompatible' AND value_b_id=ANY($2::uuid[])) OR (rule_type='requires' AND NOT(value_b_id=ANY($2::uuid[])))) LIMIT 1`,[listing.option_set_id,selectedIds]);
  if (invalidRule) throw invalid(invalidRule.message_en ?? 'These options cannot be combined.');
  const price=(Number(listing.price_paise)+selected.reduce((sum,item)=>sum+Number(item.price),0))*qty;
  const payout=(Number(listing.maker_payout_paise)+selected.reduce((sum,item)=>sum+Number(item.payout),0))*qty;
  const days=(listing.making_estimate_days_min ?? 0)+selected.reduce((sum,item)=>sum+item.days,0);
  return {price,payout,days,labels:selected.map(item=>({ group:item.group,label:item.label }))};
}

export async function getOrder(db: DB, buyer: string, id: string) {
  const order = await one<{
    id:string; order_no:string; order_type:OrderType;status:string; version:number;is_simulated:boolean;buyer_total_paise:number;
    title:string; description:string;custody_statement:string;spec_card:unknown;fee_lines:FeeLine[];ship_to:unknown;
    payment_due_at:Date|null;response_due_at:Date|null;shipping_paise:number;price_paise:number;placed_at:Date;
    payment:{status:string;is_simulated:boolean}|null; maker_name:string;
  }>(db,`SELECT o.id,o.order_no,o.order_type,o.status,o.version,o.is_simulated,o.ship_to,o.payment_due_at,o.response_due_at,o.placed_at,
    s.buyer_total_paise::float8,s.shipping_paise::float8,s.price_paise::float8,s.custody_statement,s.spec_card,s.fee_lines,
    t.title,t.description,m.display_name AS maker_name,
    (SELECT jsonb_build_object('status',p.status,'is_simulated',p.is_simulated) FROM payments p WHERE p.order_id=o.id ORDER BY p.created_at DESC LIMIT 1) AS payment
    FROM orders o JOIN order_terms_snapshots s ON s.id=o.terms_snapshot_id JOIN listing_terms_versions t ON t.id=s.listing_terms_version_id
    JOIN makers m ON m.id=o.maker_id WHERE o.buyer_id=$1 AND o.id=$2`,[buyer,id]);
  if (!order) throw missing();
  const {rows:timeline}=await db.query(`SELECT occurred_at AS at,kind,is_simulated FROM custody_events WHERE order_id=$1 ORDER BY occurred_at,id`,[id]);
  const cancel=await one<{enabled:boolean}>(db,`SELECT value='true'::jsonb AS enabled FROM config_parameters WHERE key='orders.buyer_can_cancel_before_response' AND status<>'UNSET'`);
  const allowedActions=['help'];
  const payable=['reserved','awaiting_payment','accepted_payment_due'].includes(order.status);
  if (payable && !['created','pending','succeeded'].includes(order.payment?.status ?? '')) allowedActions.push('pay');
  if (['reserved','awaiting_payment','accepted_payment_due'].includes(order.status) ||
      (cancel?.enabled && ['availability_pending','awaiting_maker_acceptance'].includes(order.status))) allowedActions.push('cancel');
  return { ...order,timeline,allowedActions };
}

export async function createOrder(req: Request, actor: Actor, kind: OrderType, input: OrderInput) {
  return transaction(db=>idempotent(db,req,'user:'+actor.id,async key=>{
    const cfg=await requireConfig(db,[...gate[kind],'shipping.serviceable_pincodes','shipping.price_rules'],req);
    const pin=await one(db,'SELECT pincode FROM serviceable_pincodes WHERE pincode=$1 AND delivery_supported',[input.ship_to.pincode]);
    if (!pin) throw new ApiError('PIN_NOT_SERVICEABLE',422,'Karigar does not deliver to this pincode.');
    // Lock buyer before checking the buyer-wide hold cap, then lock the physical piece.
    if (kind==='maker_held') await db.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[actor.id]);
    const lock=await one<{id:string}>(db,`SELECT p.id FROM pieces p JOIN listings l ON l.piece_id=p.id WHERE l.id=$1 FOR UPDATE OF p,l`,[input.listing_id]);
    if (!lock) throw missing();
    const listing=await one<Listing>(db,`SELECT v.id,v.maker_id,l.piece_id,v.terms_id,v.title,v.price_paise,t.maker_payout_paise,
      t.option_set_id,t.fee_lines,t.making_estimate_days_min,t.policy_text_version,t.custody_statement,t.availability_model
      FROM listing_public v JOIN listings l ON l.id=v.id JOIN listing_terms_versions t ON t.id=v.terms_id
      WHERE l.id=$1 AND l.listing_type=$2 AND l.status='published'`,[input.listing_id,kind]);
    if (!listing) throw missing();
    if (kind!=='made_for_you') {
      const current=await one<{id:string}>(db,`SELECT id FROM orders WHERE piece_id=$1 AND order_type IN ('store_held','maker_held') AND status<>'cancelled'`,[listing.piece_id]);
      if (current) {
        await expireOrder(db,current.id);
        const stillActive=await one(db,`SELECT id FROM orders WHERE id=$1 AND status<>'cancelled'`,[current.id]);
        if (stillActive) throw new ApiError('LISTING_PENDING',409,'This piece is temporarily pending or has already been sold.');
      }
    }
    if (kind==='maker_held') {
      const active=await one<{count:number}>(db,`SELECT count(*)::int AS count FROM availability_requests WHERE buyer_id=$1 AND
        ((status='awaiting_response' AND response_due_at>clock_timestamp()) OR (status='available_awaiting_payment' AND payment_due_at>clock_timestamp()))`,[actor.id]);
      if ((active?.count ?? 0)>=Number(cfg['holds.max_active_per_buyer'])) throw new ApiError('HOLD_CAP_REACHED',409,'You have reached the active request limit.');
    }
    const qty=input.quantity ?? 1;
    if (kind!=='made_for_you' && (qty!==1 || Object.keys(input.choices ?? {}).length)) throw invalid('An exact piece has quantity one and no custom options.');
    if (kind==='made_for_you' && (qty>Number(cfg['orders.max_quantity']) || (qty>1 && listing.availability_model!=='made_to_order'))) throw invalid('This design does not support the requested quantity.');
    if (listing.availability_model==='slots') throw new ApiError('FEATURE_DISABLED_UNSET_CONFIG',503,'This design needs a configured and committed capacity slot.',{missingKeys:['madeforyou.slot_rules']});
    const computed=await calculateChoices(db,listing,input.choices ?? {},qty);
    const shipping=(cfg['shipping.price_rules'] as {flat_paise?:number})?.flat_paise;
    if (shipping===undefined || !Number.isSafeInteger(shipping) || shipping<0) throw conflict('The delivery quote is unavailable.');
    const buyerFees=listing.fee_lines.filter(line=>line.paid_by==='buyer').reduce((sum,line)=>sum+line.amount_paise,0);
    const total=computed.price+buyerFees+shipping;
    if (!Number.isSafeInteger(total) || total<=0 || computed.payout<0 || computed.payout>computed.price) throw conflict('This offer has invalid pricing.');
    const id=randomUUID();
    const snapshot=randomUUID();
    const initial=kind==='store_held'?'reserved':kind==='maker_held'?'availability_pending':'spec_submitted';
    const spec={ quantity:qty, choices:computed.labels, making_days:computed.days, requested_date:input.requested_date ?? null,note:input.note ?? null };
    await db.query(`INSERT INTO order_terms_snapshots(id,order_id,listing_terms_version_id,price_paise,fee_lines,buyer_total_paise,
      maker_payout_paise,shipping_paise,option_selection,spec_card,acceptance_rule,payment_rule,windows,policy_text_version,custody_statement,language)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,[snapshot,id,listing.terms_id,computed.price,json(listing.fee_lines),
      total,computed.payout,shipping,json(input.choices ?? {}),json(spec),kind==='made_for_you'?'maker_acceptance':'exact_piece_confirm',
      kind==='store_held'?'reservation':'after_maker_response',json(cfg),listing.policy_text_version,listing.custody_statement,actor.preferred_language]);
    await db.query(`INSERT INTO orders(id,order_no,order_type,buyer_id,maker_id,listing_id,piece_id,terms_snapshot_id,quantity,status,ship_to,ship_pincode,
      idempotency_key,is_simulated,response_due_at,payment_due_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,true,clock_timestamp()+$14::int*interval '1 minute',clock_timestamp()+$15::int*interval '1 minute')`,
      [id,'K-'+id.slice(0,8).toUpperCase(),kind,actor.id,listing.maker_id,listing.id,listing.piece_id,snapshot,qty,initial,json(input.ship_to),
        input.ship_to.pincode,key,kind==='store_held'?null:cfg['avail.response_window_min'],kind==='store_held'?cfg['reservation.checkout_expiry_min']:null]);
    await db.query(`INSERT INTO fee_disclosures(subject_type,subject_id,lines,total_paise,maker_payout_paise,language)
      VALUES ('order',$1,$2,$3,$4,$5)`,[id,json(listing.fee_lines),total,computed.payout,actor.preferred_language]);
    if (kind==='store_held') {
      await db.query(`INSERT INTO reservations(order_id,piece_id,expires_at) SELECT id,piece_id,payment_due_at FROM orders WHERE id=$1`,[id]);
    } else {
      const request = kind==='maker_held' ? await one<{id:string}>(db,`INSERT INTO availability_requests(order_id,listing_id,piece_id,buyer_id,maker_id,response_due_at)
        SELECT id,listing_id,piece_id,buyer_id,maker_id,response_due_at FROM orders WHERE id=$1 RETURNING id`,[id]) : undefined;
      await enqueueContact(db,{ makerId:listing.maker_id,subject:request?'availability_request':'order_mfy',id:request?.id ?? id,
        script:request?'availability.ask.v1':'mfy.ask.v1',purpose:request?'availability_response':'mfy_response',
        title:listing.title,city:input.ship_to.city,details:[...computed.labels.map(choice=>choice.label),input.requested_date,input.note].filter(Boolean).join(', '),
        total,charges:total-computed.payout,payout:computed.payout });
      if (!request) await db.query(`UPDATE orders SET status='awaiting_maker_acceptance' WHERE id=$1`,[id]);
    }
    await audit(db,{ actor:'user',actorId:actor.id,action:'order.create',entity:'order',id,req,simulated:true,after:{type:kind} });
    const order=await getOrder(db,actor.id,id);
    return {order,...(kind==='store_held'?{reservation:{expires_at:order.payment_due_at}}:{}),
      ...(kind==='maker_held'?{availability:{status:'awaiting_response',response_due_at:order.response_due_at}}:{})};
  }));
}

export async function makerResponse(db: DB, data: {
  subject:'availability_request'|'order_mfy';id:string;result:'accepted'|'declined';source:'call'|'token'|'studio';
  sourceId:string;makerId:string;
}) {
  const ref=data.subject==='availability_request'
    ? await one<{order_id:string}>(db,'SELECT order_id FROM availability_requests WHERE id=$1 AND maker_id=$2',[data.id,data.makerId])
    : {order_id:data.id};
  if (!ref) return false;
  const order=await one<{id:string;status:string;buyer_id:string;current:boolean;minutes:number}>(db,`
    SELECT o.id,o.status,o.buyer_id,o.response_due_at>clock_timestamp() AS current,
      (s.windows->>'avail.payment_window_min')::int AS minutes FROM orders o
    JOIN order_terms_snapshots s ON s.id=o.terms_snapshot_id WHERE o.id=$1 AND o.maker_id=$2 FOR UPDATE OF o`,[ref.order_id,data.makerId]);
  if (!order?.current) return false;
  const yes=data.result==='accepted';
  if (data.subject==='availability_request' && order.status==='availability_pending') {
    const result=await db.query(`UPDATE availability_requests SET status=$2,responded_at=clock_timestamp(),response_source=$3,
      response_token_id=CASE WHEN $3='token' THEN $4::uuid END,response_call_id=CASE WHEN $3='call' THEN $4::uuid END,
      payment_due_at=CASE WHEN $2='available_awaiting_payment' THEN clock_timestamp()+$5*interval '1 minute' END
      WHERE id=$1 AND status='awaiting_response'`,[data.id,yes?'available_awaiting_payment':'unavailable',data.source,data.sourceId,order.minutes]);
    if (!result.rowCount) return false;
    await db.query(`UPDATE orders SET status=$2,payment_due_at=(SELECT payment_due_at FROM availability_requests WHERE id=$3) WHERE id=$1`,
      [order.id,yes?'awaiting_payment':'cancelled',data.id]);
  } else if (data.subject==='order_mfy' && order.status==='awaiting_maker_acceptance') {
    await db.query(`UPDATE orders SET status=$2,payment_due_at=CASE WHEN $2='accepted_payment_due' THEN clock_timestamp()+$3*interval '1 minute' END
      WHERE id=$1`,[order.id,yes?'accepted_payment_due':'declined',order.minutes]);
  } else return false;
  await db.query(`INSERT INTO notifications(user_id,kind,title,body,link,subject_type,subject_id)
    VALUES ($1,'availability_confirmation',$2,$3,$4,'order',$5)`,[order.buyer_id,yes?'Maker confirmed':'Maker declined',
    yes?'You can now review payment for this order.':'No payment was taken.','/orders/'+order.id,order.id]);
  await audit(db,{actor:data.source==='call'?'simulator':'maker_token',actorId:data.sourceId,action:'order.maker_response',entity:'order',id:order.id,simulated:true,after:{result:data.result,source:data.source}});
  return true;
}
