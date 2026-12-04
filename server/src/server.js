import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { tenantContext,databaseReady } from './db.js';
import { ZodError } from 'zod';
import { investmentRoutes } from './investment.js';
import { intelligenceRoutes } from './intelligence.js';
import { documentRoutes } from './documents.js';
import { authRoutes } from './auth.js';
import { tenantRoutes } from './tenant.js';
import { platformAdminRoutes } from './platform-admin.js';
import { privacyRoutes } from './privacy.js';
import { investorRoutes } from './investor.js';
import { certificateVerificationRoutes } from './certificate-verification.js';
import { notificationRoutes } from './notifications.js';
import { programmeCentreRoutes } from './programme-centre.js';
import { providerRoutes } from './providers.js';
import { courseDesignRoutes } from './course-design.js';
import { collaborationRoutes } from './collaboration.js';
import { mentoringRoutes } from './mentoring.js';
import { regionalRoutes } from './regional.js';
import { advancedRoutes } from './advanced.js';
import { advisoryRoutes } from './advisory.js';
import { enterpriseRoutes } from './enterprise.js';
import { curriculumRoutes } from './curriculum.js';
import { learningRoutes } from './learning.js';
import { graduationRoutes } from './graduation.js';
import { ecosystemRoutes } from './ecosystem.js';
import { developmentRoutes } from './development.js';
import { incubationRoutes } from './incubation.js';
import { commercialRoutes } from './commercial.js';
const app=Fastify({logger:true,bodyLimit:15*1024*1024,trustProxy:false});
const origin=process.env.WEB_ORIGIN || 'http://localhost:5173';
await app.register(helmet);
await app.register(cookie);
await app.register(cors,{origin,credentials:true,methods:['GET','POST','PATCH','DELETE','OPTIONS']});
await app.register(rateLimit,{max:process.env.NODE_ENV==='test'?1000:100,timeWindow:'1 minute'});
app.addHook('onRequest',(_request,_reply,done)=>tenantContext(done));
app.addHook('onRequest',async(request,reply)=>{
  // Public share links and signed billing webhooks are not browser requests.
  if(request.url.startsWith('/api/public/')||request.url==='/api/billing/webhook') return;
  if(['POST','PATCH','PUT','DELETE'].includes(request.method)){
    const sent=request.headers.origin;
    // Browser cookie writes must originate from the configured application.
    if(sent!==origin) return reply.code(403).send({error:'Untrusted request origin'});
  }
});
app.setErrorHandler((error,request,reply)=>{
  if(error instanceof ZodError) return reply.code(400).send({error:'Validation failed',details:error.issues.map(i=>({path:i.path,message:i.message}))});
  if(error.code==='23505') return reply.code(409).send({error:'Record already exists'});
  if(error.statusCode===429)return reply.code(429).send({error:'Rate limit exceeded; retry later'});
  request.log.error(error);
  return reply.code(500).send({error:'Internal server error'});
});
app.get('/health',async()=>({status:'ok',service:'edp-connect-api'}));
app.get('/ready',async(_request,reply)=>{try{return await databaseReady();}catch{return reply.code(503).send({status:'unavailable'});}});
await app.register(authRoutes,{prefix:'/api'});
await app.register(tenantRoutes,{prefix:'/api'});
await app.register(documentRoutes,{prefix:'/api'});
await app.register(intelligenceRoutes,{prefix:'/api'});
await app.register(investmentRoutes,{prefix:'/api'});
await app.register(platformAdminRoutes,{prefix:'/api'});
await app.register(privacyRoutes,{prefix:'/api'});
await app.register(investorRoutes,{prefix:'/api'});
await app.register(commercialRoutes,{prefix:'/api'});
await app.register(incubationRoutes,{prefix:'/api'});
await app.register(developmentRoutes,{prefix:'/api'});
await app.register(ecosystemRoutes,{prefix:'/api'});
await app.register(graduationRoutes,{prefix:'/api'});
await app.register(learningRoutes,{prefix:'/api'});
await app.register(curriculumRoutes,{prefix:'/api'});
await app.register(enterpriseRoutes,{prefix:'/api'});
await app.register(advisoryRoutes,{prefix:'/api'});
await app.register(advancedRoutes,{prefix:'/api'});
await app.register(regionalRoutes,{prefix:'/api'});
await app.register(mentoringRoutes,{prefix:'/api'});
await app.register(collaborationRoutes,{prefix:'/api'});
await app.register(courseDesignRoutes,{prefix:'/api'});
await app.register(providerRoutes,{prefix:'/api'});
await app.register(programmeCentreRoutes,{prefix:'/api'});
await app.register(notificationRoutes,{prefix:'/api'});
await app.register(certificateVerificationRoutes,{prefix:'/api'});
try {await app.listen({host:'0.0.0.0',port:Number(process.env.PORT||4000)});}
catch(error){app.log.error(error);process.exit(1);}
