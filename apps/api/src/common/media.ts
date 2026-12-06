import sharp from 'sharp';
import { type DB,one } from './db';
import { invalid } from './http';
import { storagePort } from '../comms/ports';
import { createHash } from 'node:crypto';

export interface ImageUpload { buffer:Buffer;size:number; mimetype:string }
export const uploadLimits={fileSize:8*1024*1024,files:1,fields:8};
export async function prepareImage(file:ImageUpload|undefined) {
  if(!file?.buffer || file.size<1)throw invalid('Upload a JPEG, PNG or WebP image.');
  try {
    const image=sharp(file.buffer,{failOn:'error',limitInputPixels:32_000_000,animated:false});
    const metadata=await image.metadata();
    if(!metadata.format||!['jpeg','png','webp'].includes(metadata.format))throw invalid('Upload a JPEG, PNG or WebP image.');
    const resized=await image.rotate().resize({width:1800,height:1800,fit:'inside',withoutEnlargement:true}).jpeg({quality:86}).toBuffer({resolveWithObject:true});
    return {key:await storagePort.put(resized.data),width:resized.info.width,height:resized.info.height,
      size:resized.info.size,hash:createHash('sha256').update(resized.data).digest()};
  } catch(error) {
    if(error instanceof Error && 'code' in error && ['ENOSPC','EACCES'].includes(String(error.code)))throw error;
    throw invalid('The image could not be read. Use a JPEG, PNG or WebP under 8 MB.');
  }
}
export async function recordImage(db:DB,image:Awaited<ReturnType<typeof prepareImage>>,owner:{
  type:string;id:string;uploadedBy:string;role:'user'|'staff';
}) {
  return (await one<{id:string}>(db,`INSERT INTO media_assets(owner_type,owner_id,storage_key,mime,bytes,width,height,sha256,visibility,uploaded_by_type,uploaded_by_id)
    VALUES ($1,$2,$3,'image/jpeg',$4,$5,$6,$7,'private',$8,$9) RETURNING id`,[owner.type,owner.id,image.key,image.size,image.width,image.height,
    image.hash,owner.role,owner.uploadedBy]))!.id;
}
