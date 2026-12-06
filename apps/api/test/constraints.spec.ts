import { randomUUID } from 'node:crypto';
import { afterAll,beforeAll,describe,expect,it } from 'vitest';
import { type DB,json,migrate,one,pool } from '../src/common/db';
import { seedDemo } from '../src/common/seed';

const withDB=process.env.KARIGAR_TEST_DATABASE_URL ? describe : describe.skip;
const check='23514';
const unique='23505';

withDB('SQL boundary constraints C-01 through C-34',()=>{
  let sample:{listing:string;piece:string;maker:string;terms:string;buyer:string;admin:string;area:string;media:string;makerListing:string;makerPiece:string;makerTerms:string;makerHeldMaker:string};
  beforeAll(async()=>{
    await migrate();await seedDemo();
    sample=(await one<typeof sample>(pool,`SELECT l.id AS listing,l.piece_id AS piece,l.maker_id AS maker,l.live_terms_version_id AS terms,m.area_id AS area,
      (SELECT id FROM users WHERE email='buyer@karigar.local') AS buyer,(SELECT id FROM users WHERE email='admin@karigar.local') AS admin,
      (SELECT media_id FROM piece_media WHERE piece_id=l.piece_id LIMIT 1) AS media,
      k.id AS "makerListing",k.piece_id AS "makerPiece",k.live_terms_version_id AS "makerTerms",k.maker_id AS "makerHeldMaker"
      FROM listings l JOIN makers m ON m.id=l.maker_id CROSS JOIN listings k WHERE l.listing_type='store_held' AND k.listing_type='maker_held' LIMIT 1`))!;
  },25000);
  afterAll(async()=>{await pool.end();});

  async function fails(mutation:(db:DB)=>Promise<unknown>,code=check) {
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      await expect((async()=>{await mutation(client);await client.query('SET CONSTRAINTS ALL IMMEDIATE');})()).rejects.toMatchObject({code});
    } finally {
      await client.query('ROLLBACK');client.release();
    }
  }
  async function order(db:DB,opts:{type?:'store_held'|'maker_held';status?:string;buyer?:string;pin?:string}={}) {
    const kind=opts.type??'store_held';
    const exact=kind==='store_held';
    const [piece,listing,maker,terms]=exact?[sample.piece,sample.listing,sample.maker,sample.terms]:[sample.makerPiece,sample.makerListing,sample.makerHeldMaker,sample.makerTerms];
    const id=randomUUID(),snap=randomUUID();
    await db.query(`INSERT INTO order_terms_snapshots(id,order_id,listing_terms_version_id,price_paise,fee_lines,buyer_total_paise,maker_payout_paise,
      shipping_paise,acceptance_rule,payment_rule,windows,policy_text_version,custody_statement,language)
      VALUES ($1,$2,$3,10000,'[]',10000,8000,0,'exact_piece_confirm','test','{}','test','test','en')`,[snap,id,terms]);
    await db.query(`INSERT INTO orders(id,order_no,order_type,buyer_id,maker_id,listing_id,piece_id,terms_snapshot_id,status,ship_to,ship_pincode,
      idempotency_key,is_simulated,payment_due_at,response_due_at) VALUES ($1::uuid,$1::uuid::text,$2,$3,$4,$5,$6,$7,$8,'{}',$9,$1::text,true,
      now()+interval '10 minutes',now()+interval '20 minutes')`,[id,kind,opts.buyer??sample.buyer,maker,listing,piece,snap,
      opts.status??(exact?'reserved':'availability_pending'),opts.pin??'370001']);
    return id;
  }
  async function commission(db:DB) {
    const id=randomUUID();
    await db.query(`INSERT INTO commissions(id,commission_no,buyer_id,maker_id,is_simulated) VALUES ($1::uuid,$1::uuid::text,$2,$3,true)`,
      [id,sample.buyer,sample.maker]);
    return id;
  }
  async function proposal(db:DB,c:string) {
    return (await one<{id:string}>(db,`INSERT INTO proposals(commission_id,version_no,status,drafted_by,deliverable_text,references_used,choices,
      handmade_variation_text,artwork_price_paise,fee_lines,maker_payout_paise,buyer_total_paise,making_days,dispatch_days,advance_paise,balance_paise,
      revisions_included,cancellation_terms,language_buyer,language_maker,maker_readback_at)
      VALUES($1,1,'sent','maker','Woven reference piece','[]','{}','Colour can vary',10000,'[]',8000,10000,14,3,4000,6000,0,'{}','en','hi',now())
      RETURNING id`,[c]))!.id;
  }
  function payment(db:DB,input:{id:string;kind?:'order'|'commission_advance'|'visual_brief';amount?:number;simulation?:boolean}) {
    const kind=input.kind??'order';
    const column={order:'order_id',commission_advance:'commission_id',visual_brief:'visual_brief_id'}[kind];
    return one<{id:string}>(db,`INSERT INTO payments(subject_type,${column},payer_id,amount_paise,snapshot_total_paise,provider,is_simulated)
      VALUES ($1,$2,$3,$4,$4,'simulated',$5) RETURNING id`,[kind,input.id,sample.buyer,input.amount??10000,input.simulation??true]);
  }

  it('C-01 exact piece uniqueness',()=>fails(async db=>{await order(db);await order(db);},unique));
  it('C-02 one active reservation per piece',()=>fails(async db=>{
    const first=await order(db),second=await order(db,{status:'cancelled'});
    for(const id of [first,second])await db.query(`INSERT INTO reservations(order_id,piece_id,expires_at) VALUES ($1,$2,now()+interval '1 hour')`,[id,sample.piece]);
  },unique));
  it('C-03 one active availability request per listing',()=>fails(async db=>{
    const first=await order(db,{type:'maker_held'}),second=await order(db,{type:'maker_held',status:'cancelled'});
    for(const id of [first,second])await db.query(`INSERT INTO availability_requests(order_id,listing_id,piece_id,buyer_id,maker_id,response_due_at)
      SELECT id,listing_id,piece_id,buyer_id,maker_id,response_due_at FROM orders WHERE id=$1`,[id]);
  },unique));
  it('C-04 keeps commerce columns out of posts',async()=>{
    const {rows}=await pool.query(`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='posts' AND column_name~'price|stock|buy|sku|partner'`);
    expect(rows).toEqual([]);
  });
  it('C-05 publication requires exact live terms approval',()=>fails(async db=>{
    const terms=(await one<{id:string}>(db,`INSERT INTO listing_terms_versions(listing_id,version_no,title,body_language,description,
      price_paise,maker_payout_paise,fee_lines,packing_by,availability_model,custody_statement,policy_text_version,created_by)
      VALUES ($1,999,'Unapproved','en','Changed unapproved terms',100,50,'[]','maker','exact_piece','In the store','test',$2) RETURNING id`,
      [sample.listing,sample.admin]))!.id;
    await db.query('UPDATE listings SET live_terms_version_id=$2 WHERE id=$1',[sample.listing,terms]);
  }));
  it('C-06 rejects the system approval actor',()=>fails(db=>db.query(`INSERT INTO approvals(subject_type,subject_id,party,actor_type,maker_id,
    method,language,statement_text,is_simulated) VALUES ('maker_story',$1,'maker','system',$1,'otp_simulated','hi','invalid',true)`,[sample.maker])));
  it('C-07 one approval per subject, version, party',()=>fails(db=>db.query(`INSERT INTO approvals(subject_type,subject_id,party,actor_type,maker_id,
    method,language,statement_text,is_simulated) VALUES ('maker_story',$1,'maker','maker',$1,'otp_simulated','hi','duplicate',true)`,[sample.maker]),unique));
  it('C-08 a proposal cannot claim both approvals without both locks',()=>fails(async db=>{
    const p=await proposal(db,await commission(db));await db.query(`UPDATE proposals SET status='both_approved' WHERE id=$1`,[p]);
  }));
  it('C-09 production requires an agreed proposal',()=>fails(async db=>{
    const id=await commission(db);await db.query(`UPDATE commissions SET status='in_progress' WHERE id=$1`,[id]);
  }));
  it('C-10 advance is blocked before dual lock',()=>fails(async db=>payment(db,{id:await commission(db),kind:'commission_advance'})));
  it('C-11 maker-held order payment is blocked before the maker responds',()=>fails(async db=>payment(db,{id:await order(db,{type:'maker_held'})})));
  it('C-12 audit rows are append-only',()=>fails(async db=>{
    const row=await one<{id:string}>(db,`INSERT INTO audit_log(actor_type,action,entity_type) VALUES ('system','test','test') RETURNING id`);
    await db.query('DELETE FROM audit_log WHERE id=$1',[row?.id]);
  },'23000'));
  it('C-13 offered proposal content is frozen',()=>fails(async db=>{
    const p=await proposal(db,await commission(db));await db.query(`UPDATE proposals SET deliverable_text='Changed after sending' WHERE id=$1`,[p]);
  }));
  it('C-14 thread originals are frozen',()=>fails(async db=>{
    const c=await commission(db);
    const turn=await one<{id:string}>(db,`INSERT INTO thread_turns(commission_id,seq,speaker,original_language,original_text)
      VALUES ($1,1,'buyer','en','Original') RETURNING id`,[c]);
    await db.query(`UPDATE thread_turns SET original_text='Changed' WHERE id=$1`,[turn?.id]);
  }));
  it('C-15 webhook event identity is unique',()=>fails(async db=>{
    const id=randomUUID();
    const stmt=`INSERT INTO webhook_events(provider,provider_event_id,kind,signature_valid,payload,is_simulated) VALUES ('simulated',$1,'call',true,'{}',true)`;
    await db.query(stmt,[id]);await db.query(stmt,[id]);
  },unique));
  it('C-16 an idempotency identity is unique',()=>fails(async db=>{
    const key=randomUUID();
    const stmt=`INSERT INTO idempotency_keys(scope,route,key,request_hash,expires_at) VALUES ('test','test',$1,'test',now()+interval '7 days')`;
    await db.query(stmt,[key]);await db.query(stmt,[key]);
  },unique));
  it('C-17 simulation flag matches the payment provider',()=>fails(async db=>payment(db,{id:await order(db),simulation:false})));
  it('C-18 low-confidence high-impact translation must be quarantined',()=>fails(async db=>{
    const c=await commission(db);await db.query(`INSERT INTO thread_turns(commission_id,seq,speaker,original_language,original_text,translation_confidence,
      contains_high_impact) VALUES ($1,1,'buyer','en','Price 10000',0.01,true)`,[c]);
  }));
  it('C-19 blocks refunds after visual delivery',()=>fails(async db=>{
    const c=await commission(db);
    const brief=(await one<{id:string}>(db,`INSERT INTO commission_briefs(commission_id,object_use,source,buyer_confirmed_at,language)
      VALUES ($1,'Print reference','form',now(),'en') RETURNING id`,[c]))!.id;
    const disclosure=(await one<{id:string}>(db,`INSERT INTO fee_disclosures(subject_type,subject_id,lines,total_paise)
      VALUES ('visual_brief',$1,'[]',100) RETURNING id`,[c]))!.id;
    const visual=(await one<{id:string}>(db,`INSERT INTO visual_brief_deliveries(commission_id,brief_id,fee_paise,fee_disclosure_id,buyer_approved_images_at)
      VALUES ($1,$2,100,$3,now()) RETURNING id`,[c,brief,disclosure]))!.id;
    const pay=await payment(db,{id:visual,kind:'visual_brief',amount:100});
    await db.query(`UPDATE visual_brief_deliveries SET status='delivered',delivered_at=now(),delivered_by=$2,
      delivery_evidence_media_id=$3 WHERE id=$1`,[visual,sample.admin,sample.media]);
    await db.query(`INSERT INTO refunds(payment_id,kind,amount_paise,reason_code,is_simulated) VALUES ($1,'visual_brief',100,'invalid',true)`,[pay?.id]);
  }));
  it('C-20 a maker cannot be charged a featuring fee',()=>fails(db=>db.query(`INSERT INTO fee_disclosures(subject_type,subject_id,lines,total_paise)
    VALUES ('order',$1,$2,20)`,[randomUUID(),json([{code:'featuring',amount_paise:20,paid_by:'maker'}])])));
  it('C-21 maker must be in the pilot area',()=>fails(async db=>{
    const area=(await one<{id:string}>(db,`INSERT INTO areas(code,name,state) VALUES ($1,'Outside pilot','Gujarat') RETURNING id`,[randomUUID()]))!.id;
    await db.query(`INSERT INTO makers(display_name,area_id,primary_language,created_by) VALUES ('Invalid area',$1,'hi',$2)`,[area,sample.admin]);
  }));
  it('C-22 unserviceable pincode blocks order placement',()=>fails(async db=>{
    await db.query(`INSERT INTO serviceable_pincodes(pincode,state,delivery_supported) VALUES ('370030','Gujarat',false)`);
    await order(db,{pin:'370030'});
  }));
  it('C-23 an inactive buyer cannot create an order',()=>fails(async db=>{
    const buyer=(await one<{id:string}>(db,`INSERT INTO users(email,password_hash,display_name,phone_e164,status)
      VALUES ($1,'fixture','Inactive test','+919123456780','deactivated') RETURNING id`,[randomUUID()+'@karigar.local']))!.id;
    await order(db,{buyer});
  }));
  it('C-24 a user marked staff must have a staff profile at commit',()=>fails(db=>db.query(`INSERT INTO users(email,password_hash,display_name,phone_e164,user_kind)
    VALUES ($1,'fixture','Misconfigured staff','+919123456780','staff')`,[randomUUID()+'@karigar.local'])));
  it('C-25 a binding approval token must be single use',()=>fails(db=>db.query(`INSERT INTO maker_tokens(tier,token_hash,maker_id,purpose,subject_type,
    subject_id,subject_version,issued_by_type,expires_at,max_uses,second_step_method)
    VALUES (3,gen_random_bytes(32),$1,'binding_approval','listing_terms',$2,1,'maker',now()+interval '1 hour',2,'otp_simulated')`,[sample.maker,sample.terms])));
  it('C-26 a declined candidate needs fresh contact before onboarding',()=>fails(async db=>{
    const c=await one<{id:string}>(db,`INSERT INTO candidate_makers(label,status) VALUES ('Candidate','declined') RETURNING id`);
    await db.query(`UPDATE candidate_makers SET status='onboarding' WHERE id=$1`,[c?.id]);
  }));
  it('C-27 merge needs a human resolver',()=>fails(async db=>{
    const ids=[randomUUID(),randomUUID()].sort();
    await db.query(`INSERT INTO candidate_makers(id,label) VALUES ($1,'Candidate one'),($2,'Candidate two')`,ids);
    await db.query(`INSERT INTO merge_suggestions(candidate_a,candidate_b,confidence,reasons,status) VALUES ($1,$2,0.8,'[]','merged')`,ids);
  }));
  it('C-28 a working case requires one accountable owner',()=>fails(db=>db.query(`INSERT INTO cases(case_no,class,status,origin_type,origin_id,
    opened_by_type,reason) VALUES ($1,'general_enquiry','in_progress','test',$2,'system','invalid')`,[randomUUID(),randomUUID()])));
  it('C-29 invalid order transition is rejected',()=>fails(async db=>{
    await db.query(`UPDATE orders SET status='delivered' WHERE id=$1`,[await order(db)]);
  }));
  it('C-30 unbalanced ledger is rejected at commit',()=>fails(db=>db.query(`INSERT INTO ledger_entries(entry_group_id,account,direction,
    amount_paise,is_simulated) VALUES ($1,'karigar_clearing','debit',1000,true)`,[randomUUID()])));
  it('C-31 reserved capacity cannot exceed total slots',()=>fails(async db=>{
    const approval=(await one<{id:string}>(db,`SELECT id FROM approvals WHERE subject_type='listing_terms' AND subject_id=$1`,[sample.terms]))!.id;
    await db.query(`INSERT INTO capacity_slots(listing_id,maker_id,total_slots,reserved_slots,committed_by_approval_id) VALUES ($1,$2,1,2,$3)`,
      [sample.listing,sample.maker,approval]);
  }));
  it('C-32 payment amount must match the frozen snapshot',()=>fails(async db=>payment(db,{id:await order(db),amount:9000})));
  it('C-33 a store-held piece cannot be listed as maker-held',()=>fails(db=>db.query(`INSERT INTO listings(piece_id,maker_id,listing_type,status)
    VALUES ($1,$2,'maker_held','withdrawn')`,[sample.piece,sample.maker])));
  it('C-34 unset configuration cannot contain a value',()=>fails(db=>db.query(`INSERT INTO config_parameters(key,value,status,source_decision,label)
    VALUES ($1,'1','UNSET','OD-01','Invalid')`,[randomUUID()])));
});
