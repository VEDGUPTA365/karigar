import { Body,Controller,Get,Param,Post,Req } from '@nestjs/common';
import type { Request } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { type DB,one,pool,transaction } from '../common/db';
import { conflict,invalid,missing,parse } from '../common/http';
import { audit,idempotent,requireConfig,uuid } from '../common/policy';
import { staff } from '../iam/auth';
import { makerForStaff } from '../makers/staff';
import { studioActor } from '../makers/studio';

const text=z.string().trim().min(1).max(300);
const code=z.string().regex(/^[a-z][a-z0-9_-]{0,40}$/);
const price=z.number().int().nonnegative().max(100_000_000);
const options=z.object({
  groups:z.array(z.object({code,label_en:text,label_hi:text.optional(),required:z.boolean().default(true),
    values:z.array(z.object({code,label_en:text,label_hi:text.optional(),price_delta_paise:z.number().int().safe().default(0),
      making_days_delta:z.number().int().min(-365).max(365).default(0),maker_payout_delta_paise:z.number().int().safe().default(0)}).strict()).min(1).max(24),
  }).strict()).min(1).max(8),
  rules:z.array(z.object({type:z.enum(['requires','incompatible']),from_group:code,from_value:code,to_group:code,to_value:code,message:text.optional()}).strict()).max(40).default([]),
}).strict();
const listingDraft=z.object({
  listing_type:z.enum(['store_held','maker_held','made_for_you','commission']),title:text,language:z.enum(['en','hi']),
  description:z.string().trim().min(10).max(4000),price_paise:price,maker_payout_paise:price,
  packing_by:z.enum(['maker','karigar']),policy_text_version:text,store_point_id:uuid.optional(),
  materials_text:text.optional(),dimensions_text:text.optional(),making_days:z.number().int().positive().max(1000).optional(),
  options:options.optional(),
}).strict().refine(input=>input.maker_payout_paise<=input.price_paise,'The maker payout cannot exceed the piece price.')
  .refine(input=>input.listing_type==='commission'||input.price_paise>0,'Enter a nonzero sale price.')
  .refine(input=>(input.listing_type==='store_held')===!!input.store_point_id,'Provide a store only for store-held pieces.')
  .refine(input=>!input.options||input.listing_type==='made_for_you','Only made-for-you designs can have option sets.');

type Draft=z.infer<typeof listingDraft>;
async function draft(db:DB,data:Draft,input:{maker:string;creator:string;req:Request;actor:'staff'|'maker_token';listingId?:string}) {
  const store=data.listing_type==='store_held';
  if(store) {
    await requireConfig(db,['stores.points','inventory.acceptance_rules'],input.req);
    const point=await one(db,`SELECT s.id FROM store_points s JOIN makers m ON m.id=$2 AND m.area_id=s.area_id WHERE s.id=$1 AND s.active`,
      [data.store_point_id,input.maker]);
    if(!point)throw missing();
  }
  const design=data.listing_type==='made_for_you'||data.listing_type==='commission';
  let listing=input.listingId,piece:string;
  if(listing) {
    const current=await one<{piece_id:string;listing_type:string;status:string;version:number}>(db,
      'SELECT piece_id,listing_type,status,version FROM listings WHERE id=$1 AND maker_id=$2 FOR UPDATE',[listing,input.maker]);
    if(!current)throw missing();
    if(data.listing_type!==current.listing_type||['sold','withdrawn'].includes(current.status))throw conflict('This listing type or status cannot be edited.');
    if(input.req.get('If-Match')&&Number(input.req.get('If-Match'))!==current.version)throw conflict('The listing has changed. Refresh the draft first.');
    piece=current.piece_id;
  } else {
    piece=(await one<{id:string}>(db,`INSERT INTO pieces(maker_id,kind,title,title_language,materials_text,dimensions_text,custody,store_point_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[input.maker,design?'design':'exact_piece',data.title,data.language,data.materials_text??null,
      data.dimensions_text??null,store?'karigar_store':'maker',data.store_point_id??null]))!.id;
    listing=(await one<{id:string}>(db,`INSERT INTO listings(piece_id,maker_id,listing_type) VALUES ($1,$2,$3) RETURNING id`,[piece,input.maker,data.listing_type]))!.id;
  }
  const custody={store_held:'At a Karigar store',maker_held:'With the artisan',made_for_you:'Made for you after the maker accepts',commission:'Bespoke commission'}[data.listing_type];
  const set=data.options?randomUUID():null;
  const terms=(await one<{id:string;version_no:number}>(db,`INSERT INTO listing_terms_versions(listing_id,version_no,title,body_language,description,
    price_paise,maker_payout_paise,fee_lines,packing_by,availability_model,custody_statement,policy_text_version,
    option_set_id,created_by,making_estimate_days_min)
    SELECT $1,coalesce(max(version_no),0)+1,$2,$3,$4,$5,$6,'[]',$7,$8,$9,$10,$11,$12,$13
    FROM listing_terms_versions WHERE listing_id=$1 RETURNING id,version_no`,[listing,data.title,data.language,data.description,data.price_paise,
    data.maker_payout_paise,data.packing_by,design?'made_to_order':'exact_piece',custody,data.policy_text_version,set,input.creator,data.making_days??null]))!;
  if(set && data.options) {
    const valueIds=new Map<string,string>();
    for(const [index,group] of data.options.groups.entries()) {
      const ref=(await one<{id:string}>(db,`INSERT INTO option_groups(set_id,listing_terms_version_id,code,label_en,label_hi,required,position)
        VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,[set,terms.id,group.code,group.label_en,group.label_hi??null,group.required,index]))!.id;
      for(const [sort,v] of group.values.entries()) {
        const value=(await one<{id:string}>(db,`INSERT INTO option_values(group_id,code,label_en,label_hi,price_delta_paise,making_days_delta,maker_payout_delta_paise,sort)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,[ref,v.code,v.label_en,v.label_hi??null,v.price_delta_paise,v.making_days_delta,v.maker_payout_delta_paise,sort]))!.id;
        valueIds.set(group.code+'.'+v.code,value);
      }
    }
    for(const rule of data.options.rules) {
      const a=valueIds.get(rule.from_group+'.'+rule.from_value),b=valueIds.get(rule.to_group+'.'+rule.to_value);
      if(!a||!b||a===b)throw invalid('Every option rule needs two distinct values in the option set.');
      await db.query(`INSERT INTO option_rules(set_id,rule_type,value_a_id,value_b_id,message_en) VALUES ($1,$2,$3,$4,$5)`,[set,rule.type,a,b,rule.message??null]);
    }
  }
  await db.query(`UPDATE listings SET pending_terms_version_id=$2,status=CASE WHEN status='published' THEN status ELSE 'awaiting_maker_approval' END WHERE id=$1`,
    [listing,terms.id]);
  await audit(db,{actor:input.actor,actorId:input.creator,action:'listing.draft_terms',entity:'listing',id:listing,req:input.req,
    after:{version:terms.version_no}});
  return {listing_id:listing,piece_id:piece,terms_id:terms.id,version_no:terms.version_no};
}

async function list(db:DB,maker:string) {
  const items=(await db.query(`SELECT l.id,l.piece_id,l.listing_type,l.status,l.version,t.id AS terms_id,t.title,t.version_no,t.price_paise::float8,
    t.maker_payout_paise::float8,t.description,t.body_language AS language,t.packing_by,t.policy_text_version,
    t.making_estimate_days_min AS making_days,p.materials_text,p.dimensions_text,p.store_point_id,
    l.pending_terms_version_id IS NOT NULL AS has_pending_version,
    active_maker_approval('listing_terms',t.id,t.version_no,l.maker_id) AS maker_approved
    FROM listings l JOIN pieces p ON p.id=l.piece_id LEFT JOIN listing_terms_versions t ON t.id=coalesce(l.pending_terms_version_id,l.live_terms_version_id)
    WHERE l.maker_id=$1 ORDER BY l.created_at DESC`,[maker])).rows;
  for(const item of items) {
    const groups=(await db.query(`SELECT g.code,g.label_en,g.label_hi,g.required,
      (SELECT jsonb_agg(jsonb_build_object('code',v.code,'label_en',v.label_en,'price_delta_paise',v.price_delta_paise,
        'maker_payout_delta_paise',v.maker_payout_delta_paise,'making_days_delta',v.making_days_delta) ORDER BY v.sort)
       FROM option_values v WHERE v.group_id=g.id) AS values FROM option_groups g WHERE g.listing_terms_version_id=$1 ORDER BY g.position`,[item.terms_id])).rows;
    const rules=(await db.query(`SELECT r.rule_type AS type,ga.code AS from_group,a.code AS from_value,gb.code AS to_group,b.code AS to_value,r.message_en AS message
      FROM option_rules r JOIN option_values a ON a.id=r.value_a_id JOIN option_groups ga ON ga.id=a.group_id
      JOIN option_values b ON b.id=r.value_b_id JOIN option_groups gb ON gb.id=b.group_id WHERE ga.listing_terms_version_id=$1`,[item.terms_id])).rows;
    item.options=groups.length?{groups,rules:rules.map(r=>({...r,message:r.message??undefined}))}:undefined;
  }
  return {items};
}

@Controller('staff')
export class StaffCatalogueController {
  @Get('makers/:id/listings')
  async list(@Req() req:Request,@Param('id') raw:string) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw);
    await makerForStaff(pool,actor,id);
    return list(pool,id);
  }
  @Post('makers/:id/listings')
  async create(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw),data=parse(listingDraft,input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      await makerForStaff(db,actor,id);
      return draft(db,data,{maker:id,creator:actor.id,req,actor:'staff'});
    }));
  }
  @Post('makers/:id/listings/:listing/versions')
  async revise(@Req() req:Request,@Param('id') raw:string,@Param('listing') listingRaw:string,@Body() input:unknown) {
    const actor=await staff(req,'maker.onboard'),id=parse(uuid,raw),listing=parse(uuid,listingRaw),data=parse(listingDraft,input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      await makerForStaff(db,actor,id);
      return draft(db,data,{maker:id,creator:actor.id,req,actor:'staff',listingId:listing});
    }));
  }
  @Post('listings/:id/review')
  async publish(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await staff(req,'catalogue.publish'),id=parse(uuid,raw);
    const data=parse(z.object({decision:z.enum(['publish','pause']),reason:z.string().trim().min(4).max(500)}).strict(),input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const listing=await one<{id:string;status:string;maker_id:string;pending_terms_version_id:string|null;live_terms_version_id:string|null;
        listing_type:string;version:number}>(db,`SELECT id,status,maker_id,listing_type,pending_terms_version_id,live_terms_version_id,version
        FROM listings WHERE id=$1 FOR UPDATE`,[id]);
      if(!listing)throw missing();
      await makerForStaff(db,actor,listing.maker_id);
      if(req.get('If-Match')&&Number(req.get('If-Match'))!==listing.version)throw conflict('The listing changed before review.');
      if(['sold','withdrawn'].includes(listing.status))throw conflict('This listing cannot be reviewed in its current state.');
      if(data.decision==='publish') {
        if(listing.listing_type==='store_held')await requireConfig(db,['stores.points','inventory.acceptance_rules'],req);
        const terms=listing.pending_terms_version_id??listing.live_terms_version_id;
        if(!terms)throw conflict('Draft a terms version before publishing.');
        const approval=await one(db,`SELECT id FROM listing_terms_versions WHERE id=$1 AND active_maker_approval('listing_terms',id,version_no,$2)`,[terms,listing.maker_id]);
        if(!approval)throw conflict('The maker has not approved the exact terms version.');
        await db.query(`UPDATE listings SET status='published',live_terms_version_id=$2,pending_terms_version_id=NULL,published_at=now() WHERE id=$1`,[id,terms]);
        await db.query(`UPDATE media_assets SET visibility='public' WHERE id IN (SELECT pm.media_id FROM piece_media pm JOIN listings l ON l.piece_id=pm.piece_id WHERE l.id=$1)`,[id]);
      } else {
        if(listing.status!=='published')throw conflict('Only published listings can be paused.');
        await db.query(`UPDATE listings SET status='paused' WHERE id=$1`,[id]);
      }
      await audit(db,{actor:'staff',actorId:actor.id,action:'listing.'+data.decision,entity:'listing',id,reason:data.reason,req});
      return {status:data.decision==='publish'?'published':'paused'};
    }));
  }
}

@Controller('studio')
export class StudioCatalogueController {
  @Get('listings')
  async list(@Req() req:Request) {
    const actor=await studioActor(req);
    return list(pool,actor.id);
  }
  @Post('listings')
  async create(@Req() req:Request,@Body() input:unknown) {
    const actor=await studioActor(req),data=parse(listingDraft,input);
    if(data.listing_type==='store_held')throw conflict('Coordinate store custody with Karigar before drafting a store-held listing.');
    return transaction(db=>idempotent(db,req,'studio:'+actor.id,async()=>{
      const maker=(await one<{created_by:string}>(db,'SELECT created_by FROM makers WHERE id=$1',[actor.id]))!;
      return draft(db,data,{maker:actor.id,creator:maker.created_by,req,actor:'maker_token'});
    }));
  }
  @Post('listings/:id/versions')
  async revise(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await studioActor(req),listing=parse(uuid,raw),data=parse(listingDraft,input);
    if(data.listing_type==='store_held')throw conflict('Coordinate changes to store-held terms with Karigar.');
    return transaction(db=>idempotent(db,req,'studio:'+actor.id,async()=>{
      const maker=(await one<{created_by:string}>(db,'SELECT created_by FROM makers WHERE id=$1',[actor.id]))!;
      return draft(db,data,{maker:actor.id,creator:maker.created_by,req,actor:'maker_token',listingId:listing});
    }));
  }
}
