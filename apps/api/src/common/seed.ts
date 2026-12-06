import { randomUUID } from 'node:crypto';
import { configDecisions, orderTransitions } from '@karigar/shared';
import { type DB, json, one, transaction } from './db';
import { hashPassword, isProduction, sha256 } from './security';

export const permissions = [
  'simulation.control','config.read','config.write','staff.manage','moderation.act','claims.verify',
  'outreach.manage','maker.onboard','maker.view_private','catalogue.publish','custody.record','cases.manage',
  'audit.read','refunds.issue','translations.review','launch_gates.view',
] as const;

const primaryTestValues: Record<string, unknown> = {
  'community.login_required_actions':['post.create','comment.create','reaction.create','interest.create','claim.create','save.create'],
  'community.anonymous_report_enabled':true,
  'makers.studio_access_mode':'invite_only',
  'content.alternate_language_versions':true,
  'content.machine_translation_public':false,
  'orders.max_quantity':1,
  'orders.buyer_can_cancel_before_response':true,
  'comms.retry_policy':{max_attempts:3,backoff_minutes:[15,60,180]},
  'comms.quiet_hours':{start:'21:00',end:'08:00',tz:'Asia/Kolkata'},
  'approvals.enabled_methods':['otp_simulated','coordinator_assisted_spoken','call_keypad','call_voice','studio_login'],
  'avail.response_window_min':120,
  'simulation.auto_mode':false,
  'adapters.call':'simulated','adapters.messaging':'simulated','adapters.translation':'simulated','adapters.stt':'simulated',
  'adapters.tts':'simulated','adapters.storage':'local',
};
export const scriptTemplates: Record<string, [string,string]> = {
  'availability.ask.v1':[
    'Namaste {maker_name}, this is Karigar. A buyer in {buyer_city} would like {piece_title}. {money} Is it still with you and ready to give?',
    'नमस्ते {maker_name}, हम कारीगर से बोल रहे हैं। {buyer_city} में एक खरीदार को आपका {piece_title} चाहिए। {money} क्या यह आपके पास है और देने के लिए तैयार है?',
  ],
  'mfy.ask.v1':[
    'Namaste {maker_name}, this is Karigar. Can you make {piece_title} with these details: {details}? {money}',
    'नमस्ते {maker_name}, हम कारीगर से बोल रहे हैं। क्या आप {piece_title} इन विवरणों के अनुसार बना सकते हैं: {details}? {money}',
  ],
  'commission.brief.v1':['Namaste {maker_name}, this is Karigar. A buyer asks: {details}', 'नमस्ते {maker_name}, हम कारीगर से बोल रहे हैं। एक खरीदार का अनुरोध है: {details}'],
  'commission.reply.v1':['Namaste {maker_name}, this is Karigar with a reply from your buyer: {details}', 'नमस्ते {maker_name}, हम कारीगर से बोल रहे हैं। खरीदार का जवाब है: {details}'],
  'proposal.readback.v1':['Namaste {maker_name}, this is Karigar. Please listen to your proposal: {details}. {money}', 'नमस्ते {maker_name}, हम कारीगर से बोल रहे हैं। अपना प्रस्ताव सुनिए: {details}। {money}'],
  'approval.confirm.v1':['Namaste {maker_name}, this is Karigar. Please listen before you confirm: {details}', 'नमस्ते {maker_name}, हम कारीगर से बोल रहे हैं। मंज़ूरी देने से पहले सुनिए: {details}'],
  'brief.printout.v1':['Namaste {maker_name}, this is Karigar. The reference printout is ready for review. {details}', 'नमस्ते {maker_name}, हम कारीगर से बोल रहे हैं। संदर्भ की छपी प्रति देखने के लिए तैयार है। {details}'],
  'general.followup.v1':['Namaste {maker_name}, this is Karigar. We are calling to follow up. {details}', 'नमस्ते {maker_name}, हम कारीगर से बोल रहे हैं। हम पिछली बात के बारे में फ़ोन कर रहे हैं। {details}'],
};
export async function seed() {
  await transaction(async db => {
    await db.query(`INSERT INTO languages(code,name_native,name_en,script,ui_enabled,content_enabled,call_enabled,stt_enabled,tts_enabled,translate_enabled)
      VALUES ('en','English','English','Latn',true,true,true,true,true,true),('hi','हिन्दी','Hindi','Deva',true,true,true,true,true,true)
      ON CONFLICT DO NOTHING`);
    if (!isProduction()) {
      await db.query(`INSERT INTO areas(code,name,state,district,in_pilot) VALUES ('demo-kutch','Kutch','Gujarat','Kutch',true)
        ON CONFLICT DO NOTHING`);
    }
    for (const [key,decision] of Object.entries({ ...configDecisions,'comms.high_impact_min_confidence':'OD-12' })) {
      const value = isProduction() ? undefined : primaryTestValues[key];
      await db.query(`INSERT INTO config_parameters(key,source_decision,label,status,value) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT DO NOTHING`, [key,decision,key.replaceAll(/[._]/g,' '),value === undefined ? 'UNSET' : 'TEST_VALUE',value === undefined ? null : json(value)]);
    }
    for (const code of permissions) await db.query('INSERT INTO permissions(code,description) VALUES ($1,$2) ON CONFLICT DO NOTHING',[code,code.replaceAll('.',' ')]);
    for (const [kind, states] of Object.entries(orderTransitions)) {
      for (const [from, targets] of Object.entries(states)) {
        for (const to of targets) await db.query('INSERT INTO order_transitions VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',[kind,from,to]);
      }
    }
    for (const [ref,[en,hi]] of Object.entries(scriptTemplates)) {
      await db.query(`INSERT INTO message_templates(ref,channel,language,body) VALUES ($1,'call_script','en',$2),($1,'call_script','hi',$3)
        ON CONFLICT DO NOTHING`,[ref,en,hi]);
    }
  });
}

export async function seedAdmin(email: string, password: string) {
  const hash = await hashPassword(password);
  return transaction(async db => {
    const id = randomUUID();
    const inserted = await one<{ id:string }>(db,`INSERT INTO users(id,email,password_hash,display_name,phone_e164,user_kind,email_verified_at)
      VALUES ($1,$2,$3,'Karigar Administrator','+919999999999','staff',now()) ON CONFLICT(email) DO NOTHING RETURNING id`,[id,email,hash]);
    if (!inserted) throw new Error('That email already exists. Use the existing account or choose a different email.');
    await db.query(`INSERT INTO staff_profiles(user_id,staff_role,must_change_password,is_seed,created_by)
      VALUES ($1,'admin',false,true,$1)`,[id]);
    await db.query('INSERT INTO user_permissions(user_id,permission_code,granted_by) SELECT $1,code,$1 FROM permissions',[id]);
    return id;
  });
}

const demoValues = {
  'pilot.area_ids':['demo-kutch'],'pilot.languages':['hi','en'],
  'onboarding.verification_procedure':{mode:'local_demo',record_explicit_consent:true},
  'recording.notice_text_id':'local-demo-consent-notice',
  'stores.points':['demo-kutch'],'inventory.acceptance_rules':{require_condition_photo:true},
  'reservation.checkout_expiry_min':20,'avail.payment_window_min':60,'holds.max_active_per_buyer':2,
  'shipping.serviceable_pincodes':'fixture-v1','shipping.price_rules':{flat_paise:0},
  'payments.provider':'simulated','fees.schedule_id':'fixture-v1','comms.provider':'simulated',
  'comms.language_quality_signoff':['hi','en'],'tokens.request_ttl_h':24,'tokens.simple_view_ttl_d':7,'tokens.binding_ttl_min':10,
  'moderation.abuse_thresholds':{hold_all:true},
  'commission.quote_expiry_h':48,'commission.cancellation_templates':{language:'en'},'commission.advance_range':{min:20,max:50},
  'comms.high_impact_min_confidence':0.85,
};
const subjects = [
  { maker:'Meera Vankar',title:'Kala cotton shawl',kind:'store_held',price:480000,payout:430000,image:'piece-kala-cotton-shawl-3x4.jpg',description:'Handwoven Kala cotton with an open, breathable weave and knotted fringe. The photograph shows the exact shawl in Karigar custody.' },
  { maker:'Lakshmi Rao',title:'Channapatna nesting canisters',kind:'maker_held',price:265000,payout:235000,image:'piece-channapatna-canisters-3x4.jpg',description:'Turned wood, natural colour, and a hand-applied lacquer finish. The artisan confirms that the specific set is still with them before you pay.' },
  { maker:'Meera Vankar',title:'Natural-dye woven runner',kind:'made_for_you',price:390000,payout:350000,image:'swatch-natural-dyes-yarns-4x3.jpg',description:'Choose a naturally dyed palette for your runner. The photograph shows dye samples. The maker reviews your final specification before payment.' },
] as const;

async function media(db: DB, piece: string, file: string, actor: string) {
  return (await one<{id:string}>(db,`INSERT INTO media_assets(owner_type,owner_id,storage_key,mime,bytes,sha256,visibility,uploaded_by_type,uploaded_by_id)
    VALUES ('demo_fixture',$1,$2,'image/jpeg',0,$3,'public','staff',$4) ON CONFLICT(storage_key)
    DO UPDATE SET storage_key=excluded.storage_key RETURNING id`,[piece,'/photos/'+file,sha256(file),actor]))!.id;
}

async function seedCommunityStory(db: DB, actor: string, craft: string, area: string, story: {
  title: string; body: string; image: string;
}) {
  const existing = await one<{id:string}>(db, `SELECT id FROM posts
    WHERE contributor_id=$1 AND craft_id=$2 AND title=$3 AND status='published'`, [actor,craft,story.title]);
  if (existing) return;
  const post = (await one<{id:string}>(db, `INSERT INTO posts(contributor_id,title,body,language_code,craft_id,
    approx_place,area_id,took_photos,status,trust_label,published_at)
    VALUES ($1,$2,$3,'en',$4,'Kutch, Gujarat',$5,false,'published','community_story',now()) RETURNING id`,
    [actor,story.title,story.body,craft,area]))!;
  const image = await media(db,post.id,story.image,actor);
  await db.query('INSERT INTO post_media(post_id,media_id,position,taken_by_contributor) VALUES ($1,$2,0,false)',[post.id,image]);
}

export async function seedDemo() {
  if (isProduction()) throw new Error('Demo fixtures can only be installed locally.');
  await seed();
  const adminEmail = 'admin@karigar.local';
  const buyerEmail = 'buyer@karigar.local';
  const demoPassword = 'Karigar-demo-2026';
  let admin = await one<{id:string}>((await import('./db')).pool,`
    SELECT u.id FROM users u JOIN staff_profiles p ON p.user_id=u.id WHERE email=$1 AND p.staff_role='admin' AND p.is_seed`,[adminEmail]);
  if (!admin) admin = {id:await seedAdmin(adminEmail,demoPassword)};
  const hash = await hashPassword(demoPassword);
  await transaction(async db => {
    await db.query('SELECT pg_advisory_xact_lock(13001992)');
    await db.query(`INSERT INTO users(email,password_hash,display_name,phone_e164,email_verified_at)
      VALUES ($1,$2,'Demo Buyer','+919111111111',now()) ON CONFLICT DO NOTHING`,[buyerEmail,hash]);
    for (const [key,value] of Object.entries(demoValues)) {
      await db.query(`UPDATE config_parameters SET value=$2,status='TEST_VALUE' WHERE key=$1 AND status='UNSET'`,[key,json(value)]);
    }
    await db.query(`UPDATE config_parameters SET value=value||'"studio_login"'::jsonb
      WHERE key='approvals.enabled_methods' AND status='TEST_VALUE' AND NOT value @> '["studio_login"]'::jsonb`);
    await db.query(`INSERT INTO serviceable_pincodes(pincode,state,district,delivery_supported)
      VALUES ('370001','Gujarat','Kutch',true) ON CONFLICT DO NOTHING`);
    if (await one(db,`SELECT id FROM crafts WHERE slug='kutch-weaving'`)) return;
    const area = (await one<{id:string}>(db,`SELECT id FROM areas WHERE code='demo-kutch'`))!.id;
    const actor = admin!.id;
    const store = (await one<{id:string}>(db,`INSERT INTO store_points(name,area_id,address,active)
      VALUES ('Karigar demo store',$1,'Prototype address, Bhuj',true) RETURNING id`,[area]))!.id;
    const craft = (await one<{id:string}>(db,`INSERT INTO crafts(slug,name_en,name_hi,history_text,region_summary,status,authored_by)
      VALUES ('kutch-weaving','Kutch weaving','कच्छ की बुनाई','Explore the relationship between natural fibre, dye and handloom through the pieces in this collection.','Kutch, Gujarat','published',$1) RETURNING id`,[actor]))!.id;

    const makerIds = new Map<string,string>();
    for (const item of subjects) {
      let maker = makerIds.get(item.maker);
      if (!maker) {
        maker = (await one<{id:string}>(db,`INSERT INTO makers(display_name,area_id,story_status,selling_status,
          accepts_commissions,commission_open_limit,made_for_you_enabled,primary_language,created_by)
          VALUES ($1,$2,'confirmed','official_partner',true,3,true,'hi',$3) RETURNING id`,[item.maker,area,actor]))!.id;
        makerIds.set(item.maker,maker);
        await db.query(`INSERT INTO maker_private(maker_id,phone_e164) VALUES ($1,'+919222222222')`,[maker]);
        await db.query(`INSERT INTO maker_preferences(maker_id) VALUES ($1)`,[maker]);
        for (const kind of ['maker_story','maker_selling']) {
          await db.query(`INSERT INTO approvals(subject_type,subject_id,party,actor_type,maker_id,method,language,statement_text,is_simulated)
            VALUES ($1,$2,'maker','maker',$2,'otp_simulated','hi','Prototype fixture approval',true)`,[kind,maker]);
        }
      }
      const isStore = item.kind==='store_held';
      const piece = (await one<{id:string}>(db,`INSERT INTO pieces(maker_id,kind,title,title_language,custody,store_point_id,inventory_state)
        VALUES ($1,$2,$3,'en',$4,$5,$6) RETURNING id`,[maker,item.kind==='made_for_you'?'design':'exact_piece',item.title,isStore?'karigar_store':'maker',isStore?store:null,isStore?'received':'not_received']))!.id;
      const image = await media(db,piece,item.image,actor);
      await db.query('INSERT INTO piece_media(piece_id,media_id,position,represents) VALUES ($1,$2,0,$3)',[piece,image,item.kind==='made_for_you'?'example':'exact_piece']);
      if (isStore) {
        const event = (await one<{id:string}>(db,`INSERT INTO custody_events(piece_id,kind,actor_id,actor_role,store_point_id,condition,is_simulated)
          VALUES ($1,'received_into_custody',$2,'admin',$3,'ok',true) RETURNING id`,[piece,actor,store]))!.id;
        await db.query(`INSERT INTO evidence_files(custody_event_id,media_id,uploaded_by,kind) VALUES ($1,$2,$3,'condition_photo')`,[event,image,actor]);
      }
      const listing = (await one<{id:string}>(db,`INSERT INTO listings(piece_id,maker_id,listing_type) VALUES ($1,$2,$3) RETURNING id`,[piece,maker,item.kind]))!.id;
      const optionSet = item.kind==='made_for_you' ? randomUUID() : null;
      const custody = isStore?'At a Karigar store':item.kind==='maker_held'?'With the artisan':'Made for you after the maker accepts';
      const terms = (await one<{id:string}>(db,`INSERT INTO listing_terms_versions(listing_id,version_no,title,body_language,description,price_paise,
        maker_payout_paise,fee_lines,packing_by,availability_model,custody_statement,policy_text_version,option_set_id,created_by,making_estimate_days_min)
        VALUES ($1,1,$2,'en',$3,$4,$5,'[]','maker',$6,$7,'prototype-v1',$8,$9,14) RETURNING id`,
        [listing,item.title,item.description,item.price,item.payout,item.kind==='made_for_you'?'made_to_order':'exact_piece',custody,optionSet,actor]))!.id;
      if (optionSet) {
        const group = (await one<{id:string}>(db,`INSERT INTO option_groups(set_id,listing_terms_version_id,code,label_en,label_hi,position)
          VALUES ($1,$2,'palette','Dye palette','रंगों का चयन',1) RETURNING id`,[optionSet,terms]))!.id;
        await db.query(`INSERT INTO option_values(group_id,code,label_en,label_hi,price_delta_paise,maker_payout_delta_paise,sort)
          VALUES ($1,'indigo','Indigo','नील',0,0,1),($1,'madder','Madder red','मजीठ लाल',25000,20000,2)`,[group]);
      }
      await db.query(`INSERT INTO approvals(subject_type,subject_id,party,actor_type,maker_id,method,language,statement_text,is_simulated)
        VALUES ('listing_terms',$1,'maker','maker',$2,'otp_simulated','hi','Prototype fixture approval',true)`,[terms,maker]);
      await db.query(`UPDATE listings SET status='published',live_terms_version_id=$2,published_at=now() WHERE id=$1`,[listing,terms]);
    }
    const story = (await one<{id:string}>(db,`INSERT INTO posts(contributor_id,title,body,language_code,craft_id,maker_credit_name,linked_maker_id,
      approx_place,area_id,took_photos,status,trust_label,published_at) VALUES
      ($1,'The quiet rhythm of the pit loom','At the loom, each pass of the shuttle adds a line to the cloth. The dyed yarn, the treadles and the maker’s hands all shape the finished weave.','en',$2,'Meera Vankar',$3,
      'Kutch, Gujarat',$4,false,'published','maker_confirmed',now()) RETURNING id`,[actor,craft,makerIds.get('Meera Vankar'),area]))!.id;
    const photo = await media(db,story,'hero-kutch-pit-loom-16x9.jpg',actor);
    await db.query(`INSERT INTO post_media(post_id,media_id,position,taken_by_contributor) VALUES ($1,$2,0,false)`,[story,photo]);
    await db.query(`INSERT INTO posts(contributor_id,title,body,language_code,craft_id,approx_place,area_id,took_photos,status,published_at)
      VALUES ($1,'A note on natural dyes','The yarns on the drying line show the range of colour that can come from a small batch of dye. This field note was shared by a community contributor.','en',$2,'Kutch, Gujarat',$3,false,'published',now())`,[actor,craft,area]);
  });
  await transaction(async db => {
    const craft = await one<{id:string}>(db, `SELECT id FROM crafts WHERE slug='kutch-weaving' AND status='published'`);
    const area = await one<{id:string}>(db, `SELECT id FROM areas WHERE code='demo-kutch'`);
    if (!craft || !area) return;
    const stories = [
      {title:'A weave made for warm days',body:'This demo field note looks at an open weave: the way its small spaces let light through and give the cloth an easy drape.',image:'piece-kala-cotton-shawl-3x4.jpg'},
      {title:'Choosing a natural dye palette',body:'A row of yarn samples makes colour easier to compare, from soft earth tones to deeper indigo and madder shades.',image:'swatch-natural-dyes-yarns-4x3.jpg'},
      {title:'Following the shuttle',body:'A pass of the shuttle carries the weft across the loom. Repeating that movement builds a quiet rhythm into the cloth.',image:'hero-kutch-pit-loom-16x9.jpg'},
      {title:'Small details in a handwoven edge',body:'The edge of a woven piece shows where each line of thread meets the next. This note invites a closer look at those small changes in texture.',image:'piece-kala-cotton-shawl-3x4.jpg'},
    ];
    for (const story of stories) await seedCommunityStory(db,admin!.id,craft.id,area.id,story);
  });
  // Dedicated sample identities never replace an existing person's credentials.
  await transaction(async db => {
    await db.query('SELECT pg_advisory_xact_lock(13001993)');
    const area=await one<{id:string}>(db,`SELECT id FROM areas WHERE code='demo-kutch' AND in_pilot`);
    if(!area)return;
    const created=await one<{id:string}>(db,`INSERT INTO users(email,password_hash,display_name,phone_e164,preferred_language,email_verified_at,user_kind)
      VALUES ('coordinator@karigar.local',$1,'Demo Coordinator','+919111111112','en',now(),'staff')
      ON CONFLICT(email) DO NOTHING RETURNING id`,[hash]);
    if(created) {
      await db.query(`INSERT INTO staff_profiles(user_id,staff_role,must_change_password,is_seed,created_by)
        VALUES ($1,'coordinator',false,true,$2)`,[created.id,admin!.id]);
      await db.query(`INSERT INTO staff_areas(user_id,area_id) VALUES ($1,$2)`,[created.id,area.id]);
      await db.query(`INSERT INTO user_permissions(user_id,permission_code,granted_by) SELECT $1,code,$2 FROM permissions
        WHERE code=ANY($3)`,[created.id,admin!.id,['cases.manage','maker.onboard','maker.view_private','custody.record','claims.verify','outreach.manage']]);
    }
    for(const [title,login] of [['Kala cotton shawl','demo-meera'],['Channapatna nesting canisters','demo-lakshmi']] as const) {
      const maker=await one<{id:string}>(db,`SELECT m.id FROM makers m JOIN pieces p ON p.maker_id=m.id
        JOIN listings l ON l.piece_id=p.id JOIN listing_terms_versions t ON t.id=l.live_terms_version_id
        WHERE t.title=$1 AND m.area_id=$2 AND m.created_by=$3 LIMIT 1`,[title,area.id,admin!.id]);
      if(maker)await db.query(`INSERT INTO maker_credentials(maker_id,login_identifier,password_hash,enabled,invited_by,invited_at,activated_at)
        VALUES ($1,$2,$3,true,$4,now(),now()) ON CONFLICT DO NOTHING`,[maker.id,login,hash,admin!.id]);
    }
  });
  console.log('Demo accounts',adminEmail,buyerEmail);
}
