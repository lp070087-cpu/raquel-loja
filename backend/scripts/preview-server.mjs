// Dedicated loopback runtime. No dotenv, mail, remote datasource or payment credentials.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {PrismaClient} from '@prisma/client'
import {buildApp} from '../src/app.ts'
const key=readFileSync(join(process.env.LOCALAPPDATA,'rm-preview','pw'),'utf8')
if(!/^[a-f0-9]{32}$/.test(key))throw Error('Inicialize o PostgreSQL de demonstração')
const db=new PrismaClient({datasourceUrl:'postgresql://postgres:'+key+'@127.0.0.1:55481/postgres?connection_limit=5'})
await db.$connect()
if(await db.user.count({where:{NOT:{email:{endsWith:'@exemplo.test'}}}}))throw Error('Banco de demonstração incompatível')
const frontendUrl='http://127.0.0.1:8000'
const app=await buildApp(db,{origins:[frontendUrl,'http://127.0.0.1:8011','http://127.0.0.1:8012'],frontendUrl,production:false,secret:key+'local',pickupRecovery:process.env.RM_PREVIEW_RECOVERY==='1'})
app.get('/api/local-demo',async()=>({isolated:true}))
await app.listen({host:'127.0.0.1',port:3001})