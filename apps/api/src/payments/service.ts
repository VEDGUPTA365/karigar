import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { type DB, one } from '../common/db';
import { audit, emit } from '../common/policy';
import { conflict } from '../common/http';
import { openCase } from '../cases/service';
import { expireOrder } from '../orders/service';

export const paymentEvent = z.object({
  event_id:z.string().min(1).max(150),provider:z.literal('simulated'), type:z.enum(['payment.succeeded','payment.failed','payment.expired']),
  payment_ref:z.string().min(1).max(150),amount_paise:z.number().int().positive(),occurred_at:z.iso.datetime(),
}).strict();
interface Payment {
  id:string;status:string;subject_type:string;order_id:string|null;commission_id:string|null;visual_brief_id:string|null;
  expires_at:Date|null;amount_paise:string;provider_ref:string|null;
}

export async function createPayment(db: DB, input: {
  subject: 'order'|'commission_advance'|'commission_balance'|'visual_brief'; id:string; payer:string; total:number;
  expiresAt:Date|null; idempotencyKey:string;
}) {
  const columns={order:'order_id',commission_advance:'commission_id',commission_balance:'commission_id',visual_brief:'visual_brief_id'} as const;
  const column=columns[input.subject];
  const open=await one<Payment>(db,`SELECT id,status FROM payments WHERE ${column}=$1 AND subject_type=$2
    AND status IN ('created','pending','succeeded') LIMIT 1`,[input.id,input.subject]);
  if (open) return {id:open.id,status:open.status,is_simulated:true};
  const payment=(await one<{id:string;status:string;is_simulated:boolean}>(db,`INSERT INTO payments(subject_type,${column},payer_id,amount_paise,
    snapshot_total_paise,expires_at,provider,is_simulated) VALUES($1,$2,$3,$4,$4,$5,'simulated',true)
    RETURNING id,status,is_simulated`,[input.subject,input.id,input.payer,input.total,input.expiresAt]))!;
  await db.query(`INSERT INTO payment_attempts(payment_id,idempotency_key,status,is_simulated) VALUES ($1,$2,'initiated',true)`,
    [payment.id,input.payer+':'+input.subject+':'+input.idempotencyKey]);
  await emit(db,'payments.create_intent','payment',payment.id);
  return payment;
}

async function postLedger(db: DB,payment: Payment,maker: number,delivery: number,revenueAccount: string) {
  const amount=Number(payment.amount_paise);
  if (maker<0 || delivery<0 || maker+delivery>amount) throw conflict('The payment allocation is invalid.');
  const group=randomUUID();
  const entries=[
    ['karigar_clearing','debit',amount],['maker_payable','credit',maker],
    ['delivery_payable','credit',delivery],[revenueAccount,'credit',amount-maker-delivery],
  ] as const;
  for (const [account,direction,paise] of entries) {
    if (paise===0) continue;
    await db.query(`INSERT INTO ledger_entries(entry_group_id,account,direction,amount_paise,payment_id,order_id,commission_id,is_simulated)
      VALUES ($1,$2,$3,$4,$5,$6,$7,true)`,[group,account,direction,paise,payment.id,payment.order_id,payment.commission_id]);
  }
}

export async function applyPaymentEvent(db: DB,event:z.infer<typeof paymentEvent>) {
  const hint=await one<Payment>(db,`SELECT id,order_id,commission_id,visual_brief_id FROM payments WHERE provider=$1 AND provider_ref=$2`,[event.provider,event.payment_ref]);
  if (!hint) return 'rejected';
  // Domain writers take the order or commission lock before touching payment rows.
  if (hint.order_id) {
    await db.query('SELECT p.id FROM pieces p JOIN orders o ON o.piece_id=p.id WHERE o.id=$1 FOR UPDATE OF p',[hint.order_id]);
    await expireOrder(db,hint.order_id);
  }
  if (hint.commission_id) await db.query('SELECT id FROM commissions WHERE id=$1 FOR UPDATE',[hint.commission_id]);
  if (hint.visual_brief_id) await db.query('SELECT id FROM visual_brief_deliveries WHERE id=$1 FOR UPDATE',[hint.visual_brief_id]);
  const p=(await one<Payment>(db,'SELECT * FROM payments WHERE id=$1 FOR UPDATE',[hint.id]))!;
  if (Number(p.amount_paise)!==event.amount_paise) return 'rejected';
  const success=event.type==='payment.succeeded';
  const order=p.order_id ? await one<{id:string;status:string;maker_id:string;piece_id:string;listing_id:string;order_type:string;maker:number;shipping:number}>(db,`
    SELECT o.id,o.status,o.maker_id,o.piece_id,o.listing_id,o.order_type,s.maker_payout_paise::float8 AS maker,s.shipping_paise::float8 AS shipping
    FROM orders o JOIN order_terms_snapshots s ON s.id=o.terms_snapshot_id WHERE o.id=$1`,[p.order_id]) : undefined;
  const commission=p.commission_id ? await one<{id:string;status:string;maker_id:string;advance_paise:number;maker_payout_paise:number;buyer_total_paise:number}>(db,`
    SELECT c.id,c.status,c.maker_id,pr.advance_paise::float8,pr.maker_payout_paise::float8,pr.buyer_total_paise::float8
    FROM commissions c JOIN proposals pr ON pr.id=c.agreed_proposal_id WHERE c.id=$1`,[p.commission_id]) : undefined;
  if (success && (p.status==='expired' || (p.status==='pending' && p.expires_at && p.expires_at.getTime()<=Date.now()) || order?.status==='cancelled')) {
    const existing=await one(db,`SELECT id FROM cases WHERE origin_type='payment' AND origin_id=$1 AND class='payment_payout'`,[p.id]);
    if (!existing) await openCase(db,{kind:'payment_payout',origin:'payment',id:p.id,actorKind:'simulator',
      reason:'Payment success arrived after the payment window closed.',orderId:order?.id,makerId:order?.maker_id ?? commission?.maker_id,commissionId:commission?.id,simulated:true});
    return 'late_to_case';
  }
  if (p.status!=='pending') return 'ignored_illegal_transition';
  if (success) {
    if (order) {
      const next={reserved:'paid',awaiting_payment:'paid',accepted_payment_due:'in_production'}[order.status];
      if (!next) return 'ignored_illegal_transition';
      await db.query('UPDATE orders SET status=$2,paid_at=now() WHERE id=$1',[order.id,next]);
      if (order.order_type!=='made_for_you') {
        await db.query(`UPDATE listings SET status='sold' WHERE id=$1`,[order.listing_id]);
        await db.query(`UPDATE pieces SET inventory_state='sold' WHERE id=$1`,[order.piece_id]);
      }
      await db.query(`UPDATE reservations SET status='converted' WHERE order_id=$1 AND status='active'`,[order.id]);
      await db.query(`UPDATE availability_requests SET status='paid' WHERE order_id=$1 AND status='available_awaiting_payment'`,[order.id]);
      await postLedger(db,p,order.maker,order.shipping,'karigar_fee_revenue');
    } else if (commission && p.subject_type==='commission_advance' && commission.status==='both_approved_advance_due') {
      await db.query(`UPDATE commissions SET status='in_progress' WHERE id=$1`,[commission.id]);
      await db.query(`INSERT INTO milestones(commission_id,kind,shown_to_buyer,recorded_by_type)
        VALUES ($1,'advance_paid',true,'simulator')`,[commission.id]);
      const makerPortion=Math.min(commission.maker_payout_paise,Number(p.amount_paise));
      await postLedger(db,p,makerPortion,0,'karigar_fee_revenue');
    } else if(commission && p.subject_type==='commission_balance' && commission.status==='ready') {
      const advance=await one<{amount:number}>(db,`SELECT coalesce(sum(e.amount_paise),0)::float8 AS amount FROM ledger_entries e
        JOIN payments pay ON pay.id=e.payment_id WHERE pay.commission_id=$1 AND e.account='maker_payable' AND e.direction='credit'`,[commission.id]);
      await postLedger(db,p,Math.max(0,commission.maker_payout_paise-(advance?.amount??0)),0,'karigar_fee_revenue');
    } else if (p.visual_brief_id) {
      const change=await one<{commission_id:string}>(db,`UPDATE visual_brief_deliveries SET status='fee_paid'
        WHERE id=$1 AND status='awaiting_fee' RETURNING commission_id`,[p.visual_brief_id]);
      if (!change) return 'ignored_illegal_transition';
      const task=await one<{id:string}>(db,`INSERT INTO tasks(kind,maker_id,area_id,assignee_id)
        SELECT 'brief_delivery',m.id,m.area_id,m.assigned_coordinator_id FROM commissions c JOIN makers m ON m.id=c.maker_id
        WHERE c.id=$1 RETURNING id`,[change.commission_id]);
      await db.query('UPDATE visual_brief_deliveries SET task_id=$2 WHERE id=$1',[p.visual_brief_id,task?.id ?? null]);
      await postLedger(db,p,0,0,'visual_brief_revenue');
    } else return 'ignored_illegal_transition';
  }
  const status=success?'succeeded':event.type==='payment.expired'?'expired':'failed';
  await db.query(`UPDATE payments SET status=$2,succeeded_at=CASE WHEN $2='succeeded' THEN now() END WHERE id=$1`,[p.id,status]);
  await db.query(`UPDATE payment_attempts SET status=$2 WHERE payment_id=$1 AND status='pending'`,[p.id,success?'succeeded':'failed']);
  await audit(db,{ actor:'simulator',action:event.type,entity:'payment',id:p.id,simulated:true,after:{status} });
  return 'applied';
}
