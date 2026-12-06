import { Body,Controller,Get,Param,Post,Put,Req,Res,UploadedFile,UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request,Response } from 'express';
import { z } from 'zod';
import { phone } from '@karigar/shared';
import { one,pool,transaction } from '../common/db';
import { conflict,missing,parse } from '../common/http';
import { audit,uuid } from '../common/policy';
import { type ImageUpload,prepareImage,recordImage,uploadLimits } from '../common/media';
import { session } from '../iam/auth';
import { storagePort } from '../comms/ports';

@Controller()
export class ContentWorkspaceController {
  @Get('public/media/:id')
  async media(@Res() res:Response,@Param('id') raw:string) {
    const id=parse(uuid,raw);
    const file=await one<{storage_key:string;mime:string}>(pool,`SELECT storage_key,mime FROM media_assets WHERE id=$1 AND visibility='public'`,[id]);
    if(!file||file.storage_key.startsWith('/photos/'))throw missing();
    res.type(file.mime).send(await storagePort.get(file.storage_key));
  }
  @Get('account/workspace')
  async account(@Req() req:Request) {
    const actor=(await session(req))!;
    return {profile:await one(pool,`SELECT display_name,phone_e164,preferred_language FROM users WHERE id=$1`,[actor.id]),
      notifications:(await pool.query(`SELECT id,kind,title,body,link,read_at,created_at FROM notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50`,[actor.id])).rows,
      posts:(await pool.query(`SELECT id,title,status,created_at FROM posts WHERE contributor_id=$1 ORDER BY created_at DESC LIMIT 50`,[actor.id])).rows,
      saved:(await pool.query(`SELECT p.id,p.title FROM post_saves s JOIN post_public p ON p.id=s.post_id WHERE s.user_id=$1 ORDER BY s.created_at DESC LIMIT 50`,[actor.id])).rows};
  }
  @Put('account/profile')
  async saveProfile(@Req() req:Request,@Body() input:unknown) {
    const actor=(await session(req))!;
    const data=parse(z.object({display_name:z.string().trim().min(2).max(120),phone_e164:phone,preferred_language:z.enum(['hi','en'])}).strict(),input);
    return transaction(async db=>{
      await db.query('UPDATE users SET display_name=$2,phone_e164=$3,preferred_language=$4 WHERE id=$1',[actor.id,data.display_name,data.phone_e164,data.preferred_language]);
      await audit(db,{actor:'user',actorId:actor.id,action:'account.profile',entity:'user',id:actor.id,req});
      return {saved:true};
    });
  }
  @Post('account/notifications/:id/read')
  async read(@Req() req:Request,@Param('id') raw:string) {
    const actor=(await session(req))!,id=parse(uuid,raw);
    const r=await pool.query('UPDATE notifications SET read_at=coalesce(read_at,now()) WHERE id=$1 AND user_id=$2',[id,actor.id]);
    if(!r.rowCount)throw missing();
    return {saved:true};
  }
  @Post('posts/:id/images')
  @UseInterceptors(FileInterceptor('file',{limits:uploadLimits}))
  async upload(@Req() req:Request,@Param('id') raw:string,@UploadedFile() file:ImageUpload|undefined) {
    const actor=(await session(req))!,id=parse(uuid,raw);
    const image=await prepareImage(file);
    return transaction(async db=>{
      const post=await one<{status:string}>(db,'SELECT status FROM posts WHERE id=$1 AND contributor_id=$2 FOR UPDATE',[id,actor.id]);
      if(!post)throw missing();
      if(post.status!=='held')throw conflict('Images can be added while your story is awaiting moderation.');
      const count=await one<{n:number}>(db,'SELECT count(*)::int AS n FROM post_media WHERE post_id=$1',[id]);
      if(count!.n>=6)throw conflict('A story can have up to six photos.');
      const media=await recordImage(db,image,{type:'post',id,uploadedBy:actor.id,role:'user'});
      await db.query(`INSERT INTO post_media(post_id,media_id,position,taken_by_contributor) VALUES ($1,$2,$3,true)`,[id,media,count!.n]);
      await audit(db,{actor:'user',actorId:actor.id,action:'post.image',entity:'post',id,req});
      return {media_id:media};
    });
  }
}
