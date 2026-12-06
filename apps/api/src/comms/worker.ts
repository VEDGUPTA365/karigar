import { PgBoss } from 'pg-boss';
import { type DB, databaseURL, one,pool,transaction } from '../common/db';
import { audit,emit,requireConfig } from '../common/policy';
import { parse } from '../common/http';
import { callbackTask,openCase } from '../cases/service';
import { expireOrder,makerResponse } from '../orders/service';
import { callPort,messagePort,paymentPort,translationPort } from './ports';
import { nextCallTime,quietHours,retryPolicy } from './timing';
import { applyCommissionCall } from '../commissions/call-results';

type Call = {
  id:string;subject_type:string;subject_id:string;maker_id:string;to_phone_e164:string;language:string;script_ref:string;
  attempt_no:number;status:string;result:string|null;scheduled_for:Date;result_payload:{text?:string;language?:'hi'|'en';confidence?:number;challenge_id?:string;confirmed_subject?:{type:string;id:string;version:number}}|null;
  opt_out_calls:boolean;call_window_start:string|null;call_window_end:string|null;timezone:string;
};
type Job = {eventId:string;id:string;payload:{rendered?:string}};
const queues=['comms.place_call','comms.send_message','payments.create_intent','call.result','orders.expire'] as const;

async function getCall(db:DB,id:string) {
  return one<Call>(db,`SELECT c.*,coalesce(p.opt_out_calls,false) AS opt_out_calls,p.call_window_start,p.call_window_end,
    coalesce(p.timezone,'Asia/Kolkata') AS timezone FROM call_attempts c LEFT JOIN maker_preferences p ON p.maker_id=c.maker_id WHERE c.id=$1`,[id]);
}
async function currentSubject(db:DB,call:Call) {
  if (['availability_request','order_mfy'].includes(call.subject_type)) {
    const row=await one<{current:boolean}>(db,`SELECT (o.response_due_at>clock_timestamp() AND
      o.status IN ('availability_pending','awaiting_maker_acceptance')) AS current FROM orders o
      WHERE o.id=CASE WHEN $1='order_mfy' THEN $2::uuid ELSE (SELECT order_id FROM availability_requests WHERE id=$2) END`,
      [call.subject_type,call.subject_id]);
    return !!row?.current;
  }
  if (call.subject_type==='proposal_approval') {
    const valid=await one(db,`SELECT t.id FROM maker_tokens t JOIN commissions c ON c.current_proposal_id=t.subject_id
      WHERE t.id=$1 AND t.maker_id=c.maker_id AND t.use_count=0 AND t.revoked_at IS NULL AND t.expires_at>now()
        AND c.status='proposal_sent'`,[call.subject_id]);
    return !!valid;
  }
  return true;
}
async function abandon(db:DB,call:Call,reason:string) {
  await db.query(`UPDATE call_attempts SET status='abandoned',ended_at=coalesce(ended_at,now()) WHERE id=$1`,[call.id]);
  await audit(db,{actor:'system',action:'call.abandon',entity:'call',id:call.id,reason,simulated:true});
  if (reason==='OPT_OUT' || reason==='NO_CALL_WINDOW') {
    await callbackTask(db,call.maker_id);
  } else if (reason==='RETRY_CAP' && call.subject_type==='availability_request' && await currentSubject(db,call)) {
    const request=await one<{order_id:string}>(db,'SELECT order_id FROM availability_requests WHERE id=$1',[call.subject_id]);
    await openCase(db,{kind:'availability_failure',origin:'call',id:call.id,orderId:request?.order_id,makerId:call.maker_id,
      reason:'Maker call retry cap reached without a response.',actorKind:'system',simulated:true});
  }
}

async function place(job:Job) {
  const client=await pool.connect();
  // Session lock covers the adapter call without keeping a transaction open.
  await client.query('SELECT pg_advisory_lock(hashtextextended($1,1))',[job.id]);
  try {
    const call=await getCall(client,job.id);
    if (!call || call.status!=='scheduled') return;
    if (!await currentSubject(client,call)) return transaction(db=>abandon(db,call,'SUBJECT_CLOSED'));
    const config=await requireConfig(client,['comms.quiet_hours','comms.retry_policy']);
    const now=new Date();
    const next=nextCallTime(now,call,parse(quietHours,config['comms.quiet_hours']));
    if (!next) return transaction(db=>abandon(db,call,call.opt_out_calls?'OPT_OUT':'NO_CALL_WINDOW'));
    if (next.getTime()>now.getTime()) {
      return transaction(async db=>{
        await db.query('UPDATE call_attempts SET scheduled_for=$2 WHERE id=$1',[call.id,next]);
        await emit(db,'comms.place_call','call',call.id,job.payload);
      });
    }
    const active=await one(client,`SELECT id FROM call_attempts WHERE subject_type=$1 AND subject_id=$2 AND status IN ('ringing','in_conversation') AND id<>$3`,
      [call.subject_type,call.subject_id,call.id]);
    if (active) return transaction(db=>abandon(db,call,'DUPLICATE'));
    const outcome=await callPort.placeCall({callRef:call.id,to:call.to_phone_e164,language:call.language,scriptRef:call.script_ref,scriptVars:job.payload});
    await transaction(async db=>{
      const updated=await db.query(`UPDATE call_attempts SET status='ringing',started_at=clock_timestamp(),provider_ref=$2 WHERE id=$1 AND status='scheduled'`,[call.id,outcome.providerRef]);
      if (updated.rowCount) await audit(db,{actor:'system',action:'call.dial',entity:'call',id:call.id,simulated:true,after:{status:'ringing'}});
    });
  } finally {
    try { await client.query('SELECT pg_advisory_unlock(hashtextextended($1,1))',[job.id]); }
    finally { client.release(); }
  }
}

async function callResult(job:Job) {
  const hint=await getCall(pool,job.id);
  if (!hint?.result) return;
  const source=hint.result_payload;
  const translated=hint.result==='proposal_spoken' && source?.text
    ? await translationPort.translate({text:source.text,from:source.language ?? hint.language,to:hint.language==='hi'?'en':'hi',
      domainHints:{confidence:source.confidence}}) : undefined;
  await transaction(async db=>{
    const dedup=await db.query('INSERT INTO processed_domain_events(event_id) VALUES ($1) ON CONFLICT DO NOTHING',[job.eventId]);
    if (!dedup.rowCount) return;
    const call=await getCall(db,job.id);
    if (!call?.result) return;
    if (call.status==='failed') {
      const config=await requireConfig(db,['comms.retry_policy','comms.quiet_hours']);
      const policy=parse(retryPolicy,config['comms.retry_policy']);
      const quiet=parse(quietHours,config['comms.quiet_hours']);
      if (!await currentSubject(db,call)) return abandon(db,call,'SUBJECT_CLOSED');
      if (call.attempt_no>=policy.max_attempts) return abandon(db,call,'RETRY_CAP');
      const delay=policy.backoff_minutes[Math.min(call.attempt_no-1,policy.backoff_minutes.length-1)];
      const next=nextCallTime(new Date(Date.now()+delay*60000),call,quiet);
      if (!next) return abandon(db,call,call.opt_out_calls?'OPT_OUT':'NO_CALL_WINDOW');
      const attempt=await one<{id:string}>(db,`INSERT INTO call_attempts(subject_type,subject_id,maker_id,to_phone_e164,language,script_ref,attempt_no,scheduled_for,provider,is_simulated)
        SELECT subject_type,subject_id,maker_id,to_phone_e164,language,script_ref,attempt_no+1,$2,provider,is_simulated FROM call_attempts WHERE id=$1
        ON CONFLICT(subject_type,subject_id,attempt_no) DO NOTHING RETURNING id`,[call.id,next]);
      const original=await one<{payload:Job['payload']}>(db,`SELECT payload FROM domain_event_outbox WHERE aggregate_id=$1 AND event_type='comms.place_call' ORDER BY id LIMIT 1`,[call.id]);
      if (attempt) await emit(db,'comms.place_call','call',attempt.id,original?.payload ?? {});
    } else if (['callback_requested','question'].includes(call.result)) {
      await callbackTask(db,call.maker_id);
    } else if ((call.subject_type==='availability_request' || call.subject_type==='order_mfy') && (call.result==='accepted' || call.result==='declined')) {
      await makerResponse(db,{subject:call.subject_type,id:call.subject_id,source:'call',sourceId:call.id,makerId:call.maker_id,result:call.result});
    } else {
      await applyCommissionCall(db,call,translated);
    }
  });
}

async function message(job:Job) {
  const msg=await one<{id:string;channel:string;to_address:string;template_ref:string;body_rendered:string;language:string}>(pool,`
    SELECT id,channel,to_address,template_ref,body_rendered,language FROM messages WHERE id=$1 AND status='queued'`,[job.id]);
  if (!msg) return;
  const {providerRef}=await messagePort.send({messageRef:msg.id,channel:msg.channel,to:msg.to_address,templateRef:msg.template_ref,language:msg.language,vars:{body:msg.body_rendered}});
  await transaction(async db=>{
    const updated=await db.query(`UPDATE messages SET status='sent',sent_at=clock_timestamp(),provider_ref=$2 WHERE id=$1 AND status='queued'`,[msg.id,providerRef]);
    if (updated.rowCount) await audit(db,{actor:'system',action:'message.sent',entity:'message',id:msg.id,simulated:true});
  });
}
async function intent(job:Job) {
  const p=await one<{id:string;amount_paise:string}>(pool,`SELECT id,amount_paise FROM payments WHERE id=$1 AND status='created'`,[job.id]);
  if (!p) return;
  const {providerRef}=await paymentPort.createIntent({paymentId:p.id,amountPaise:Number(p.amount_paise)});
  await transaction(async db=>{
    const updated=await db.query(`UPDATE payments SET status='pending',provider_ref=$2 WHERE id=$1 AND status='created'`,[p.id,providerRef]);
    if (!updated.rowCount) return;
    await db.query(`UPDATE payment_attempts SET status='pending',provider_ref=$2 WHERE payment_id=$1`,[p.id,providerRef]);
    await audit(db,{actor:'system',action:'payment.intent_ready',entity:'payment',id:p.id,simulated:true});
  });
}

export async function startWorkers() {
  const boss=new PgBoss(databaseURL());
  boss.on('error',error=>console.error('Background queue error:',error.name));
  await boss.start();
  for (const queue of queues) await boss.createQueue(queue);
  await boss.work<Job>('comms.place_call',{pollingIntervalSeconds:1},async jobs=>{for(const job of jobs) await place(job.data);});
  await boss.work<Job>('comms.send_message',{pollingIntervalSeconds:1},async jobs=>{for(const job of jobs) await message(job.data);});
  await boss.work<Job>('payments.create_intent',{pollingIntervalSeconds:1},async jobs=>{for(const job of jobs) await intent(job.data);});
  await boss.work<Job>('call.result',{pollingIntervalSeconds:1},async jobs=>{for(const job of jobs) await callResult(job.data);});
  await boss.work('orders.expire',async()=>{
    const {rows}=await pool.query<{id:string}>(`SELECT id FROM orders WHERE (response_due_at<=clock_timestamp() AND status IN ('availability_pending','awaiting_maker_acceptance'))
      OR (payment_due_at<=clock_timestamp() AND status IN ('reserved','awaiting_payment','accepted_payment_due')) LIMIT 100`);
    for(const row of rows) await transaction(db=>expireOrder(db,row.id));
    await pool.query('DELETE FROM rate_limits WHERE expires_at<now()');
    await pool.query('DELETE FROM idempotency_keys WHERE expires_at<now()');
  });
  await boss.schedule('orders.expire','* * * * *');

  let busy=false;
  let running=Promise.resolve();
  async function flush() {
    await transaction(async db=>{
      const {rows}=await db.query<{id:string;event_type:string;aggregate_id:string;payload:Job['payload']}>(`
        SELECT id,event_type,aggregate_id,payload FROM domain_event_outbox WHERE dispatched_at IS NULL ORDER BY id
        LIMIT 40 FOR UPDATE SKIP LOCKED`);
      for (const row of rows) {
        const startAfter=row.event_type==='comms.place_call'
          ? (await one<{scheduled_for:Date}>(db,'SELECT scheduled_for FROM call_attempts WHERE id=$1',[row.aggregate_id]))?.scheduled_for
          : undefined;
        await boss.send(row.event_type,{eventId:row.id,id:row.aggregate_id,payload:row.payload},{
          startAfter,retryLimit:8,retryDelay:2,retryBackoff:true,
          db:{executeSql:async (sql,values)=>db.query(sql,values)},
        });
        await db.query('UPDATE domain_event_outbox SET dispatched_at=now(),attempts=attempts+1 WHERE id=$1',[row.id]);
      }
    });
  }
  const timer=setInterval(()=>{
    if (busy) return;
    busy=true;
    running=flush().catch((error:Error)=>console.error('Outbox dispatch error:',error.message)).finally(()=>{busy=false;});
  },500);
  return async()=>{clearInterval(timer);await running;await boss.stop({graceful:true});};
}
