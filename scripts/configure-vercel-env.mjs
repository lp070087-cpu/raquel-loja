import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../backend/package.json',import.meta.url));
const {parse}=require('dotenv'),{PrismaClient}=require('@prisma/client');
const root=new URL('../',import.meta.url);
const report={applied:false,productionDatabaseWrites:false,variables:[]};
try{
 const config=JSON.parse(await readFile(new URL('config/deployment.json',root),'utf8'));
 const local=parse(await readFile(new URL('backend/.env',root),'utf8').catch(error=>{if(error.code==='ENOENT')return '';throw error}));
 const pickupRecovery=process.argv.includes('--pickup-recovery');
 local.DATABASE_URL=process.env.RM_PRODUCTION_DATABASE_URL||local.DATABASE_URL;
 const auth=JSON.parse(await readFile(process.env.APPDATA+'/com.vercel.cli/Data/auth.json','utf8'));
 const headers={Authorization:'Bearer '+auth.token,'Content-Type':'application/json'};
 const api='https://api.vercel.com/v10/projects/'+config.vercelProjectId+'/env?teamId='+config.vercelTeamId;
 const existingResponse=await fetch(api,{headers,signal:AbortSignal.timeout(15000)});
 if(!existingResponse.ok)throw new Error('VERCEL_AUTHENTICATION_REQUIRED');
 const existing=(await existingResponse.json()).envs||[];
 const hasProduction=key=>existing.some(e=>e.key===key&&e.target?.includes('production'));
 const productionOnly=process.argv.includes('--production-only');
 const targets=[['production',local.DATABASE_URL,config.productionBranchId,'production']];
 if(!productionOnly)targets.push(['preview',local.TEST_DATABASE_URL,config.testingBranchId,'testing']);
 for(const [target,url,id]of targets){
  if(!url)throw new Error('MISSING_DATABASE_CONFIGURATION');
  const parsed=new URL(url);if(!['require','verify-ca','verify-full'].includes(parsed.searchParams.get('sslmode')||''))throw new Error('DATABASE_TLS_REQUIRED');
  parsed.searchParams.set('connection_limit','3');parsed.searchParams.set('connect_timeout','10');
  const db=new PrismaClient({datasourceUrl:parsed.href,errorFormat:'minimal'});
  try{const rows=await db.$queryRaw`SELECT current_setting('neon.branch_id',true) AS id`;if(rows[0]?.id!==id)throw new Error('REAL_DATABASE_BRANCH_MISMATCH');}finally{await db.$disconnect();}
 }
 let productionSecret;
 if(!hasProduction('SESSION_SECRET')){
  const backup=new URL('backend/.env.vercel.production.local',root);
  try{productionSecret=parse(await readFile(process.env.RM_PRODUCTION_SECRET_FILE || backup,'utf8')).SESSION_SECRET;}catch{}
  if(!productionSecret||productionSecret.length<32)throw new Error('VERIFIED_PRODUCTION_SESSION_SECRET_REQUIRED');
  const {pickupRecoveryRequired}=await import('../backend/dist/src/pickup.js');
  const db=new PrismaClient({datasourceUrl:local.DATABASE_URL,errorFormat:'minimal'});
  try{
   const pending=await db.order.findMany({
    where:{fulfillmentType:'PICKUP',pickedUpAt:null,status:{in:['PENDING','READY','CONFIRMED']},pickupCodeEncrypted:{not:null}},
    select:{id:true,fulfillmentType:true,status:true,pickedUpAt:true,pickupCodeHash:true,pickupCodeEncrypted:true}
   });
   let blocked=0;
   for(const order of pending){
    const reservation=await db.pickupCodeReservation.findUnique({where:{codeHash:order.pickupCodeHash}});
    if(reservation?.orderId!==order.id||reservation.consumedAt)throw new Error('ACTIVE_PICKUP_CODES_NOT_VERIFIED');
    if(pickupRecoveryRequired(order,productionSecret,true))blocked++;
   }
   if(pickupRecovery ? blocked!==4 : blocked!==0)throw new Error('ACTIVE_PICKUP_CODES_NOT_VERIFIED');
  }catch{throw new Error('ACTIVE_PICKUP_CODES_NOT_VERIFIED');}finally{await db.$disconnect();}
 }
 const pixKey=process.env.RM_VERIFIED_PRODUCTION_PIX_KEY;
 if(!hasProduction('PIX_KEY')){
  const {isPixKey}=await import('../backend/dist/src/pix.js');
  if(!pixKey||!isPixKey(pixKey))throw new Error('VERIFIED_PRODUCTION_PIX_REQUIRED');
 }
 if(!productionOnly&&(!local.SESSION_SECRET||local.SESSION_SECRET.length<32))throw new Error('TESTING_SESSION_SECRET_REQUIRED');
 for(const [target,url,id,branch]of targets){
  const values={DATABASE_URL:url,DATABASE_BRANCH:branch,NEON_BRANCH_ID:id,SESSION_SECRET:target==='production'?productionSecret:local.SESSION_SECRET,FRONTEND_URL:config.frontendUrl,FRONTEND_ORIGINS:config.frontendUrl,NODE_ENV:'production'};
  if(target==='production'){
   values.PIX_KEY=pixKey;
   if(pickupRecovery)values.PICKUP_RECOVERY_MODE='1';
  }
  for(const [key,value]of Object.entries(values)){
   if(existing.some(e=>e.key===key&&e.target?.includes(target))){report.variables.push({key,target,status:'preserved-existing'});continue;}
   if(!value)throw new Error('MISSING_REQUIRED_VALUE');
   if(!process.argv.includes('--apply')){report.variables.push({key,target,status:'ready'});continue;}
   const secret=['DATABASE_URL','SESSION_SECRET','PIX_KEY'].includes(key);
   const response=await fetch(api,{method:'POST',headers,body:JSON.stringify({key,value,type:secret?'sensitive':'plain',target:[target]}),signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw new Error('VERCEL_VARIABLE_CREATE_FAILED_'+response.status);
   report.variables.push({key,target,status:'created'});
  }
 }
 report.applied=process.argv.includes('--apply');
}catch(error){const code=String(error.message||'');report.error=/^[A-Z0-9_]+$/.test(code)?code:'ENVIRONMENT_CONFIGURATION_FAILED';process.exitCode=1;}
await mkdir(new URL('evidence/deployment/',root),{recursive:true});
await writeFile(new URL('evidence/deployment/environment-result.json',root),JSON.stringify(report,null,2));
console.log(JSON.stringify(report,null,2));
