import 'reflect-metadata';
import { Module, type INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import type { Request,Response,NextFunction } from 'express';
import { Envelope,HttpErrors } from './common/http';
import { enforceStartup } from './common/security';
import { AuthController } from './iam/auth';
import { PublicController } from './content/public';
import { CommunityController } from './content/community';
import { OrdersController } from './orders/controller';
import { CommissionsController } from './commissions/controller';
import { CommissionImagesController } from './commissions/images';
import { VisualBriefController } from './commissions/visual-brief';
import { SimulationController } from './admin/simulation';
import { AdminController } from './admin/controller';
import { ReviewController } from './admin/review';
import { OutreachController } from './outreach/controller';
import { CasesController } from './cases/controller';
import { MakerTokensController, StaffTokensController } from './makers/tokens';
import { StudioController, StudioInvitesController } from './makers/studio';
import { MakerOperationsController } from './makers/staff';
import { MakerWorkspaceController } from './makers/workspace';
import { StaffOperationsController,FinanceWorkspaceController } from './admin/operations';
import { ContentWorkspaceController } from './content/workspace';
import { StaffCatalogueController, StudioCatalogueController } from './catalogue/controller';
import { WebhooksController } from './comms/webhooks';
import { pool } from './common/db';
import { startWorkers } from './comms/worker';
import { pathToFileURL } from 'node:url';

@Module({controllers:[AuthController]})
class IamModule {}
@Module({controllers:[PublicController,CommunityController,ContentWorkspaceController]})
class ContentModule {}
@Module({controllers:[OrdersController]})
class OrdersModule {}
@Module({controllers:[CommissionsController,CommissionImagesController,VisualBriefController]})
class CommissionsModule {}
@Module({controllers:[WebhooksController]})
class CommunicationsModule {}
@Module({controllers:[AdminController,SimulationController,ReviewController,StaffOperationsController,FinanceWorkspaceController]})
class AdministrationModule {}
@Module({controllers:[CasesController]})
class CasesModule {}
@Module({controllers:[MakerTokensController,StaffTokensController,MakerOperationsController,StudioController,StudioInvitesController,MakerWorkspaceController]})
class MakersModule {}
@Module({controllers:[StaffCatalogueController,StudioCatalogueController]})
class CatalogueModule {}
@Module({controllers:[OutreachController]})
class OutreachModule {}
@Module({imports:[IamModule,ContentModule,OrdersModule,CommissionsModule,CommunicationsModule,AdministrationModule,CasesModule,MakersModule,CatalogueModule,OutreachModule]})
class ApplicationModule {}

export async function createApp():Promise<INestApplication> {
  enforceStartup();
  const app=await NestFactory.create(ApplicationModule,{rawBody:true,logger:['error','warn'],bodyParser:true});
  app.setGlobalPrefix('api/v1');
  app.use((req:Request,res:Response,next:NextFunction)=>{
    res.setHeader('X-Request-Id',randomUUID());
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    next();
  });
  app.useGlobalInterceptors(new Envelope());
  app.useGlobalFilters(new HttpErrors());
  return app;
}

async function main() {
  const app=await createApp();
  const stop=await startWorkers();
  await app.listen(Number(process.env.PORT ?? 4000),'0.0.0.0');
  console.log('Karigar API is listening');
  async function close() {await stop();await app.close();await pool.end();}
  process.once('SIGTERM',()=>void close());
  process.once('SIGINT',()=>void close());
}
if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) await main();
