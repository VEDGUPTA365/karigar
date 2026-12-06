import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { INestApplication } from '@nestjs/common';
import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import supertest from 'supertest';
import { migrate,one,pool,json } from '../src/common/db';
import { seedDemo } from '../src/common/seed';
import { startWorkers } from '../src/comms/worker';
import { createApp } from '../src/main';
import { signWebhook } from '../src/common/security';

const withDB=process.env.KARIGAR_TEST_DATABASE_URL ? describe : describe.skip;
const prefix='/api/v1';
const shipTo={
  name:'Test Buyer',phone_e164:'+919123456789',line1:'Demo Street 12',city:'Bhuj',state:'Gujarat',pincode:'370001',
};
const pass='Karigar-demo-2026';
const until=async<T>(get:()=>Promise<T|undefined>,timeout=15000)=>{
  const start=Date.now();
  while(Date.now()-start<timeout) {
    const result=await get();
    if(result!==undefined)return result;
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  throw new Error('Timed out awaiting the background operation.');
};

withDB('Karigar PostgreSQL and Nest API',()=>{
  let app:INestApplication;
  let stop:()=>Promise<void>;
  let client:ReturnType<typeof supertest>;
  let buyer:ReturnType<typeof supertest.agent>;
  let admin:ReturnType<typeof supertest.agent>;
  let buyerCsrf:string;
  let adminCsrf:string;
  const listings:Record<string,string>={};

  beforeAll(async()=>{
    await migrate();await seedDemo();
    await pool.query(`UPDATE config_parameters SET value=$1 WHERE key='comms.quiet_hours' AND status='TEST_VALUE'`,
      [json({start:'00:00',end:'00:00',tz:'Asia/Kolkata'})]);
    app=await createApp();await app.init();
    stop=await startWorkers();
    client=supertest(app.getHttpServer());
    buyer=supertest.agent(app.getHttpServer());admin=supertest.agent(app.getHttpServer());
    const [b,a,list]=await Promise.all([
      buyer.post(prefix+'/auth/login').send({email:'buyer@karigar.local',password:pass}).expect(200),
      admin.post(prefix+'/auth/login').send({email:'admin@karigar.local',password:pass}).expect(200),
      client.get(prefix+'/public/listings').expect(200),
    ]);
    buyerCsrf=b.body.data.csrfToken;adminCsrf=a.body.data.csrfToken;
    for(const item of list.body.data.items)listings[item.listing_type]=item.id;
  },30000);
  afterAll(async()=>{
    if(stop)await stop();
    if(app)await app.close();
    await pool.end();
  },20000);

  function buyerPost(path:string,body:object,key=randomUUID()) {
    return buyer.post(prefix+path).set('X-CSRF-Token',buyerCsrf).set('Idempotency-Key',key).send(body);
  }
  async function queuedCall(orderId:string,subject:string) {
    return until(async()=>one<{id:string;provider_ref:string}>(pool,`SELECT c.id,c.provider_ref FROM call_attempts c
      WHERE c.subject_type=$1 AND c.subject_id=CASE WHEN $1='availability_request' THEN (SELECT id FROM availability_requests WHERE order_id=$2) ELSE $2::uuid END
        AND c.status='ringing'`,[subject,orderId]));
  }
  async function waitStatus(orderId:string,status:string) {
    return until(async()=>one<{id:string}>(pool,'SELECT id FROM orders WHERE id=$1 AND status=$2',[orderId,status]));
  }

  it('U1 U2 C-04 INV-12 keeps community content, public makers and the shop separated',async()=>{
    const result=await client.get(prefix+'/public/search').expect(200);
    const {stories,listings,makers}=result.body.data;
    expect(stories.length).toBeGreaterThan(0);expect(listings.length).toBe(3);expect(makers.length).toBeGreaterThan(0);
    expect(stories.some((item:{price_paise?:number})=>Object.hasOwn(item,'price_paise'))).toBe(false);
    expect(makers.some((item:object)=>Object.hasOwn(item,'phone_e164'))).toBe(false);
    const columns=await one<{n:number}>(pool,`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema='public' AND table_name='posts'
      AND column_name~'price|stock|buy|sku|partner'`);
    expect(columns?.n).toBe(0);
  });

  it('C1 opens an anonymous voice callback for a community claim',async()=>{
    const {body}=await client.get(prefix+'/posts').expect(200);
    const post=body.data.items.find((item:{trust_label:string})=>item.trust_label==='community_story');
    const claim=await client.post(prefix+'/posts/'+post.id+'/claim').set('Idempotency-Key',randomUUID())
      .send({claimant_name:'Demo claimant',phone_e164:'+919123456780',preferred_language:'hi',wants_voice_callback:true}).expect(201);
    const task=await one(pool,`SELECT t.id FROM tasks t JOIN cases c ON c.id=t.case_id WHERE c.origin_id=$1 AND t.kind='callback'`,[claim.body.data.claim_id]);
    expect(task).toBeDefined();
  });

  it('U3 C-01 C-02 reserves an exact piece once across ten parallel requests and replays idempotently',async()=>{
    const body={listing_id:listings.store_held,ship_to:shipTo};
    const keys=Array.from({length:10},()=>randomUUID());
    const results=await Promise.all(keys.map(key=>buyerPost('/orders/store-held/reserve',body,key)));
    expect(results.filter(response=>response.status===201)).toHaveLength(1);
    expect(results.filter(response=>response.status===409)).toHaveLength(9);
    const index=results.findIndex(response=>response.status===201);
    const order=results[index].body.data.order;
    expect((await buyerPost('/orders/store-held/reserve',body,keys[index]).expect(201)).body.data.order.id).toBe(order.id);
    await buyerPost('/orders/store-held/reserve',{...body,ship_to:{...shipTo,city:'Different'}},keys[index]).expect(409);
    await buyerPost('/orders/'+order.id+'/cancel',{}).expect(200);
  },20000);

  it('U4 M4 C-03 C-11 gates maker-held checkout and routes a call acceptance through deduplicated webhooks',async()=>{
    const payload={listing_id:listings.maker_held,ship_to:shipTo};
    const results=await Promise.all(Array.from({length:10},()=>buyerPost('/orders/maker-held/request',payload)));
    expect(results.filter(response=>response.status===201)).toHaveLength(1);
    expect(results.filter(response=>response.status===409)).toHaveLength(9);
    const orderId=results.find(response=>response.status===201)!.body.data.order.id;
    await buyerPost('/orders/'+orderId+'/pay',{method:'simulated_upi'}).expect(409);
    const call=await queuedCall(orderId,'availability_request');
    const event={
      event_id:randomUUID(),provider:'simulated',type:'call.completed',call_ref:call.id,provider_ref:call.provider_ref,
      occurred_at:new Date().toISOString(),result:'callback_requested',
    };
    const first=JSON.stringify(event);
    const webhook=(body:string,valid=true)=>client.post(prefix+'/webhooks/calls').set('Content-Type','application/json')
      .set('X-Karigar-Signature',valid?signWebhook(Buffer.from(body)):'invalid').send(body);
    await webhook(first,false).expect(401);
    expect((await webhook(first).expect(200)).body.data.outcome).toBe('ignored_illegal_transition');
    expect((await webhook(first).expect(200)).body.data.duplicate).toBe(true);
    const target=prefix+'/admin/simulation/calls/'+call.id;
    await buyer.post(target).set('X-CSRF-Token',buyerCsrf).send({outcome:'accepted'}).expect(403);
    await admin.post(target).set('X-CSRF-Token',adminCsrf).send({outcome:'callback_requested'}).expect(200);
    await until(()=>one(pool,`SELECT t.id FROM tasks t JOIN availability_requests a ON a.maker_id=t.maker_id WHERE a.order_id=$1
      AND t.kind='callback' AND t.case_id IS NULL AND t.created_at>a.created_at`,[orderId]));
    await waitStatus(orderId,'availability_pending');
    await buyerPost('/orders/'+orderId+'/cancel',{}).expect(200);
    const fresh=await buyerPost('/orders/maker-held/request',payload).expect(201);
    const freshId=fresh.body.data.order.id;
    const next=await queuedCall(freshId,'availability_request');
    await admin.post(prefix+'/admin/simulation/calls/'+next.id).set('X-CSRF-Token',adminCsrf).send({outcome:'accepted'}).expect(200);
    await waitStatus(freshId,'awaiting_payment');
    await buyerPost('/orders/'+freshId+'/cancel',{}).expect(200);
  },30000);

  it('U5 M5 recalculates a made-for-you spec and posts simulated money once',async()=>{
    const result=await buyerPost('/orders/made-for-you',{listing_id:listings.made_for_you,ship_to:shipTo,choices:{palette:'madder'}}).expect(201);
    const order=result.body.data.order;
    expect(order.status).toBe('awaiting_maker_acceptance');expect(order.buyer_total_paise).toBe(415000);
    const related=await one<{calls:number;messages:number}>(pool,`SELECT
      (SELECT count(*)::int FROM call_attempts WHERE subject_type='order_mfy' AND subject_id=$1) AS calls,
      (SELECT count(*)::int FROM messages WHERE subject_type='order_mfy' AND subject_id=$1) AS messages`,[order.id]);
    expect(related).toEqual({calls:1,messages:1});
    const call=await queuedCall(order.id,'order_mfy');
    await admin.post(prefix+'/admin/simulation/calls/'+call.id).set('X-CSRF-Token',adminCsrf).send({outcome:'accepted'}).expect(200);
    await waitStatus(order.id,'accepted_payment_due');
    const intent=await buyerPost('/orders/'+order.id+'/pay',{method:'simulated_upi'}).expect(202);
    const paymentId=intent.body.data.payment.id;
    await until(()=>one(pool,`SELECT id FROM payments WHERE id=$1 AND status='pending'`,[paymentId]));
    const simulated=await admin.post(prefix+'/admin/simulation/payments/'+paymentId).set('X-CSRF-Token',adminCsrf).send({outcome:'duplicate'}).expect(200);
    expect(simulated.body.data.first.outcome).toBe('applied');expect(simulated.body.data.replayed.duplicate).toBe(true);
    await waitStatus(order.id,'in_production');
    const ledger=await one<{difference:number;groups:number;real:number}>(pool,`SELECT
      (SELECT coalesce(sum(CASE WHEN direction='debit' THEN amount_paise ELSE -amount_paise END),0)::int FROM ledger_entries WHERE payment_id=$1) AS difference,
      (SELECT count(DISTINCT entry_group_id)::int FROM ledger_entries WHERE payment_id=$1) AS groups,
      (SELECT count(*)::int FROM real_ledger_entries WHERE payment_id=$1) AS real`,[paymentId]);
    expect(ledger).toEqual({difference:0,groups:1,real:0});
  },30000);

  it('U6 M6 quarantines a low-confidence high-impact spoken response',async()=>{
    const result=await client.get(prefix+'/public/makers').expect(200);
    const maker=result.body.data.items.find((item:{accepts_commissions:boolean})=>item.accepts_commissions);
    const draft=await buyerPost('/commissions',{maker_slug:maker.id,brief:{text:'I would like a woven cotton wall hanging.',language:'en'}}).expect(201);
    const id=draft.body.data.commission.id;
    await buyerPost('/commissions/'+id+'/confirm-brief',{}).expect(200);
    const call=await queuedCall(id,'commission_turn');
    await admin.post(prefix+'/admin/simulation/calls/'+call.id).set('X-CSRF-Token',adminCsrf).send({outcome:'low_confidence'}).expect(200);
    await until(()=>one(pool,`SELECT id FROM thread_turns WHERE commission_id=$1 AND review_status='pending_human_review'`,[id]));
    const turns=(await buyer.get(prefix+'/commissions/'+id+'/turns').expect(200)).body.data.items;
    expect(turns[0].original_text).toBeNull();expect(turns[0].translated_text).toBeNull();
  },30000);

  it('UF-05 sends a versioned proposal only after readback and requires both locks before an advance',async()=>{
    const maker=(await client.get(prefix+'/public/makers').expect(200)).body.data.items[0];
    const start=await buyerPost('/commissions',{maker_slug:maker.id,brief:{text:'Please weave a cotton hanging for my family room.',language:'en'}}).expect(201);
    const id=start.body.data.commission.id;
    await buyerPost('/commissions/'+id+'/confirm-brief',{}).expect(200);
    const call=await queuedCall(id,'commission_turn');
    await admin.post(prefix+'/admin/simulation/calls/'+call.id).set('X-CSRF-Token',adminCsrf).send({outcome:'accepted'}).expect(200);
    await until(()=>one(pool,"SELECT id FROM commissions WHERE id=$1 AND status='maker_interested'",[id]));

    const invite=await admin.post(prefix+'/staff/makers/'+maker.id+'/studio-invite').set('X-CSRF-Token',adminCsrf)
      .set('Idempotency-Key',randomUUID()).send({}).expect(201);
    const message=await until(()=>one<{body_rendered:string}>(pool,"SELECT body_rendered FROM messages WHERE subject_id=$1 AND template_ref='studio.invite.v1'",[invite.body.data.invite_id]));
    const studio=supertest.agent(app.getHttpServer());
    const name='studio-'+randomUUID();
    await studio.post(prefix+'/studio/accept-invite').send({token:message.body_rendered.split('#')[1],login_identifier:name,password:pass}).expect(201);
    const login=await studio.post(prefix+'/studio/login').send({login_identifier:name,password:pass}).expect(200);
    const studioCsrf=login.body.data.csrfToken;
    const draft=await studio.post(prefix+'/studio/commissions/'+id+'/proposals').set('Idempotency-Key',randomUUID()).set('X-CSRF-Token',studioCsrf)
      .send({deliverable_text:'Handwoven cotton wall hanging, 40 cm wide',handmade_variation_text:'Slight differences in colour and weave',
        artwork_price_paise:150000,maker_payout_paise:140000,making_days:14,dispatch_days:2,advance_paise:60000,revisions_included:1}).expect(201);
    const proposed=draft.body.data.proposal;
    const studioSend=()=>studio.post(prefix+'/studio/commissions/'+id+'/proposals/'+proposed.version_no+'/send')
      .set('Idempotency-Key',randomUUID()).set('X-CSRF-Token',studioCsrf).send({});
    const blocked=await studioSend().expect(409);
    expect(blocked.body.error.code).toBe('READBACK_REQUIRED');
    const readback=await queuedCall(proposed.id,'proposal_readback');
    await admin.post(prefix+'/admin/simulation/calls/'+readback.id).set('X-CSRF-Token',adminCsrf).send({outcome:'accepted'}).expect(200);
    await until(()=>one(pool,'SELECT id FROM proposals WHERE id=$1 AND maker_readback_at IS NOT NULL',[proposed.id]));
    await studioSend().expect(200);

    const base='/commissions/'+id;
    await buyerPost(base+'/proposals/'+(proposed.version_no+1)+'/approve',{statement_ack:true}).expect(409);
    await buyerPost(base+'/proposals/'+proposed.version_no+'/approve',{statement_ack:true}).expect(200);
    await buyerPost(base+'/advance/pay',{}).expect(409);
    const token=await admin.post(prefix+'/staff/makers/'+maker.id+'/tokens').set('X-CSRF-Token',adminCsrf).set('Idempotency-Key',randomUUID())
      .send({tier:2,purpose:'simple_view'}).expect(201);
    const access=await until(()=>one<{body_rendered:string}>(pool,"SELECT body_rendered FROM messages WHERE subject_id=$1 AND template_ref='maker.simple.v1'",[token.body.data.token_id]));
    const makerClient=supertest.agent(app.getHttpServer());
    await makerClient.post(prefix+'/m/redeem').send({token:access.body_rendered.split('#')[1]}).expect(200);
    const intended={subject_type:'commission_proposal',subject_id:proposed.id,subject_version:proposed.version_no};
    const challenge=await makerClient.post(prefix+'/m/approve/start').set('Idempotency-Key',randomUUID()).send({...intended,method:'otp_simulated'}).expect(202);
    const challenge_id=challenge.body.data.challenge_id;
    const otp=await until(()=>one<{body_rendered:string}>(pool,"SELECT body_rendered FROM messages WHERE subject_id=$1 AND template_ref='approval.otp.v1'",[challenge_id]));
    const code=otp.body_rendered.match(/\d{6}$/)?.[0];
    await makerClient.post(prefix+'/m/approve').set('Idempotency-Key',randomUUID()).send({...intended,challenge_id,code}).expect(200);
    const advance=await buyerPost(base+'/advance/pay',{}).expect(202);
    const payment=advance.body.data.payment.id;
    await until(()=>one(pool,"SELECT id FROM payments WHERE id=$1 AND status='pending'",[payment]));
    await admin.post(prefix+'/admin/simulation/payments/'+payment).set('X-CSRF-Token',adminCsrf).send({outcome:'success'}).expect(200);
    await until(()=>one(pool,"SELECT id FROM commissions WHERE id=$1 AND status='in_progress'",[id]));
    const locks=await one<{n:number}>(pool,'SELECT count(*)::int AS n FROM proposal_approvals WHERE proposal_id=$1',[proposed.id]);
    expect(locks?.n).toBe(2);
  },45000);

  it('C-19 keeps reference images private and refunds an undelivered visual brief fee',async()=>{
    await pool.query(`UPDATE config_parameters SET status='TEST_VALUE',value='5000' WHERE key='fees.visual_brief'`);
    await pool.query(`UPDATE config_parameters SET status='TEST_VALUE',value='["demo-kutch"]' WHERE key='commission.print_service_area'`);
    const maker=(await client.get(prefix+'/public/makers').expect(200)).body.data.items[0];
    const draft=(await buyerPost('/commissions',{maker_slug:maker.id,brief:{text:'I would like a textile based on the attached photograph.',language:'en'}}).expect(201)).body.data.commission;
    const endpoint=prefix+'/commissions/'+draft.id;
    const sample=new URL('../../web/public/photos/swatch-natural-dyes-yarns-4x3.jpg',import.meta.url);
    const image=await buyer.post(endpoint+'/images').set('X-CSRF-Token',buyerCsrf).field('visually_essential','true').attach('file',fileURLToPath(sample)).expect(201);
    const mediaId=image.body.data.media_id;
    await client.get(endpoint+'/images/'+mediaId).expect(401);
    await admin.get(endpoint+'/images/'+mediaId).expect(403);
    await buyer.get(endpoint+'/images/'+mediaId).expect('Content-Type',/image\/jpeg/).expect(200);
    const fee=await buyerPost('/commissions/'+draft.id+'/visual-brief',{approved_images:[mediaId],acknowledge_delivery_terms:true}).expect(201);
    const payment=fee.body.data.payment.id,brief=fee.body.data.visual_brief_id;
    await until(()=>one(pool,"SELECT id FROM payments WHERE id=$1 AND status='pending'",[payment]));
    await admin.post(prefix+'/admin/simulation/payments/'+payment).set('X-CSRF-Token',adminCsrf).send({outcome:'success'}).expect(200);
    const updated=await one<{status:string;task_id:string}>(pool,'SELECT status,task_id FROM visual_brief_deliveries WHERE id=$1',[brief]);
    expect(updated?.status).toBe('fee_paid');expect(updated?.task_id).toBeTruthy();
    await admin.post(prefix+'/staff/briefs/'+brief+'/deliver').set('X-CSRF-Token',adminCsrf).set('Idempotency-Key',randomUUID())
      .send({outcome:'failed',reason:'The printout could not be delivered.'}).expect(201);
    await admin.post(prefix+'/staff/briefs/'+brief+'/refund').set('X-CSRF-Token',adminCsrf).set('Idempotency-Key',randomUUID())
      .send({reason:'The printout could not be delivered.'}).expect(201);
    expect((await buyer.get(endpoint+'/visual-brief').expect(200)).body.data.visual.status).toBe('fee_refunded');
    const balance=await one<{n:number}>(pool,`SELECT sum(CASE WHEN direction='debit' THEN amount_paise ELSE -amount_paise END)::int AS n
      FROM ledger_entries WHERE payment_id=$1`,[payment]);
    expect(balance?.n).toBe(0);
    const stored=await one<{storage_key:string}>(pool,'SELECT storage_key FROM media_assets WHERE id=$1',[mediaId]);
    if(stored) {
      const {rm}=await import('node:fs/promises');
      const {resolve}=await import('node:path');
      await rm(resolve(process.env.MEDIA_DIRECTORY??'./local-media',stored.storage_key),{force:true});
    }
  },30000);

  it('allows signup without email verification and blocks missing CSRF and unset config',async()=>{
    const user=supertest.agent(app.getHttpServer());
    const address=randomUUID()+'@karigar.local';
    await user.post(prefix+'/auth/register').send({email:address,password:pass,display_name:'New buyer',
      phone_e164:'+919123456780',preferred_language:'en'}).expect(201);
    await user.post(prefix+'/auth/login').send({email:address,password:pass}).expect(200);
    await user.get(prefix+'/orders').expect(200);
    expect((await pool.query(`SELECT id FROM messages WHERE template_ref='verify' AND to_address=$1`,[address])).rowCount).toBe(0);
    await buyer.post(prefix+'/orders/store-held/reserve').send({listing_id:listings.store_held,ship_to:shipTo}).expect(403);
    await pool.query(`UPDATE config_parameters SET status='UNSET',value=NULL WHERE key='stores.points'`);
    try {
      const disabled=await buyerPost('/orders/store-held/reserve',{listing_id:listings.store_held,ship_to:shipTo}).expect(503);
      expect(disabled.body.error.details.missingKeys).toContain('stores.points');
    } finally {
      await pool.query(`UPDATE config_parameters SET status='TEST_VALUE',value='["demo-kutch"]' WHERE key='stores.points'`);
    }
  });
});
