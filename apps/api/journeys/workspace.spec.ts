import { randomUUID } from 'node:crypto';
import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import supertest from 'supertest';
import sharp from 'sharp';
import { migrate,one,pool } from '../src/common/db';
import { seedDemo } from '../src/common/seed';
import { createApp } from '../src/main';
import { startWorkers } from '../src/comms/worker';

const withDB=process.env.KARIGAR_TEST_DATABASE_URL?describe:describe.skip;
const prefix='/api/v1',password='Karigar-demo-2026';
const ship_to={name:'Workspace buyer',phone_e164:'+919123456789',line1:'Local test street',city:'Bhuj',state:'Gujarat',pincode:'370001'};
withDB('Functional maker, buyer and coordinator workspaces',()=>{
  let app:INestApplication,stop:()=>Promise<void>;
  let admin:ReturnType<typeof supertest.agent>,coordinator:ReturnType<typeof supertest.agent>,studio:ReturnType<typeof supertest.agent>,buyer:ReturnType<typeof supertest.agent>;
  let adminCsrf:string,coordinatorCsrf:string,studioCsrf:string,buyerCsrf:string,maker:string,listing:string,piece:string,commission:string;
  let photo:Buffer;
  const suffix=randomUUID().slice(0,8);
  const post=(agent:ReturnType<typeof supertest.agent>,csrf:string,path:string,body:object={})=>agent.post(prefix+path).set('X-CSRF-Token',csrf).set('Idempotency-Key',randomUUID()).send(body);
  async function completePayment(id:string) {
    for(let i=0;i<100;i++) {
      const p=await one<{status:string}>(pool,'SELECT status FROM payments WHERE id=$1',[id]);
      if(p?.status==='pending') {await post(admin,adminCsrf,'/admin/simulation/payments/'+id,{outcome:'success'}).expect(200);return;}
      await new Promise(resolve=>setTimeout(resolve,150));
    }
    throw new Error('Payment intent did not become ready');
  }
  beforeAll(async()=>{
    await migrate();await seedDemo();app=await createApp();await app.init();stop=await startWorkers();
    admin=supertest.agent(app.getHttpServer());coordinator=supertest.agent(app.getHttpServer());studio=supertest.agent(app.getHttpServer());buyer=supertest.agent(app.getHttpServer());
    adminCsrf=(await admin.post(prefix+'/auth/login').send({email:'admin@karigar.local',password}).expect(200)).body.data.csrfToken;
    const area=(await admin.get(prefix+'/staff/areas').expect(200)).body.data.items[0].id;
    await post(admin,adminCsrf,'/admin/staff',{display_name:'Test coordinator '+suffix,email:suffix+'@coordinator.local',password,phone_e164:'+919123456781',preferred_language:'en',staff_role:'coordinator',area_ids:[area]}).expect(201);
    coordinatorCsrf=(await coordinator.post(prefix+'/auth/login').send({email:suffix+'@coordinator.local',password}).expect(200)).body.data.csrfToken;
    maker=(await post(coordinator,coordinatorCsrf,'/staff/makers',{display_name:'Test maker '+suffix,area_id:area,primary_language:'en',phone_e164:'+919123456782',device_capability:'smartphone_own',channel_pref:'studio',wishes_to_sell:true,wishes_story:true,accepts_commissions:true,commission_open_limit:3}).expect(201)).body.data.maker.id;
    const invite=(await post(coordinator,coordinatorCsrf,'/staff/makers/'+maker+'/studio-invite').expect(201)).body.data.local_link.split('#')[1];
    await studio.post(prefix+'/studio/accept-invite').send({token:invite,login_identifier:'maker_'+suffix,password}).expect(201);
    studioCsrf=(await studio.post(prefix+'/studio/login').send({login_identifier:'maker_'+suffix,password}).expect(200)).body.data.csrfToken;
    await buyer.post(prefix+'/auth/register').send({display_name:'Workspace buyer',email:suffix+'@buyer.local',password,phone_e164:'+919123456783',preferred_language:'en'}).expect(201).expect(r=>expect(r.body.data.email_verification_required).toBe(false));
    buyerCsrf=(await buyer.post(prefix+'/auth/login').send({email:suffix+'@buyer.local',password}).expect(200)).body.data.csrfToken;
    photo=await sharp({create:{width:20,height:20,channels:3,background:'#a98665'}}).jpeg().toBuffer();
  },30000);
  afterAll(async()=>{if(stop)await stop();if(app)await app.close();await pool.end();},20000);

  it('requires separate maker consent and admin review, and publishes owned product photos',async()=>{
    await post(coordinator,coordinatorCsrf,'/staff/makers/'+maker+'/status',{story_status:'confirmed',selling_status:'official_partner'}).expect(409);
    for(const subject_type of ['maker_story','maker_selling'])await post(studio,studioCsrf,'/studio/consents',{subject_type,acknowledge:true}).expect(201);
    await post(coordinator,coordinatorCsrf,'/staff/makers/'+maker+'/status',{story_status:'confirmed',selling_status:'official_partner'}).expect(201);
    const draft=(await post(studio,studioCsrf,'/studio/listings',{listing_type:'maker_held',title:'Handmade test bowl',language:'en',description:'A handmade bowl for the local workspace test.',price_paise:100000,maker_payout_paise:85000,packing_by:'maker',policy_text_version:'prototype-v1'}).expect(201)).body.data;
    listing=draft.listing_id;piece=draft.piece_id;
    const image=(await studio.post(prefix+'/studio/listings/'+listing+'/images').set('X-CSRF-Token',studioCsrf).attach('file',photo,{filename:'bowl.jpg',contentType:'image/jpeg'}).expect(201)).body.data.media_id;
    await supertest(app.getHttpServer()).get(prefix+'/public/media/'+image).expect(404);
    await post(studio,studioCsrf,'/studio/listings/'+listing+'/approve',{version:99,acknowledge:true}).expect(409);
    await post(studio,studioCsrf,'/studio/listings/'+listing+'/approve',{version:1,acknowledge:true}).expect(201);
    await post(coordinator,coordinatorCsrf,'/staff/listings/'+listing+'/review',{decision:'publish',reason:'Publication check'}).expect(403);
    await post(admin,adminCsrf,'/staff/listings/'+listing+'/review',{decision:'publish',reason:'Maker approved terms and photograph'}).expect(201);
    const publicListing=(await buyer.get(prefix+'/public/listings/'+listing).expect(200)).body.data.listing;
    expect(publicListing.image_url).toBe(prefix+'/public/media/'+image);
    await buyer.get(publicListing.image_url).expect(200).expect('Content-Type',/image\/jpeg/);
    expect((await pool.query("SELECT id FROM messages WHERE template_ref='verify' AND to_address=$1",[suffix+'@buyer.local'])).rowCount).toBe(0);
  });

  it('persists buyer requests, maker responses, payment, custody and delivery',async()=>{
    const order=(await post(buyer,buyerCsrf,'/orders/maker-held/request',{listing_id:listing,ship_to}).expect(201)).body.data.order.id;
    await post(studio,studioCsrf,'/studio/orders/'+order+'/respond',{decision:'accept'}).expect(200);
    const payment=(await post(buyer,buyerCsrf,'/orders/'+order+'/pay',{method:'simulated_upi'}).expect(202)).body.data.payment.id;
    await completePayment(payment);
    for(const kind of ['packed','handed_to_carrier','delivered_to_buyer']) {
      const media=(await coordinator.post(prefix+'/staff/pieces/'+piece+'/evidence').set('X-CSRF-Token',coordinatorCsrf).attach('file',photo,{filename:'condition.jpg',contentType:'image/jpeg'}).expect(201)).body.data.media_id;
      await post(coordinator,coordinatorCsrf,'/staff/custody',{piece_id:piece,order_id:order,kind,condition:'ok',evidence_media_ids:[media]}).expect(201);
    }
    expect((await buyer.get(prefix+'/orders/'+order).expect(200)).body.data.order.status).toBe('delivered');
  },25000);

  it('supports real stored two-way text, dual approval, production, balance payment and dispatch',async()=>{
    commission=(await post(buyer,buyerCsrf,'/commissions',{maker_slug:maker,brief:{text:'Please make a handmade serving bowl with a smooth finish.',language:'en'}}).expect(201)).body.data.commission.id;
    await post(buyer,buyerCsrf,'/commissions/'+commission+'/confirm-brief').expect(200);
    await post(studio,studioCsrf,'/studio/commissions/'+commission+'/respond',{decision:'accept'}).expect(201);
    await post(buyer,buyerCsrf,'/commissions/'+commission+'/turns',{text:'Can the finish be matte?',language:'en'}).expect(201);
    await post(studio,studioCsrf,'/studio/commissions/'+commission+'/turns',{text:'Yes, a matte finish is possible.',language:'en'}).expect(201);
    const thread=(await buyer.get(prefix+'/commissions/'+commission+'/turns').expect(200)).body.data.items;
    expect(thread.map((t:{speaker:string})=>t.speaker)).toEqual(['buyer','maker']);
    await post(studio,studioCsrf,'/studio/commissions/'+commission+'/proposals',{deliverable_text:'One handmade serving bowl with a matte finish.',handmade_variation_text:'Small variations in the rim.',artwork_price_paise:100000,maker_payout_paise:85000,making_days:14,dispatch_days:3,advance_paise:30000,revisions_included:0}).expect(201);
    await post(studio,studioCsrf,'/studio/commissions/'+commission+'/proposals/1/readback',{acknowledge:true}).expect(201);
    await post(studio,studioCsrf,'/studio/commissions/'+commission+'/proposals/1/send').expect(200);
    await post(buyer,buyerCsrf,'/commissions/'+commission+'/proposals/1/approve',{statement_ack:true}).expect(200);
    await post(studio,studioCsrf,'/studio/commissions/'+commission+'/proposals/1/approve',{acknowledge:true}).expect(201);
    const advance=(await post(buyer,buyerCsrf,'/commissions/'+commission+'/advance/pay').expect(202)).body.data.payment.id;
    await completePayment(advance);
    await post(studio,studioCsrf,'/studio/commissions/'+commission+'/milestones',{kind:'ready',note:'Your bowl is ready to be packed.'}).expect(201);
    const balance=(await post(buyer,buyerCsrf,'/commissions/'+commission+'/balance/pay').expect(202)).body.data.payment.id;
    await completePayment(balance);
    for(const status of ['dispatched','delivered'])await post(coordinator,coordinatorCsrf,'/staff/operations/commissions/'+commission+'/fulfilment',{status,note:'Confirmed local test '+status}).expect(201);
    expect((await buyer.get(prefix+'/commissions/'+commission).expect(200)).body.data.commission.status).toBe('delivered');
    const allocation=await one<{total:string}>(pool,`SELECT sum(CASE WHEN direction='debit' THEN amount_paise ELSE -amount_paise END)::text AS total FROM ledger_entries WHERE commission_id=$1`,[commission]);
    expect(allocation?.total).toBe('0');
  },30000);

  it('keeps staff functions and private records out of buyer sessions',async()=>{
    await buyer.get(prefix+'/staff/makers/'+maker+'/workspace').expect(403);
    await buyer.get(prefix+'/admin/staff').expect(403);
    const foreignArea=(await one<{id:string}>(pool,`INSERT INTO areas(code,name,state,in_pilot) VALUES ($1,'Outside assigned area','Test',true) RETURNING id`,['test-'+suffix]))!.id;
    const foreignMaker=(await one<{id:string}>(pool,`INSERT INTO makers(display_name,area_id,primary_language,created_by) SELECT 'Other maker',$1,'en',id FROM users WHERE email='admin@karigar.local' RETURNING id`,[foreignArea]))!.id;
    await coordinator.get(prefix+'/staff/makers/'+foreignMaker+'/workspace').expect(404);
    await post(studio,studioCsrf,'/studio/orders/'+randomUUID()+'/respond',{decision:'accept'}).expect(404);
    const health=(await admin.get(prefix+'/admin/finance').expect(200)).body.data;
    expect(health.payments.length).toBeGreaterThan(0);
  });
});
