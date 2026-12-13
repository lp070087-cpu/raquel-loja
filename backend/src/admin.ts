import { pickupRecoveryRequired, reservePickupCode } from './pickup.js';
import { decrypt } from './domain.js';
import {balance,policy,rules} from './operations.js'
import type { FastifyInstance } from 'fastify';
import type { PrismaClient, Prisma } from '@prisma/client';
import argon2 from 'argon2';
import QRCode from 'qrcode';
import { z } from 'zod';
import { ApiError, publicProduct, publicUser, token } from './domain.js';
import {companyDefaults,companySettings} from './company.js';
import {buildPixPayload,isPixKey,pendingPixAmount} from './pix.js';
import {jpegUpload} from './media.js';
const text = z.string().trim().min(1).max(200);
const currentPassword = z.string().min(1).max(128);
const secureBody = z.object({ currentPassword }).strict();
const slug = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).max(100);
const imageUrl = z.string().max(1000).refine(s => {
    try {
        if(/^\/api\/media\/[0-9a-f]{64}$/.test(s))return true;
        if (s.startsWith('public/')) {
            const decoded = decodeURIComponent(s);
            return /^public\/[a-zA-Z0-9_./ -]+$/.test(decoded) && !decoded.includes('..');
        }
        const url = new URL(s);
        return url.protocol === 'https:' && !url.username && !url.password;
    }
    catch {
        return false;
    }
}, 'Use caminho público local ou HTTPS.');
const image = z.object({
    imageUrl, position: z.number().int().min(0).max(50)
}).strict();
const compatibility = z.object({
    brand: text, model: text, version: text.nullable().optional(), yearFrom: z.number().int().min(1900).max(2100), yearTo: z.number().int().min(1900).max(2100)
}).strict().refine(c => c.yearTo >= c.yearFrom);
const productInput = z.object({
    name: text, slug, sku: text.max(80), description: z.string().trim().max(10000), priceCents: z.number().int().min(0).max(100000000), categoryId: text.nullable().optional(), active: z.boolean().optional(), images: z.array(image).max(20).optional(), compatibilities: z.array(compatibility).max(200).optional(), currentPassword:currentPassword.optional()
});
const couponInput = z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9_-]{2,40}$/).transform(s => s.toUpperCase()), type: z.enum(['PERCENT', 'FIXED']), value: z.number().int().min(1).max(100000000), minimumCents: z.number().int().min(0).max(100000000).optional(), usageLimit: z.number().int().min(0).max(1000000).nullable().optional(), startsAt: z.iso.datetime().nullable().optional(), expiresAt: z.iso.datetime().nullable().optional(), active: z.boolean().optional(), currentPassword:currentPassword.optional()
});
const productInclude = {
    images: { orderBy: { position: 'asc' as const } }, compatibilities: true, category: true
};
const userSelect = {
    id: true, name: true, email: true, phone: true, role: true, createdAt: true
} as const;
const limited = { config: { rateLimit: {
            max: 30, timeWindow: '1 minute'
        } } };
function id(req: any) {
    return text.parse(req.params.id);
}
function pagination(query: any) {
    return z.object({
        take: z.coerce.number().int().min(1).max(100).default(50), skip: z.coerce.number().int().min(0).max(100000).default(0), q: z.string().trim().max(100).optional(), status: z.enum(['PENDING', 'CONFIRMED', 'READY', 'SHIPPED', 'COMPLETED', 'CANCELLED']).optional()
    }).parse(query);
}
function orderSearch(q?:string):Prisma.OrderWhereInput {
    if(!q)return {};
    const contains={contains:q,mode:'insensitive' as const};
    return {OR:[{guestName:contains},{orderNumber:contains},{user:{name:contains}},{items:{some:{OR:[{nameSnapshot:contains},{skuSnapshot:contains}]}}}]};
}
function safeOrder(order: any) {
    const { pickupCodeHash, pickupCodeEncrypted, pickupAttempts, pickupLockedUntil, idempotencyKey,guestHash, ...safe } = order;
    return {...safe,user:safe.user||{name:safe.guestName,phone:safe.guestPhone}};
}
async function audit(tx: Prisma.TransactionClient, actorId: string, action: string, entityType: string, entityId: string, details: Prisma.InputJsonValue) {
    await tx.adminAudit.create({ data: {
            actorId, action, entityType, entityId, details
        } });
}
function validateCoupon(c: any) {
    if (c.type === 'PERCENT' && c.value > 100 || c.startsAt && c.expiresAt && new Date(c.startsAt) >= new Date(c.expiresAt))
        throw new ApiError(400, 'VALIDATION', 'Confira percentual e datas do cupom.');
}
export function registerAdmin(app: FastifyInstance, db: PrismaClient, auth: (req: any) => Promise<any>, secret: string, recovery = false) {
    function transaction<T>(run:(tx:Prisma.TransactionClient)=>Promise<T>):Promise<T>{return db.$transaction(run,{timeout:15000,maxWait:10000});}
    app.get('/api/pix/qr', {config:{rateLimit:{max:20,timeWindow:'1 minute'}}}, async (req, reply) => {
        const input=z.object({orderNumber:z.string().trim().min(1).max(50),amountCents:z.coerce.number().int().min(1).max(100000000).optional()}).parse(req.query);
        const isPreviewDemo=process.env.VERCEL_ENV==='preview'&&input.orderNumber.startsWith('DEMO-');
        let amountCents:number,pixKey:string,merchantName:string,city:string;
        if(isPreviewDemo){
            if(!input.amountCents)throw new ApiError(400,'INVALID_DEMO_AMOUNT','Prévia demonstrativa sem valor válido.');
            amountCents=input.amountCents;pixKey=process.env.PIX_DEMO_KEY||'';merchantName=companyDefaults.name;city=companyDefaults.city;
        }else{
            await staff(req);const order=await db.order.findUnique({where:{orderNumber:input.orderNumber},select:{totalCents:true,paymentStatus:true,status:true,counterPayment:{select:{amountCents:true}},events:{where:{type:'COUNTER_PAYMENT'},select:{details:true}}}});
            if(!order)throw new ApiError(404,'ORDER_NOT_FOUND','Pedido não encontrado.');
            if(order.paymentStatus!=='PENDING'||['CANCELLED','COMPLETED'].includes(order.status))throw new ApiError(409,'PAYMENT_NOT_PENDING','Não há saldo pendente para este pedido.');
            amountCents=pendingPixAmount(order);
            if(!amountCents)throw new ApiError(409,'PAYMENT_NOT_PENDING','Não há saldo pendente para este pedido.');
            const company=await companySettings(db,true);
            const pixSetting=await db.storeSetting.findUnique({where:{key:'pixKey'},select:{value:true}});
            pixKey=pixSetting?pixSetting.value:process.env.PIX_KEY||'';merchantName=company.name;city=company.city;
        }
        if(!pixKey.trim())throw new ApiError(409,'PIX_NOT_CONFIGURED','Configure a chave Pix nas configurações empresariais.');
        if(!isPixKey(pixKey))throw new ApiError(409,'PIX_KEY_INVALID','Revise a chave Pix nas configurações empresariais.');
        const payload=buildPixPayload({key:pixKey,amountCents,merchantName,city,txid:input.orderNumber});
        const qrDataUrl=await QRCode.toDataURL(payload,{errorCorrectionLevel:'M',margin:2,width:320});
        reply.header('Cache-Control','no-store');
        return {qrDataUrl,amountCents};
    });
    app.get('/api/categories', async () => ({ categories: await db.category.findMany({
            where: { active: true }, select: {
                id: true, name: true, slug: true, active: true, imageUrl:true
            }, orderBy: { name: 'asc' }
        }) }));
    app.get('/api/store', async () => ({ settings: await companySettings(db) }));
    async function admin(req: any) {
        const session = await auth(req);
        if (session.user.role !== 'ADMIN')
            throw new ApiError(403, 'FORBIDDEN', 'Acesso restrito à administração.');
        return session;
    }
    async function staff(req: any) {
        const session = await auth(req);
        if (!['STAFF', 'ADMIN'].includes(session.user.role))
            throw new ApiError(403, 'FORBIDDEN', 'Acesso restrito à equipe.');
        return session;
    }
    async function sensitive(req: any, password: string) {
        const session = await admin(req);
        if (!await argon2.verify(session.user.passwordHash, password))
            throw new ApiError(401, 'PASSWORD_REQUIRED', 'Confirme sua senha atual para continuar.');
        return session;
    }
    app.post('/api/admin/media',{bodyLimit:750000,config:{rateLimit:{max:30,timeWindow:'1 hour'}}},async(req,reply)=>{
        const s=await admin(req),input=z.object({base64:z.string().min(4).max(700000)}).strict().parse(req.body),asset=jpegUpload(input.base64);
        await transaction(async tx=>{await tx.mediaAsset.upsert({where:{id:asset.id},create:asset,update:{}});await audit(tx,s.userId,'CATALOG_IMAGE_UPLOADED','MediaAsset',asset.id,{bytes:asset.content.length});});
        return reply.code(201).send({imageUrl:'/api/media/'+asset.id});
    });
    app.get('/api/media/:id',async(req,reply)=>{
        const assetId=z.string().regex(/^[0-9a-f]{64}$/).parse((req.params as any).id);
        const asset=await db.mediaAsset.findUnique({where:{id:assetId},select:{content:true}});if(!asset)throw new ApiError(404,'NOT_FOUND','Imagem não encontrada.');
        return reply.header('Cache-Control','public, max-age=31536000, immutable').header('X-Content-Type-Options','nosniff').header('Content-Security-Policy',"default-src 'none'; sandbox").type('image/jpeg').send(Buffer.from(asset.content));
    });
    async function categoryActive(tx: Prisma.TransactionClient, categoryId: string | null | undefined) {
        if (categoryId && !await tx.category.findFirst({ where: {
                id: categoryId, active: true
            } }))
            throw new ApiError(422, 'INVALID_CATEGORY', 'Selecione uma categoria ativa.');
    }
    app.get('/api/admin/dashboard', async (req) => {
        await admin(req);
        const [orders, pendingOrders, customers, products, lowStock, paid, recentOrders] = await Promise.all([db.order.count(), db.order.count({ where: { status: { in: ['PENDING', 'CONFIRMED', 'READY'] } } }), db.user.count({ where: { role: 'CUSTOMER' } }), db.product.count(), db.product.count({ where: {
                    active: true, stock: { lte: 5 }
                } }), db.counterPayment.aggregate({ _sum: { amountCents: true } }), db.order.findMany({
                take: 8, orderBy: { createdAt: 'desc' }, include: {
                    user: { select: {
                            id: true, name: true
                        } }, items: true, counterPayment:{select:{amountCents:true}},
                    events:{where:{type:'COUNTER_PAYMENT'},select:{type:true,details:true}},
                }
            })]);
        return {
            metrics: {
                orders, pendingOrders, customers, products, lowStock, paidCents: paid._sum.amountCents || 0
            }, recentOrders: recentOrders.map(safeOrder)
        };
    });
    app.get('/api/admin/products', async (req) => {
        await admin(req);
        const p = pagination(req.query);
        const categoryId = z.string().trim().min(1).max(100).optional().parse((req.query as any)?.categoryId);
        const available=(req.query as any).available;
        const where = { ...(available==="yes"?{stock:{gt:0}}:available==="no"?{stock:0}:{}), ...(categoryId ? { categoryId } : {}), ...(p.q ? { OR: [{ name: {
                        contains: p.q, mode: 'insensitive' as const
                    } }, { sku: {
                        contains: p.q, mode: 'insensitive' as const
                    } }] } : {}) };
        return {
            products: (await db.product.findMany({
                where, include: productInclude, take: p.take, skip: p.skip, orderBy: { name: 'asc' }
            })).map(p => ({
                ...publicProduct(p), categoryId: p.categoryId, category: p.category
            })), total: await db.product.count({ where })
        };
    });
    app.get('/api/admin/products/:id', async (req) => {
        await admin(req);
        const p = await db.product.findUnique({
            where: { id: id(req) }, include: productInclude
        });
        if (!p)
            throw new ApiError(404, 'NOT_FOUND', 'Produto não encontrado.');
        return { product: {
                ...publicProduct(p), categoryId: p.categoryId, category: p.category
            } };
    });
    app.post('/api/admin/products', limited, async (req, reply) => {
        await admin(req);
        const parsed = productInput.extend({ initialStock: z.number().int().min(0).max(1000000).default(0) }).strict().parse(req.body);
        const s = await admin(req);
        const { currentPassword: _, images = [], compatibilities = [], initialStock, ...data } = parsed;
        const product = await transaction(async (tx) => {
            await categoryActive(tx, data.categoryId);
            const p = await tx.product.create({
                data: {
                    ...data, id: 'produto-' + token().slice(0, 16), stock: initialStock, metadata: {
                        categoria: data.categoryId ? (await tx.category.findUnique({ where: { id: data.categoryId } }))!.slug : '', marca: ''
                    }, images: { create: images }, compatibilities: { create: compatibilities }
                }, include: productInclude
            });
            await audit(tx, s.userId, 'PRODUCT_CREATED', 'Product', p.id, {
                sku: p.sku, priceCents: p.priceCents, stock: p.stock
            });
            return p;
        });
        return reply.code(201).send({ product: {
                ...publicProduct(product), categoryId: product.categoryId, category: product.category
            } });
    });
    app.patch('/api/admin/products/:id', limited, async (req) => {
        await admin(req);
        const parsed = productInput.partial().strict().parse(req.body);
        const s = await admin(req);
        const { currentPassword: _, images, compatibilities, ...data } = parsed;
        const product = await transaction(async (tx) => {
            const old = await tx.product.findUnique({ where: { id: id(req) } });
            if (!old)
                throw new ApiError(404, 'NOT_FOUND', 'Produto não encontrado.');
            await categoryActive(tx, data.categoryId);
            if (images) {
                await tx.productImage.deleteMany({ where: { productId: old.id } });
                if (new Set(images.map(i => i.position)).size !== images.length)
                    throw new ApiError(400, 'VALIDATION', 'Posições de imagens devem ser únicas.');
            }
            if (compatibilities)
                await tx.productCompatibility.deleteMany({ where: { productId: old.id } });
            const category = data.categoryId ? await tx.category.findUnique({ where: { id: data.categoryId } }) : null;
            const metadata = {
                ...(old.metadata as any), ...(data.categoryId !== undefined ? { categoria: category?.slug || '' } : {}), ...(compatibilities?.length?{compatibilidadePendente:false}:{})
            };
            const p = await tx.product.update({
                where: { id: old.id }, data: {
                    ...data, metadata, ...(images ? { images: { create: images } } : {}), ...(compatibilities ? { compatibilities: { create: compatibilities } } : {})
                }, include: productInclude
            });
            await audit(tx, s.userId, 'PRODUCT_UPDATED', 'Product', p.id, {
                fields: Object.keys(data), oldPriceCents: old.priceCents, priceCents: p.priceCents, imageCount: images?.length ?? null, compatibilityCount: compatibilities?.length ?? null
            });
            return p;
        });
        return { product: {
                ...publicProduct(product), categoryId: product.categoryId, category: product.category
            } };
    });
    app.delete('/api/admin/products/:id', limited, async (req) => {
        await admin(req);
        const data = secureBody.parse(req.body);
        const s = await sensitive(req, data.currentPassword);
        await transaction(async (tx) => {
            const result = await tx.product.updateMany({
                where: { id: id(req) }, data: { active: false }
            });
            if (!result.count)
                throw new ApiError(404, 'NOT_FOUND', 'Produto não encontrado.');
            await audit(tx, s.userId, 'PRODUCT_DISABLED', 'Product', id(req), {});
        });
        return { ok: true };
    });
    app.get('/api/admin/categories', async (req) => {
        await admin(req);
        return { categories: await db.category.findMany({
                orderBy: { name: 'asc' }, include: { _count: { select: { products: true } } }
            }) };
    });
    app.post('/api/admin/categories', limited, async (req, reply) => {
        await admin(req);
        const data = z.object({
            name: text, slug, active: z.boolean().optional(), imageUrl:imageUrl.nullable().optional(), currentPassword:currentPassword.optional()
        }).strict().parse(req.body);
        const s = await admin(req);
        const { currentPassword: _, ...values } = data;
        const category = await transaction(async (tx) => {
            const c = await tx.category.create({ data: values });
            await audit(tx, s.userId, 'CATEGORY_CREATED', 'Category', c.id, {
                name: c.name, slug: c.slug
            });
            return c;
        });
        return reply.code(201).send({ category });
    });
    app.patch('/api/admin/categories/:id', limited, async (req) => {
        await admin(req);
        const data = z.object({
            name: text.optional(), slug: slug.optional(), active: z.boolean().optional(), imageUrl:imageUrl.nullable().optional(), currentPassword:currentPassword.optional()
        }).strict().parse(req.body);
        const s = await admin(req);
        const { currentPassword: _, ...values } = data;
        const category = await transaction(async (tx) => {
            const previous = await tx.category.findUnique({ where: { id: id(req) } });
            if (!previous)
                throw new ApiError(404, 'NOT_FOUND', 'Categoria não encontrada.');
            const c = await tx.category.update({
                where: { id: previous.id }, data: values
            });
            if (c.slug !== previous.slug) {
                await tx.$executeRaw`UPDATE "Product" SET metadata=jsonb_set(metadata,'{categoria}',to_jsonb(${c.slug}::text)), "updatedAt"=CURRENT_TIMESTAMP WHERE "categoryId"=${c.id}`;
            }
            await audit(tx, s.userId, 'CATEGORY_UPDATED', 'Category', c.id, { fields: Object.keys(values) });
            return c;
        });
        return { category };
    });
    app.delete('/api/admin/categories/:id', limited, async (req) => {
        await admin(req);
        const data = secureBody.parse(req.body);
        const s = await sensitive(req, data.currentPassword);
        await transaction(async (tx) => {
            const c = await tx.category.updateMany({
                where: { id: id(req) }, data: { active: false }
            });
            if (!c.count)
                throw new ApiError(404, 'NOT_FOUND', 'Categoria não encontrada.');
            await audit(tx, s.userId, 'CATEGORY_DISABLED', 'Category', id(req), {});
        });
        return { ok: true };
    });
    function orderProductFilter(q:string){return {OR:[{name:{contains:q,mode:'insensitive' as const}},{sku:{contains:q,mode:'insensitive' as const}}]}}
    app.get('/api/admin/operations',async req=>{
        await admin(req);
        const [rules,totals,paid]=await Promise.all([
            policy(db),
            db.$queryRaw<{participants:number;earned:number;redeemed:number}[]>`
              SELECT count(DISTINCT "userId")::int participants,
               coalesce(sum(amount) FILTER(WHERE kind IN ('earn','undo-earn')),0)::int earned,
               count(*) FILTER(WHERE kind='spend' AND NOT EXISTS
                 (SELECT 1 FROM "Points" r WHERE r."orderId"=p."orderId" AND r.kind='undo-spend'))::int redeemed FROM "Points" p`,
            db.order.aggregate({where:{paymentStatus:'PAID',status:{not:'CANCELLED'}},_sum:{rewardDiscount:true}}),
        ]);
        return {rules,summary:{...totals[0],discountCents:paid._sum.rewardDiscount||0}};
    })
    app.put('/api/admin/operations',limited,async req=>{
        const s=await admin(req)
        const data=z.object({rules,previous:rules,currentPassword:currentPassword.optional()}).strict().parse(req.body)
        if(Object.keys(data.rules).some(k=>!['pickup','delivery','zone','operational'].includes(k)&&(data.rules as any)[k]!== (data.previous as any)[k]))await sensitive(req,data.currentPassword||'')
        await transaction(async tx=>{
            await tx.$queryRaw`SELECT pg_advisory_xact_lock(730110)::text`
            if(JSON.stringify(await policy(tx))!==JSON.stringify(data.previous))throw new ApiError(409,'CHANGED','Configuração alterada. Atualize a página.')
            const value=JSON.stringify(data.rules)
            await tx.storeSetting.upsert({where:{key:'operations'},create:{key:'operations',value},update:{value}})
            await audit(tx,s.userId,'RULES_UPDATED','StoreSetting','operations',{value})
        })
        return {ok:true}
    })
    app.get('/api/staff/queue',async req=>{
        await staff(req)
        const start=new Date(new Date(Date.now()-10800000).toISOString().slice(0,10)+'T03:00:00Z')
        const base={fulfillmentType:'PICKUP' as const,status:{in:['PENDING','READY','CONFIRMED'] as any}}
        const select={id:true,orderNumber:true,createdAt:true,updatedAt:true,status:true,paymentStatus:true,totalCents:true,guestName:true,user:{select:{name:true}},items:{select:{quantity:true,nameSnapshot:true}}}
        const where={...base,createdAt:{gte:start}};
        const [first,older]=await Promise.all([
          db.order.findMany({where,select,take:11,orderBy:[{createdAt:'asc'},{id:'asc'}]}),
          db.order.findMany({where:{...base,createdAt:{lt:start}},select,take:30,orderBy:[{createdAt:'asc'},{id:'asc'}]}),
        ]);
        const orders=first.slice(0,10)
        const recent=first.length>10?await db.order.findMany({where,select,take:30,orderBy:{createdAt:'desc'}}):first.reverse()
        return {orders,recent,older}
    })
    app.get('/api/admin/last-zero',async req=>{
        await admin(req)
        const last=await db.adminAudit.findFirst({where:{action:{in:['ZERO','RESTORE']}},orderBy:{createdAt:'desc'},select:{action:true,id:true}})
        return {last:last?.action==='ZERO'?last.id:null}
    })
    app.get('/api/admin/selection',async req=>{
        await admin(req)
        const {q}=pagination(req.query),filter=(req.query as any).stockStatus
        const products=await db.product.findMany({where:{...(q?orderProductFilter(q):{}),...(filter==='low'?{stock:{gt:0,lte:5}}:filter==='out'?{stock:0}:{})},select:{id:true,name:true,stock:true,updatedAt:true},orderBy:{name:'asc'}})
        const reserved=await db.orderItem.groupBy({by:['productId'],where:{order:{status:{in:['PENDING','CONFIRMED','READY','SHIPPED']}}},_sum:{quantity:true}})
        const counts=new Map(reserved.map(x=>[x.productId,x._sum.quantity]))
        const last=await db.adminAudit.findFirst({where:{action:{in:['ZERO','RESTORE']}},orderBy:{createdAt:'desc'}})
        return {products:products.map(p=>({...p,reserved:counts.get(p.id)||0})),last:last?.action==='ZERO'?last.id:null}
    })
    app.post('/api/admin/inventory',{...limited,bodyLimit:1048576},async req=>{
        await admin(req)
        const data=z.object({currentPassword,confirm:z.literal(true),restore:text.optional(),items:z.array(z.object({id:text,stock:z.number().int(),updatedAt:z.iso.datetime()})).min(1).max(5000).optional()}).parse(req.body)
        const s=await sensitive(req,data.currentPassword)
        return transaction(async tx=>{
            const source=data.restore?await tx.adminAudit.findFirst({where:{id:data.restore,action:'ZERO'}}):null
            const items:{id:string,stock:number,updatedAt:string}[]=data.restore?(source?.details as any)?.items:data.items
            if(!items?.length||new Set(items.map(i=>i.id)).size!==items.length)throw new ApiError(400,'INVALID','Seleção inválida.')
            const chosen=items.filter(i=>i.stock>0)
            const payload=JSON.stringify(chosen)
            const changed=await tx.$queryRaw<{id:string,stock:number,updatedAt:string}[]>`
                WITH selected AS (
                    SELECT * FROM jsonb_to_recordset(${payload}::jsonb)
                    AS v(id text, stock integer, "updatedAt" timestamp)
                ), updated AS (
                    UPDATE "Product" p SET stock=CASE WHEN ${!!source} THEN v.stock ELSE 0 END,
                    "updatedAt"=greatest(timezone('UTC',clock_timestamp())::timestamp(3),v."updatedAt"+interval '1 millisecond')
                    FROM selected v WHERE p.id=v.id AND p."updatedAt"=v."updatedAt"
                    AND p.stock=CASE WHEN ${!!source} THEN 0 ELSE v.stock END
                    RETURNING p.id,v.stock,to_char(p."updatedAt",'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS "updatedAt"
                ) SELECT * FROM updated`
            if(changed.length!==chosen.length)throw new ApiError(409,'CHANGED','Houve outras movimentações. Nenhum saldo foi alterado.')
            await tx.adminAudit.createMany({data:changed.map(item=>{
                const before=source?0:item.stock,after=source?item.stock:0
                return {actorId:s.userId,action:'STOCK_ADJUSTED',entityType:'Product',entityId:item.id,details:{before,after,delta:after-before,reason:source?'Recuperação':'Zeramento'}}
            })})
            if(!changed.length)throw new ApiError(422,'EMPTY','Nenhuma unidade disponível.')
            const event=await tx.adminAudit.create({data:{actorId:s.userId,action:source?'RESTORE':'ZERO',entityType:'Inventory',entityId:source?.id||'all',details:{items:changed}}})
            return {id:event.id}
        })
    })
    app.post('/api/admin/delivery/:id/cancel',limited,async req=>{
        const body=z.object({currentPassword,reason:text.min(3)}).parse(req.body)
        const s=await sensitive(req,body.currentPassword)
        return transaction(async tx=>{
            const orderId=id(req)
            const result=await tx.order.updateMany({where:{id:orderId,fulfillmentType:'DELIVERY',status:{in:['PENDING','CONFIRMED','READY']},stockRestoredAt:null,paymentStatus:'PENDING'},data:{status:'CANCELLED',stockRestoredAt:new Date()}})
            if(!result.count)throw new ApiError(409,'CHANGED','Pedido indisponível para cancelamento.')
            await tx.$executeRaw`UPDATE "Product" p SET stock=p.stock+i.quantity,"updatedAt"=CURRENT_TIMESTAMP FROM "OrderItem" i WHERE p.id=i."productId" AND i."orderId"=${orderId}`
            await tx.orderEvent.create({data:{orderId,actorId:s.userId,type:'CANCELLED_STOCK_RETURNED',details:{reason:body.reason}}})
            return {ok:true}
        })
    })
    app.post('/api/admin/delivery/:id',limited,async req=>{
        const input=z.object({currentPassword,method:z.enum(['CASH','CARD','PIX'])}).parse(req.body)
        const s=await sensitive(req,input.currentPassword)
        return transaction(async tx=>{
            const idOrder=id(req)
            const changed=await tx.order.updateMany({where:{id:idOrder,fulfillmentType:'DELIVERY',status:{in:['PENDING','READY','CONFIRMED']},paymentStatus:'PENDING'},data:{status:'COMPLETED',paymentStatus:'PAID',paymentMethod:input.method}})
            if(!changed.count)throw new ApiError(409,'CHANGED','Confira a situação do pedido.')
            const order=await tx.order.findUniqueOrThrow({where:{id:idOrder}})
            await tx.counterPayment.create({data:{orderId:idOrder,employeeId:s.userId,method:input.method,amountCents:order.totalCents}})
            await tx.orderEvent.create({data:{orderId:idOrder,type:'DELIVERED',actorId:s.userId,details:{method:input.method}}})
            return {ok:true}
        })
    })
    app.get('/api/admin/stock', async (req) => {
        await admin(req);
        const p = pagination(req.query);
        const stockStatus=z.enum(['all','low','out']).default('all').parse((req.query as any)?.stockStatus);
        const where={...(p.q?{OR:[{name:{contains:p.q,mode:'insensitive' as const}},{sku:{contains:p.q,mode:'insensitive' as const}}]}:{}),...(stockStatus==='low'?{stock:{gt:0,lte:5}}:stockStatus==='out'?{stock:0}:{})};
        const [inventory,lowStock,outOfStock,total,products,movements]=await Promise.all([db.product.aggregate({_count:true,_sum:{stock:true}}),db.product.count({where:{stock:{gt:0,lte:5}}}),db.product.count({where:{stock:0}}),db.product.count({where}),db.product.findMany({
                where,
                select: {
                    id: true, name: true, sku: true, priceCents:true, stock: true, active: true,
                    category: { select: { slug: true, name: true } },
                    images: { orderBy: { position: 'asc' }, take: 1, select: { imageUrl: true } }
                }, orderBy: [{ stock: 'asc' },{id:'asc'}], take: p.take, skip: p.skip
            }), db.adminAudit.findMany({
                where: { action: 'STOCK_ADJUSTED' }, orderBy: { createdAt: 'desc' }, take: 50, include: { actor: { select: {
                            id: true, name: true
                        } } }
            })
        ]);return {summary:{totalProducts:inventory._count,totalUnits:inventory._sum.stock||0,lowStock,outOfStock,lowStockThreshold:5},
            total,products,movements};
    });
    app.post('/api/admin/stock/:id', limited, async (req) => {
        await admin(req);
        const data = z.object({
            delta: z.number().int().min(-1000000).max(1000000).refine(n => n !== 0), expectedStock: z.number().int().min(0).max(1000000).optional(), reason: z.string().trim().min(3).max(300), currentPassword:currentPassword.optional()
        }).strict().parse(req.body);
        const s = await admin(req);
        const product = await transaction(async (tx) => {
            const rows = await tx.$queryRaw<any[]> `SELECT id,stock FROM "Product" WHERE id=${id(req)} FOR UPDATE`;
            if (!rows[0])
                throw new ApiError(404, 'NOT_FOUND', 'Produto não encontrado.');
            const before = rows[0].stock;
            if (data.expectedStock !== undefined && before !== data.expectedStock)
                throw new ApiError(409, 'STOCK_CHANGED', 'O saldo mudou. Recarregue o estoque antes de tentar novamente.');
            const after = before + data.delta;
            if (after < 0 || after > 1000000)
                throw new ApiError(422, 'INVALID_STOCK', 'O ajuste produziria estoque inválido.');
            const p = await tx.product.update({
                where: { id: id(req) }, data: { stock: after }
            });
            await audit(tx, s.userId, 'STOCK_ADJUSTED', 'Product', p.id, {
                before, after, delta: data.delta, reason: data.reason
            });
            return {
                id: p.id, stock: p.stock
            };
        });
        return { product };
    });
    const orderInclude = {
        items: true, user: { select: {
                id: true, name: true, email: true, phone: true
            } }, counterPayment: { include: { employee: { select: {
                        id: true, name: true
                    } } } }, events: {
            orderBy: { createdAt: 'asc' as const }, include: { actor: { select: {
                        id: true, name: true
                    } } }
        }
    };
    app.get('/api/admin/orders', async (req) => {
        await admin(req);
        const p = pagination(req.query);
        const where = {
            ...(p.status ? { status: p.status } : {}), ...orderSearch(p.q)
        };
        return {
            orders: (await db.order.findMany({
                where, include: orderInclude, orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip
            })).map(safeOrder), total: await db.order.count({ where })
        };
    });
    app.get('/api/admin/orders/:id', async (req) => {
        await admin(req);
        const order = await db.order.findUnique({
            where: { id: id(req) }, include: orderInclude
        });
        if (!order)
            throw new ApiError(404, 'NOT_FOUND', 'Pedido não encontrado.');
        return { order: { ...safeOrder(order), pickupRecoveryRequired: pickupRecoveryRequired(order,secret,recovery) } };
    });
    app.post('/api/admin/orders/:id/reissue-pickup', limited, async req => {
        await admin(req);
        if (!recovery) throw new ApiError(404,'NOT_FOUND','Recuperação indisponível.');
        const data = z.object({
            currentPassword, verifiedInPerson: z.literal(true),
            reference: z.string().trim().regex(/^[A-Za-z0-9-]{4,60}$/),
        }).strict().parse(req.body);
        const owner = await sensitive(req,data.currentPassword);
        return transaction(async tx => {
            const orderId = id(req);
            const [order] = await tx.$queryRaw<{ id:string; userId:string|null; fulfillmentType:string; status:string;
                pickedUpAt:Date|null; pickupCodeEncrypted:string|null; pickupCodeHash:string|null }[]>`
                SELECT id,"userId","fulfillmentType",status,"pickedUpAt","pickupCodeEncrypted","pickupCodeHash"
                FROM "Order" WHERE id=${orderId} FOR UPDATE`;
            if (!order?.userId || !order.pickupCodeHash || !pickupRecoveryRequired(order,secret,true))
                throw new ApiError(409,'PICKUP_RECOVERY_UNAVAILABLE','Este pedido não está aguardando recuperação.');
            const retired = await tx.pickupCodeReservation.updateMany({
                where:{codeHash:order.pickupCodeHash,orderId,consumedAt:null},
                data:{orderId:null,consumedAt:new Date()},
            });
            if (retired.count !== 1)
                throw new ApiError(409,'PICKUP_RECOVERY_UNAVAILABLE','A reserva original precisa ser conferida.');
            const replacement = await reservePickupCode(tx,secret);
            await tx.pickupCodeReservation.update({where:{codeHash:replacement.codeHash},data:{orderId}});
            await tx.order.update({where:{id:orderId},data:{
                pickupCodeHash:replacement.codeHash,pickupCodeEncrypted:replacement.encrypted,
                pickupAttempts:0,pickupLockedUntil:null,
            }});
            await tx.orderEvent.create({data:{
                orderId,actorId:owner.userId,type:'PICKUP_CODE_REISSUED_AFTER_SECRET_LOSS',
                details:{verification:'in_person',reference:data.reference},
            }});
            return {pickupCode:decrypt(replacement.encrypted,secret)};
        });
    });
    app.patch('/api/admin/orders/:id/status', limited, async (req) => {
        await admin(req);
        const data = z.object({
            status: z.enum(['CONFIRMED', 'READY']), currentPassword: currentPassword.optional()
        }).strict().parse(req.body);
        const s = await admin(req);
        const order = await transaction(async (tx) => {
            const rows = await tx.$queryRaw<any[]> `SELECT id,status,"pickedUpAt" FROM "Order" WHERE id=${id(req)} FOR UPDATE`;
            const old = rows[0];
            if (!old)
                throw new ApiError(404, 'NOT_FOUND', 'Pedido não encontrado.');
            if (old.pickedUpAt || !['PENDING', 'CONFIRMED', 'READY'].includes(old.status) || data.status === 'CONFIRMED' && old.status === 'READY')
                throw new ApiError(409, 'INVALID_TRANSITION', 'Esta mudança de preparação não é permitida.');
            const o = await tx.order.update({
                where: { id: old.id }, data: { status: data.status }, include: orderInclude
            });
            if (old.status !== data.status) {
                await tx.orderEvent.create({ data: {
                        orderId: old.id, actorId: s.userId, type: 'PREPARATION_STATUS', details: {
                            from: old.status, to: data.status
                        }
                    } });
                await audit(tx, s.userId, 'ORDER_PREPARATION', 'Order', old.id, {
                    from: old.status, to: data.status
                });
            }
            return o;
        });
        return { order: safeOrder(order) };
    });
    app.get('/api/admin/payments', async (req) => {
        await admin(req);
        const p = pagination(req.query);
        return { payments: await db.counterPayment.findMany({
                orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip, include: {
                    order: { select: {
                            id: true, orderNumber: true
                        } }, employee: { select: {
                            id: true, name: true
                        } }
                }
            }) };
    });
    app.get('/api/admin/pickups', async (req) => {
        await admin(req);
        const p = pagination(req.query);
        return { orders: (await db.order.findMany({
                where: { fulfillmentType: 'PICKUP' }, orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip, include: {
                    user: { select: {
                            id: true, name: true
                        } }, pickedUpBy: { select: {
                            id: true, name: true
                        } }
                }
            })).map(safeOrder) };
    });
    app.get('/api/admin/customers', async (req) => {
        await admin(req);
        const p = pagination(req.query);
        const where = {
            role: 'CUSTOMER' as const, ...(p.q ? { OR: [{ name: {
                            contains: p.q, mode: 'insensitive' as const
                        } }, {phone:{contains:p.q}}, { email: {
                            contains: p.q, mode: 'insensitive' as const
                        } }] } : {})
        };
        return {
            customers: await db.user.findMany({
                where, select: {
                    ...userSelect,orders:{where:{paymentStatus:'PAID'},orderBy:{createdAt:'desc'},take:1,select:{createdAt:true}}, _count: { select: { orders: true } }
                }, take: p.take, skip: p.skip, orderBy: { name: 'asc' }
            }), total: await db.user.count({ where })
        };
    });
    app.get('/api/admin/customers/:id', async (req) => {
        await admin(req);
        const customer = await db.user.findFirst({
            where: {
                id: id(req), role: 'CUSTOMER'
            }, select: userSelect
        });
        if (!customer)
            throw new ApiError(404, 'NOT_FOUND', 'Cliente não encontrado.');
        return {
            customer,points:(await balance(db,customer.id)).balance,
            totalOrders:await db.order.count({where:{userId:customer.id}}),
            spentCents:(await db.order.aggregate({where:{userId:customer.id,paymentStatus:'PAID',status:{not:'CANCELLED'}},_sum:{totalCents:true}}))._sum.totalCents||0,
            orders: (await db.order.findMany({
                where: { userId: customer.id }, orderBy: { createdAt: 'desc' }, take: 50, include: { items: true, counterPayment:{select:{amountCents:true}},events:{where:{type:'COUNTER_PAYMENT'},select:{type:true,details:true}} }
            })).map(safeOrder)
        };
    });
    app.get('/api/admin/employees', async (req) => {
        await admin(req);
        const p=pagination(req.query);
        const former=await db.adminAudit.findMany({
            where:{action:'EMPLOYEE_ROLE_CHANGED',entityType:'User',details:{path:['from'],equals:'STAFF'}},
            select:{entityId:true},distinct:['entityId'],
        });
        const staffRoles:Prisma.UserWhereInput={OR:[{role:'STAFF'},{role:'CUSTOMER',id:{in:former.map(row=>row.entityId)}}]};
        const team:Prisma.UserWhereInput={OR:[{role:'ADMIN'},staffRoles]};
        const where:Prisma.UserWhereInput={AND:[team,p.q?{OR:[{name:{contains:p.q,mode:'insensitive'}},{email:{contains:p.q,mode:'insensitive'}}]}:{}]};
        const [employees,total,staff,activeStaff,admins,devices]=await Promise.all([
            db.user.findMany({where, select:userSelect, orderBy:[{role:'asc'},{name:'asc'}], take:p.take,skip:p.skip}),
            db.user.count({where}),db.user.count({where:staffRoles}),db.user.count({where:{role:'STAFF'}}),
            db.user.count({where:{role:'ADMIN'}}),db.counterTerminal.count({where:{revokedAt:null,expiresAt:{gt:new Date()}}}),
        ]);
        return {employees,total,summary:{staff,activeStaff,admins,devices}};
    });
    app.get('/api/admin/employees/find', async (req) => {
        await admin(req);
        const { email } = z.object({ email: z.email().transform(v => v.toLowerCase()) }).parse(req.query);
        const user = await db.user.findUnique({
            where: { email }, select: userSelect
        });
        if (!user)
            throw new ApiError(404, 'NOT_FOUND', 'Conta não encontrada. O funcionário deve cadastrar sua própria conta primeiro.');
        return { user };
    });
    app.patch('/api/admin/employees/:id', limited, async (req) => {
        await admin(req);
        const data = z.object({
            role: z.enum(['STAFF', 'CUSTOMER']), currentPassword
        }).strict().parse(req.body);
        const s = await sensitive(req, data.currentPassword);
        const employee = await transaction(async (tx) => {
            const old = await tx.user.findUnique({ where: { id: id(req) } });
            if (!old || old.role === 'ADMIN' || old.id === s.userId)
                throw new ApiError(409, 'ACCOUNT_UNAVAILABLE', 'Esta conta não pode ser alterada por esta operação.');
            const user = await tx.user.update({
                where: { id: old.id }, data: { role: data.role }, select: userSelect
            });
            await tx.session.updateMany({
                where: {
                    userId: old.id, revokedAt: null
                }, data: { revokedAt: new Date() }
            });
            await audit(tx, s.userId, 'EMPLOYEE_ROLE_CHANGED', 'User', old.id, {
                from: old.role, to: data.role
            });
            return user;
        });
        return { employee };
    });
    app.get('/api/admin/coupons', async (req) => {
        await admin(req);
        const p=pagination(req.query);
        const where:Prisma.CouponWhereInput=p.q?{code:{contains:p.q,mode:'insensitive'}}:{};
        return { coupons: await db.coupon.findMany({
                where,take:p.take,skip:p.skip, orderBy: { code: 'asc' }, include: { _count: { select: { redemptions: true } } }
            }),total:await db.coupon.count({where}),
            summary:await (async()=>{
                const now=new Date();
                const [active,used,expired,discount]=await Promise.all([
                    db.coupon.count({where:{active:true,AND:[{OR:[{startsAt:null},{startsAt:{lte:now}}]},{OR:[{expiresAt:null},{expiresAt:{gt:now}}]}]}}),
                    db.coupon.count({where:{redemptions:{some:{}}}}),
                    db.coupon.count({where:{expiresAt:{lte:now}}}),
                    db.order.aggregate({where:{status:{not:'CANCELLED'}, paymentStatus:'PAID',redemption:{isNot:null}},_sum:{discountCents:true,rewardDiscount:true}}),
                ]);
                return {active,used,expired,discountCents:(discount._sum.discountCents||0)-(discount._sum.rewardDiscount||0)};
            })(),
        };
    });
    app.post('/api/admin/coupons', limited, async (req, reply) => {
        await admin(req);
        const data = couponInput.strict().parse(req.body);
        validateCoupon(data);
        const s = await admin(req);
        const { currentPassword: _, ...values } = data;
        const coupon = await transaction(async (tx) => {
            const c = await tx.coupon.create({ data: values });
            await audit(tx, s.userId, 'COUPON_CREATED', 'Coupon', c.id, { code: c.code });
            return c;
        });
        return reply.code(201).send({ coupon });
    });
    app.patch('/api/admin/coupons/:id', limited, async (req) => {
        await admin(req);
        const data = couponInput.partial().strict().parse(req.body);
        const s = await admin(req);
        const { currentPassword: _, ...values } = data;
        const coupon = await transaction(async (tx) => {
            const old = await tx.coupon.findUnique({ where: { id: id(req) } });
            if (!old)
                throw new ApiError(404, 'NOT_FOUND', 'Cupom não encontrado.');
            validateCoupon({
                ...old, ...values
            });
            const c = await tx.coupon.update({
                where: { id: old.id }, data: values
            });
            await audit(tx, s.userId, 'COUPON_UPDATED', 'Coupon', c.id, { fields: Object.keys(values) });
            return c;
        });
        return { coupon };
    });
    app.delete('/api/admin/coupons/:id', limited, async (req) => {
        await admin(req);
        const data = secureBody.parse(req.body);
        const s = await sensitive(req, data.currentPassword);
        await transaction(async (tx) => {
            const c = await tx.coupon.updateMany({
                where: { id: id(req) }, data: { active: false }
            });
            if (!c.count)
                throw new ApiError(404, 'NOT_FOUND', 'Cupom não encontrado.');
            await audit(tx, s.userId, 'COUPON_DISABLED', 'Coupon', id(req), {});
        });
        return { ok: true };
    });
    app.get('/api/admin/reports', async (req) => {
        await admin(req);
        const [summary, statuses, payments, topProducts] = await Promise.all([db.order.aggregate({
                _sum: {
                    subtotalCents: true, discountCents: true, totalCents: true
                }, _count: true
            }), db.order.groupBy({
                by: ['status'], _count: true, _sum: { totalCents: true }
            }), db.counterPayment.groupBy({
                by: ['method'], _count: true, _sum: { amountCents: true }
            }), db.orderItem.groupBy({
                by: ['productId', 'nameSnapshot'], _sum: {
                    quantity: true, totalCents: true
                }, orderBy: { _sum: { quantity: 'desc' } }, take: 10
            })]);
        return {
            summary, statuses, payments, topProducts, notice: 'Totais de pedidos incluem pedidos pendentes/cancelados. Valores recebidos são somente pagamentos presenciais registrados.'
        };
    });
    app.get('/api/admin/settings', async (req) => {
        await admin(req);
        return { settings: await companySettings(db,true) };
    });
    app.patch('/api/admin/settings', limited, async (req) => {
        await admin(req);
        const data = z.object({
            settings: z.object({
                name: text.optional(), legalName:text.optional(), cnpj:z.string().regex(/^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/).optional(), stateRegistration:z.string().trim().max(30).optional(), segment:text.optional(), number:text.optional(), complement:z.string().trim().max(200).optional(), whatsapp:z.string().max(30).optional(), phone: z.string().max(30).optional(), email: z.email().optional(), address: z.string().trim().max(500).optional(), openingHours: z.string().trim().max(500).optional(), city: text.optional(), state: z.string().regex(/^[A-Z]{2}$/).optional(), zipCode: z.string().regex(/^\d{5}-?\d{3}$/).optional(), neighborhood: text.optional(), addressConfirmed:z.enum(['true','false']).optional(), pixKey:z.string().trim().max(77).optional(),latitude:z.string().regex(/^(-?\d{1,2}(?:\.\d{1,7})?)?$/).refine(v=>Math.abs(Number(v))<=90).optional(),longitude:z.string().regex(/^(-?\d{1,3}(?:\.\d{1,7})?)?$/).refine(v=>Math.abs(Number(v))<=180).optional()
            }).strict(), currentPassword:currentPassword.optional()
        }).strict().parse(req.body);
        const s = data.settings.pixKey!==undefined?await sensitive(req,data.currentPassword||""):await admin(req);
        await transaction(async (tx) => {
            const settings=data.settings;
            if((settings.latitude===undefined)!==(settings.longitude===undefined)||Boolean(settings.latitude)!==Boolean(settings.longitude))
                throw new ApiError(400,'LOCATION_PAIR_REQUIRED','Informe latitude e longitude juntas.');
            if(settings.latitude===undefined){
                const addressKeys=['address','number','complement','neighborhood','city','state','zipCode'] as const;
                const before=await companySettings(tx);
                if(addressKeys.some(key=>settings[key]!==undefined&&settings[key]!==before[key])){
                    settings.latitude='';settings.longitude='';
                    if(settings.addressConfirmed===undefined)settings.addressConfirmed='false';
                }
            }
            for (const [key, value] of Object.entries(data.settings))
                if (value !== undefined)
                    await tx.storeSetting.upsert({
                        where: { key }, create: {
                            key, value
                        }, update: { value }
                    });
            await audit(tx, s.userId, 'STORE_SETTINGS_UPDATED', 'StoreSetting', 'store', { keys: Object.keys(data.settings) });
        });
        return { settings: await companySettings(db,true) };
    });
    app.get('/api/admin/audit', async (req) => {
        await admin(req);
        const p = pagination(req.query);
        return { events: await db.adminAudit.findMany({
                take: p.take, skip: p.skip, orderBy: { createdAt: 'desc' }, include: { actor: { select: {
                            id: true, name: true
                        } } }
            }) };
    });
    const staffOrderSelect={guestName:true,id:true,orderNumber:true,status:true,paymentStatus:true,fulfillmentType:true,totalCents:true,createdAt:true,pickedUpAt:true,user:{select:{name:true}},_count:{select:{items:true}}} as const;
    app.get('/api/staff/dashboard',async req=>{
        await staff(req);
        const where={fulfillmentType:'PICKUP' as const};
        const [pending,ready,completed,recentOrders]=await Promise.all([
            db.order.count({where:{...where,status:{in:['PENDING','CONFIRMED']}}}),
            db.order.count({where:{...where,status:'READY'}}),
            db.order.count({where:{...where,status:'COMPLETED'}}),
            db.order.findMany({where,select:staffOrderSelect,take:6,orderBy:{createdAt:'desc'}})
        ]);
        return {metrics:{pending,ready,completed},recentOrders};
    });
    app.get('/api/staff/customers',async req=>{
        await staff(req);const p=pagination(req.query);
        const where={orders:{some:{fulfillmentType:'PICKUP' as const}},...(p.q?{OR:[{name:{contains:p.q,mode:'insensitive' as const}},{phone:{contains:p.q}}]}:{})};
        const [customers,total]=await Promise.all([db.user.findMany({where,select:{id:true,name:true,phone:true,_count:{select:{orders:true}}},take:p.take,skip:p.skip,orderBy:{name:'asc'}}),db.user.count({where})]);
        return {customers,total};
    });
    app.get('/api/staff/pickups',async req=>{
        await staff(req);const p=pagination(req.query);
        const where:Prisma.OrderWhereInput={fulfillmentType:'PICKUP',status:p.status||{in:['PENDING','CONFIRMED','READY']},...orderSearch(p.q)};
        const [orders,total]=await Promise.all([db.order.findMany({where,select:staffOrderSelect,take:p.take,skip:p.skip,orderBy:{createdAt:'desc'}}),db.order.count({where})]);
        return {orders,total};
    });
    app.get('/api/staff/orders', async (req) => {
        await staff(req);
        const p = pagination(req.query);
        const where = {
            fulfillmentType: 'PICKUP' as const, ...(p.status ? { status: p.status } : { status: { in: ['PENDING', 'CONFIRMED', 'READY'] as any } }), ...orderSearch(p.q)
        };
        return { orders: await db.order.findMany({
                where, select: {
                    id: true, orderNumber: true, status: true, paymentStatus: true, fulfillmentType: true, totalCents: true, createdAt: true, pickedUpAt: true, guestName:true,user: { select: { name: true } }, _count: { select: { items: true } }
                }, orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip
            }) };
    });
    app.get('/api/staff/history', async (req) => {
        const s = await staff(req);
        const p = pagination(req.query);
        return { events: await db.orderEvent.findMany({
                where: {
                    ...(s.user.role === 'STAFF' ? { actorId: s.userId } : {}), type: { in: ['COUNTER_PAYMENT', 'PICKED_UP', 'CANCELLED_STOCK_RETURNED', 'PREPARATION_STATUS'] }
                }, select: {
                    id: true, type: true, createdAt: true, details: true, actor: { select: {
                            id: true, name: true
                        } }, order: { select: {
                            id: true, orderNumber: true, status: true, totalCents: true
                        } }
                }, orderBy: { createdAt: 'desc' }, take: p.take, skip: p.skip
            }) };
    });
    app.get('/api/staff/receipts/:id', async req => {
        const operator = await staff(req);
        const order = await db.order.findFirst({
            where: {
                id: id(req), fulfillmentType: 'PICKUP', paymentStatus: 'PAID',
                ...(operator.user.role === 'STAFF' ? {
                    OR: [{ pickedUpById: operator.userId }, { counterPayment: { employeeId: operator.userId } }]
                } : {})
            },
            select: {
                orderNumber: true, status: true, paymentStatus: true, paymentMethod: true,
                subtotalCents: true, discountCents: true, shippingCents: true, totalCents: true,
                createdAt: true, pickedUpAt: true, fulfillmentType: true, guestName: true, guestPhone: true,
                user: { select: { name: true, phone: true } },
                pickedUpBy: { select: { name: true } },
                items: { select: { nameSnapshot: true, quantity: true, unitPriceCents: true, totalCents: true } },
                events: { where: { type: 'CREATED_STOCK_RESERVED' }, select: { type: true, details: true }, take: 1 },
                counterPayment: { select: { createdAt: true, employee: { select: { name: true } } } }
            }
        });
        if (!order) throw new ApiError(404, 'NOT_FOUND', 'Comprovante não encontrado.');
        return { order };
    });
}
