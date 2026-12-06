import { Controller,Get,Param,Query,Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { listingTypes,pincode,type ListingCard,type StoryCard } from '@karigar/shared';
import { one,orm,pool } from '../common/db';
import { makerPublic } from '../common/schema/schema';
import { missing,parse } from '../common/http';
import { uuid } from '../common/policy';

const filters=z.object({
  q:z.string().trim().max(120).optional(),type:z.enum(listingTypes).optional(),maker:z.uuid().optional(),craft:z.string().max(80).optional(),
  region:z.string().max(100).optional(),limit:z.coerce.number().int().min(1).max(100).default(20),lang:z.enum(['hi','en']).default('en'),
  cursor:z.uuid().optional(),price_min:z.coerce.number().int().nonnegative().optional(),price_max:z.coerce.number().int().nonnegative().optional(),
});
async function listings(input:unknown,listingId?:string) {
  const f=parse(filters,input);
  return (await pool.query<ListingCard>(`
    SELECT l.id,l.title,l.description,l.listing_type,l.price_paise::float8,l.maker_name,l.region,l.image_url,l.display_state,l.custody_statement,
    CASE WHEN $10::uuid IS NOT NULL AND l.listing_type='made_for_you' THEN
      (SELECT jsonb_agg(jsonb_build_object('code',g.code,'label',CASE WHEN $11='hi' THEN coalesce(g.label_hi,g.label_en) ELSE g.label_en END,
       'required',g.required,'values',(SELECT coalesce(jsonb_agg(jsonb_build_object('code',v.code,'label',CASE WHEN $11='hi' THEN coalesce(v.label_hi,v.label_en) ELSE v.label_en END,
       'price_delta_paise',v.price_delta_paise) ORDER BY v.sort,v.code),'[]'::jsonb) FROM option_values v WHERE v.group_id=g.id AND v.active)) ORDER BY g.position)
       FROM option_groups g WHERE g.listing_terms_version_id=l.terms_id) ELSE NULL END AS options
    FROM listing_public l WHERE ($1::text IS NULL OR l.title ILIKE '%'||$1||'%' OR l.description ILIKE '%'||$1||'%' OR l.maker_name ILIKE '%'||$1||'%'
      OR to_tsvector('simple',l.title || ' ' || l.description) @@ plainto_tsquery('simple',$1)
      OR EXISTS(SELECT 1 FROM search_synonyms syn WHERE lower(syn.term)=lower($1) AND l.title ILIKE '%'||syn.equivalent||'%')
      OR similarity(l.title,$1)>0.22)
      AND ($2::text IS NULL OR l.listing_type=$2) AND ($3::uuid IS NULL OR l.maker_id=$3)
      AND ($4::text IS NULL OR EXISTS(SELECT 1 FROM listing_taxonomy lt JOIN taxonomy_terms t ON t.id=lt.term_id WHERE lt.listing_id=l.id AND t.kind='craft' AND t.slug=$4))
      AND ($5::text IS NULL OR l.region ILIKE $5) AND ($6::uuid IS NULL OR l.id>$6)
      AND ($7::bigint IS NULL OR l.price_paise >=$7) AND ($8::bigint IS NULL OR l.price_paise <=$8)
      AND ($10::uuid IS NULL OR l.id=$10)
    ORDER BY l.id LIMIT $9`,[f.q ?? null,f.type ?? null,f.maker ?? null,f.craft ?? null,f.region ?? null,
      f.cursor ?? null,f.price_min ?? null,f.price_max ?? null,f.limit+1,listingId ?? null,f.lang])).rows;
}
async function stories(input:unknown,id?:string) {
  const f=parse(filters,input);
  return (await pool.query<StoryCard & {language_code:string;linked_maker_id:string|null;translation_origin:string|null;is_simulated:boolean}>(`
    SELECT p.id,coalesce(title.text,p.title) AS title,coalesce(body.text,p.body) AS body,
      CASE WHEN body.text IS NOT NULL THEN $6 ELSE p.language_code END AS language_code,
      p.maker_credit_name,p.approx_place,p.trust_label,p.image_url,p.linked_maker_id,
      coalesce(body.origin,title.origin) AS translation_origin,coalesce(body.is_simulated,false) OR coalesce(title.is_simulated,false) AS is_simulated
    FROM post_public p LEFT JOIN crafts c ON c.id=p.craft_id
    LEFT JOIN LATERAL (SELECT x.text,x.origin,x.is_simulated FROM content_translations x WHERE x.entity_type='post' AND x.entity_id=p.id
      AND x.field='body' AND x.language_code=$6 AND $6<>p.language_code
      AND EXISTS(SELECT 1 FROM config_parameters WHERE key='content.alternate_language_versions' AND value='true' AND status<>'UNSET')
      AND (x.origin='human' OR EXISTS(SELECT 1 FROM config_parameters WHERE key='content.machine_translation_public' AND value='true' AND status<>'UNSET'))
      AND NOT x.is_simulated ORDER BY x.origin LIMIT 1) body ON true
    LEFT JOIN LATERAL (SELECT x.text,x.origin,x.is_simulated FROM content_translations x WHERE x.entity_type='post' AND x.entity_id=p.id
      AND x.field='title' AND x.language_code=$6 AND x.origin=body.origin AND NOT x.is_simulated LIMIT 1) title ON true
    WHERE ($1::text IS NULL OR p.title ILIKE '%'||$1||'%' OR p.body ILIKE '%'||$1||'%')
      AND ($2::uuid IS NULL OR p.id>$2) AND ($3::uuid IS NULL OR p.id=$3)
      AND ($4::text IS NULL OR c.slug=$4)
    ORDER BY p.id LIMIT $5`,[f.q || null,f.cursor ?? null,id ?? null,f.craft ?? null,f.limit+1,f.lang])).rows;
}

@Controller()
export class PublicController {
  private page<T extends {id:string}>(req:Request,query:unknown,items:T[]) {
    const {limit}=parse(filters,query);
    if (items.length>limit && req.res) req.res.locals.meta={nextCursor:items[limit-1].id};
    return {items:items.slice(0,limit)};
  }
  @Get('public/listings')
  async browse(@Req() req:Request,@Query() query:unknown) {return this.page(req,query,await listings(query));}
  @Get('public/listings/:id')
  async listing(@Param('id') raw:string,@Query() query:unknown) {
    const [item]=await listings(query,parse(uuid,raw));
    if (!item) throw missing();
    return {listing:item,allowedActions:item.display_state==='available'?['view_offer']:[]};
  }
  @Get(['public/stories','posts'])
  async stories(@Req() req:Request,@Query() query:unknown) {return this.page(req,query,await stories(query));}
  @Get(['public/stories/:id','posts/:id'])
  async story(@Param('id') raw:string,@Query() query:unknown) {
    const [item]=await stories(query,parse(uuid,raw));
    if (!item) throw missing();
    const related=item.linked_maker_id && item.trust_label==='maker_confirmed' ? await listings({maker:item.linked_maker_id,limit:4}) : [];
    const {rows:comments}=await pool.query(`SELECT c.id,c.body,c.created_at,u.display_name FROM post_comments c LEFT JOIN users u ON u.id=c.author_id
      WHERE c.post_id=$1 AND c.status='visible' ORDER BY c.created_at DESC LIMIT 30`,[item.id]);
    return {story:item,related_listings:related.slice(0,4),comments,non_commercial_notice:item.trust_label==='community_story'};
  }
  @Get('public/crafts')
  async crafts() {
    return {items:(await pool.query(`SELECT id,slug,name_en,name_hi,region_summary FROM crafts WHERE status='published' ORDER BY name_en`)).rows};
  }
  @Get('public/crafts/:slug')
  async craft(@Param('slug') raw:string) {
    const slug=parse(z.string().regex(/^[a-z0-9-]{1,100}$/),raw);
    const craft=await one(pool,`SELECT id,slug,name_en,name_hi,history_text,region_summary FROM crafts WHERE slug=$1 AND status='published'`,[slug]);
    if (!craft) throw missing();
    const {rows:sources}=await pool.query('SELECT source_title,source_url,citation FROM craft_sources WHERE craft_id=$1',[craft.id]);
    return {craft,sources,stories:await stories({craft:slug})};
  }
  @Get('public/makers')
  async makers() {
    return {items:await orm.select({id:makerPublic.id,display_name:makerPublic.displayName,maker_kind:makerPublic.makerKind,
      region:makerPublic.region,story_status:makerPublic.storyStatus,selling_status:makerPublic.sellingStatus,
      accepts_commissions:makerPublic.acceptsCommissions}).from(makerPublic).orderBy(makerPublic.displayName)};
  }
  @Get('public/makers/:id')
  async maker(@Param('id') raw:string) {
    const id=parse(uuid,raw);
    const maker=await one(pool,`SELECT p.*,m.biography,m.techniques FROM maker_public p JOIN makers m ON m.id=p.id WHERE p.id=$1`,[id]);
    if (!maker) throw missing();
    return {maker,listings:await listings({maker:id})};
  }
  @Get('public/search')
  async search(@Query() query:unknown) {
    const f=parse(filters,query);
    const [products,articles,makers]=await Promise.all([
      listings(f),stories(f),pool.query(`SELECT id,display_name,region FROM maker_public WHERE ($1::text IS NULL OR
        display_name ILIKE '%'||$1||'%' OR similarity(display_name,$1)>0.24) ORDER BY display_name LIMIT $2`,[f.q||null,f.limit]),
    ]);
    return {listings:products.slice(0,f.limit),stories:articles.slice(0,f.limit),makers:makers.rows};
  }
  @Get('public/pincode/:pin')
  async shipping(@Param('pin') raw:string) {
    const pin=parse(pincode,raw);
    const entry=await one(pool,`SELECT pincode FROM serviceable_pincodes WHERE pincode=$1 AND delivery_supported`,[pin]);
    return {serviceable:!!entry};
  }
  @Get('public/policies')
  policies() {
    return {policies:[
      {id:'community',title:'Stories and community contributions',text:'Community stories describe craft and attribution. They carry no inventory or price.'},
      {id:'availability',title:'Availability and payment',text:'A maker-held piece can be paid for only after the maker confirms availability. Made-for-you work begins after acceptance and payment.'},
      {id:'simulation',title:'Prototype transactions',text:'Simulated calls, messages and payments are clearly labelled.'},
    ]};
  }
}
