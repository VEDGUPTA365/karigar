import { Body,Controller,Get,HttpCode,Param,Post,Req,Res,UploadedFile,UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request,Response } from 'express';
import { z } from 'zod';
import { type DB,one,pool,transaction } from '../common/db';
import { conflict,missing,parse } from '../common/http';
import { audit,emit,idempotent,requireConfig,uuid } from '../common/policy';
import { type ImageUpload,prepareImage,recordImage,uploadLimits } from '../common/media';
import { randomToken,sha256 } from '../common/security';
import { buyer } from '../iam/auth';
import { makerAccess } from '../makers/tokens';
import { storagePort } from '../comms/ports';
import { buyerCommission } from './controller';

async function imageList(db:DB,id:string) {
  const {rows}=await db.query<{media_id:string;visually_essential:boolean;note:string}>(`SELECT i.media_id,i.visually_essential,i.note
    FROM brief_images i JOIN commission_briefs b ON b.id=i.brief_id WHERE b.commission_id=$1
    AND b.brief_version=(SELECT max(brief_version) FROM commission_briefs WHERE commission_id=$1) ORDER BY i.position`,[id]);
  return rows;
}
async function imageKey(db:DB,id:string,media:string) {
  const file=await one<{storage_key:string;mime:string}>(db,`
    SELECT m.storage_key,m.mime FROM brief_images i JOIN commission_briefs b ON b.id=i.brief_id JOIN media_assets m ON m.id=i.media_id
    WHERE b.commission_id=$1 AND i.media_id=$2 AND m.owner_type='commission' AND m.owner_id=$1 AND m.visibility='private'`,[id,media]);
  if(!file)throw missing();
  return file;
}
export async function issueImageLink(db:DB,commission:{id:string;maker_id:string;maker_language:string}) {
  if(!(await imageList(db,commission.id)).length)return;
  const cfg=await requireConfig(db,['tokens.request_ttl_h']);
  const raw=randomToken();
  const token=(await one<{id:string}>(db,`INSERT INTO maker_tokens(tier,token_hash,maker_id,purpose,subject_type,subject_id,issued_by_type,expires_at)
    VALUES (1,$1,$2,'image_page','commission',$3,'system',now()+$4*interval '1 hour') RETURNING id`,[sha256(raw),commission.maker_id,commission.id,cfg['tokens.request_ttl_h']]))!;
  const link=(process.env.PUBLIC_WEB_ORIGIN??'http://localhost:3000')+'/m/images/'+raw;
  const message=await one<{id:string}>(db,`INSERT INTO messages(channel,recipient_type,recipient_id,to_address,template_ref,language,body_rendered,
    subject_type,subject_id,provider,is_simulated) SELECT 'sms','maker',$1,phone_e164,'commission.image_page.v1',$2,$3,'commission',$4,'simulated',true
    FROM maker_private WHERE maker_id=$1 AND phone_e164 IS NOT NULL RETURNING id`,[commission.maker_id,commission.maker_language,link,commission.id]);
  if(!message)throw conflict('A maker contact is required for the private reference link.');
  await db.query('UPDATE maker_tokens SET delivery_message_id=$2 WHERE id=$1',[token.id,message.id]);
  await emit(db,'comms.send_message','message',message.id);
}

@Controller()
export class CommissionImagesController {
  @Get('commissions/:id/images')
  async list(@Req() req:Request,@Param('id') raw:string) {
    const actor=await buyer(req),id=parse(uuid,raw);
    await buyerCommission(pool,id,actor.id);
    return {items:await imageList(pool,id)};
  }
  @Post('commissions/:id/images')
  @UseInterceptors(FileInterceptor('file',{limits:uploadLimits}))
  async upload(@Req() req:Request,@Param('id') raw:string,@UploadedFile() file:ImageUpload|undefined,@Body() body:unknown) {
    const actor=await buyer(req),id=parse(uuid,raw);
    const input=parse(z.object({visually_essential:z.enum(['true','false']).default('false'),
      note:z.string().trim().max(400).default(''),role:z.enum(['shape_only','colour_inspiration','material','general']).default('general')}).strict(),body);
    const c=await buyerCommission(pool,id,actor.id);
    if(c.status!=='draft')throw conflict('The confirmed brief is locked.');
    const prepared=await prepareImage(file);
    return transaction(async db=>{
      const locked=await buyerCommission(db,id,actor.id,true);
      if(locked.status!=='draft')throw conflict('The confirmed brief is locked.');
      const brief=await one<{id:string}>(db,'SELECT id FROM commission_briefs WHERE commission_id=$1 ORDER BY brief_version DESC LIMIT 1',[id]);
      if(!brief)throw missing();
      const position=(await one<{n:number}>(db,'SELECT count(*)::int AS n FROM brief_images WHERE brief_id=$1',[brief.id]))!.n;
      if(position>=8)throw conflict('A brief can contain up to eight images.');
      const media_id=await recordImage(db,prepared,{type:'commission',id,uploadedBy:actor.id,role:'user'});
      await db.query(`INSERT INTO brief_images(brief_id,media_id,note,role,visually_essential,position) VALUES ($1,$2,$3,$4,$5,$6)`,
        [brief.id,media_id,input.note,input.role,input.visually_essential==='true',position]);
      await audit(db,{actor:'user',actorId:actor.id,action:'commission.image_upload',entity:'commission',id,req});
      return {media_id,visually_essential:input.visually_essential==='true'};
    });
  }
  @Get('commissions/:id/images/:media')
  async buyer(@Req() req:Request,@Res() res:Response,@Param('id') raw:string,@Param('media') image:string) {
    const actor=await buyer(req),id=parse(uuid,raw),media=parse(uuid,image);
    await buyerCommission(pool,id,actor.id);
    await sendImage(res,id,media);
  }
  @Get('m/images/:token')
  async maker(@Req() req:Request,@Param('token') raw:string) {
    const token=await makerAccess(req,raw,[1]);
    if(token.purpose!=='image_page'||!token.subject_id)throw missing();
    const found=await pool.query(`UPDATE commissions SET image_page_viewed_at=coalesce(image_page_viewed_at,now()) WHERE id=$1 AND maker_id=$2`,[token.subject_id,token.maker_id]);
    if(!found.rowCount)throw missing();
    return {items:await imageList(pool,token.subject_id),is_simulated:true,language:token.language};
  }
  @Get('m/images/:token/file/:media')
  async makerAsset(@Req() req:Request,@Res() res:Response,@Param('token') raw:string,@Param('media') image:string) {
    const token=await makerAccess(req,raw,[1]),media=parse(uuid,image);
    if(token.purpose!=='image_page'||!token.subject_id)throw missing();
    await sendImage(res,token.subject_id,media);
  }
  @Post('m/images/:token/confirm') @HttpCode(200)
  async confirm(@Req() req:Request,@Param('token') raw:string,@Body() input:unknown) {
    const token=await makerAccess(req,raw,[1]);
    parse(z.object({reviewed:z.literal(true)}).strict(),input);
    if(token.purpose!=='image_page'||!token.subject_id||token.delegation_id)throw missing();
    const id=token.subject_id;
    return transaction(db=>idempotent(db,req,'token:'+token.id,async()=>{
      const updated=await db.query(`UPDATE commissions SET references_reviewed_at=coalesce(references_reviewed_at,now()),
        references_reviewed_via=coalesce(references_reviewed_via,'image_page') WHERE id=$1 AND maker_id=$2 AND image_page_viewed_at IS NOT NULL`,[id,token.maker_id]);
      if(!updated.rowCount)throw conflict('Open the reference images before confirming.');
      await audit(db,{actor:'maker_token',actorId:token.id,action:'commission.references_reviewed',entity:'commission',id,req});
      return {reviewed:true};
    }));
  }
}
async function sendImage(res:Response,commission:string,image:string) {
  const media=await imageKey(pool,commission,image);
  const content=await storagePort.get(media.storage_key);
  res.type(media.mime).send(content);
}
