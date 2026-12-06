import { Body,Controller,Get,HttpCode,Param,Post,Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { placeOrder } from '@karigar/shared';
import { type DB, one,pool,transaction } from '../common/db';
import { ApiError,conflict,missing,parse } from '../common/http';
import { audit,idempotent,requireConfig,uuid } from '../common/policy';
import { buyer } from '../iam/auth';
import { createPayment } from '../payments/service';
import { openCase } from '../cases/service';
import { createOrder,expireOrder,getOrder,type OrderType } from './service';

async function accessible(db:DB,user:string,id:string) {
  const row=await one<{id:string;maker_id:string;status:string}>(db,'SELECT id,status,maker_id FROM orders WHERE id=$1 AND buyer_id=$2 FOR UPDATE',[id,user]);
  if (!row) throw missing();
  return row;
}

@Controller('orders')
export class OrdersController {
  private async place(req:Request,type:OrderType,input:unknown) {
    const actor=await buyer(req);
    return createOrder(req,actor,type,parse(placeOrder,input));
  }
  @Post('store-held/reserve') reserve(@Req() req:Request,@Body() input:unknown) { return this.place(req,'store_held',input); }
  @Post('maker-held/request') request(@Req() req:Request,@Body() input:unknown) { return this.place(req,'maker_held',input); }
  @Post('made-for-you') configure(@Req() req:Request,@Body() input:unknown) { return this.place(req,'made_for_you',input); }

  @Get()
  async list(@Req() req:Request) {
    const actor=await buyer(req);
    const {rows}=await pool.query(`SELECT o.id,o.order_no,o.order_type,o.status,o.placed_at,o.is_simulated,t.title
      FROM orders o JOIN order_terms_snapshots s ON s.id=o.terms_snapshot_id JOIN listing_terms_versions t ON t.id=s.listing_terms_version_id
      WHERE o.buyer_id=$1 ORDER BY o.placed_at DESC LIMIT 100`,[actor.id]);
    return {items:rows};
  }

  @Get(':id')
  async get(@Req() req:Request,@Param('id') raw:string) {
    const actor=await buyer(req);
    const id=parse(uuid,raw);
    return transaction(async db=>{
      await accessible(db,actor.id,id);
      await expireOrder(db,id);
      return { order:await getOrder(db,actor.id,id) };
    });
  }

  @Post(':id/pay')
  @HttpCode(202)
  async pay(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await buyer(req);
    const id=parse(uuid,raw);
    parse(z.object({method:z.enum(['simulated_upi','simulated_card'])}).strict(),input);
    const result=await transaction(db=>idempotent(db,req,'user:'+actor.id,async key=>{
      await accessible(db,actor.id,id);
      await expireOrder(db,id);
      const order=await getOrder(db,actor.id,id);
      if (['availability_pending','awaiting_maker_acceptance'].includes(order.status)) {
        throw new ApiError('PAYMENT_BLOCKED_AWAITING_MAKER',409,'Payment opens after the maker confirms.');
      }
      if (!['reserved','awaiting_payment','accepted_payment_due'].includes(order.status)) {
        return { expired:!order.payment || order.payment.status==='expired' };
      }
      const params=await requireConfig(db,['payments.provider','fees.schedule_id','shipping.serviceable_pincodes'],req);
      if (params['payments.provider']!=='simulated') throw conflict('The configured prototype payment adapter is unavailable.');
      const payment=await createPayment(db,{subject:'order',id,payer:actor.id,total:order.buyer_total_paise,expiresAt:order.payment_due_at,idempotencyKey:key});
      await audit(db,{actor:'user',actorId:actor.id,action:'payment.create',entity:'payment',id:payment.id,req,simulated:true});
      return {payment};
    }));
    if (!('payment' in result)) {
      if (result.expired) throw new ApiError('RESERVATION_EXPIRED',410,'The payment window has closed.');
      throw conflict();
    }
    return result;
  }

  @Post(':id/cancel')
  @HttpCode(200)
  async cancel(@Req() req:Request,@Param('id') raw:string) {
    const actor=await buyer(req);
    const id=parse(uuid,raw);
    const result=await transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      await accessible(db,actor.id,id);
      await expireOrder(db,id);
      const order=await getOrder(db,actor.id,id);
      if (!order.allowedActions.includes('cancel')) return {cancelled:false};
      if (['availability_pending','awaiting_maker_acceptance'].includes(order.status)) await requireConfig(db,['orders.buyer_can_cancel_before_response'],req);
      await db.query(`UPDATE orders SET status='cancelled',cancel_reason='buyer_cancel',cancelled_by_type='buyer' WHERE id=$1`,[id]);
      await db.query(`UPDATE reservations SET status='released',released_reason='buyer_cancel' WHERE order_id=$1 AND status='active'`,[id]);
      await db.query(`UPDATE availability_requests SET status='cancelled' WHERE order_id=$1 AND status IN ('awaiting_response','available_awaiting_payment')`,[id]);
      await db.query(`UPDATE payments SET status='expired' WHERE order_id=$1 AND status IN ('created','pending')`,[id]);
      await audit(db,{actor:'user',actorId:actor.id,action:'order.cancel',entity:'order',id,req,simulated:true});
      return {cancelled:true};
    }));
    if (!result.cancelled) throw conflict('This order cannot be cancelled at its current stage.');
    return result;
  }

  @Post(':id/help')
  async help(@Req() req:Request,@Param('id') raw:string,@Body() input:unknown) {
    const actor=await buyer(req);
    const id=parse(uuid,raw);
    const data=parse(z.object({class:z.enum(['damage','pickup_delivery','general_enquiry']),reason:z.string().trim().min(4).max(2500)}),input);
    return transaction(db=>idempotent(db,req,'user:'+actor.id,async()=>{
      const order=await accessible(db,actor.id,id);
      const case_id=await openCase(db,{kind:data.class,origin:'order',id,actorKind:'user',actorId:actor.id,reason:data.reason,orderId:id,makerId:order.maker_id});
      if (data.class==='damage' && order.status==='delivered') await db.query(`UPDATE orders SET status='disputed' WHERE id=$1`,[id]);
      return {case_id};
    }));
  }
}
