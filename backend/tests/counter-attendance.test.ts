import Fastify from 'fastify';
import type { PrismaClient } from '@prisma/client';
import { expect, it, vi } from 'vitest';
import { registerCounter } from '../src/counter.js';
import { ApiError, encrypt } from '../src/domain.js';
import { pickupHash } from '../src/pickup.js';

it('shows legacy pickup details only to staff and blocks mismatched or legacy codes', async () => {
  const originalSecret='fixture-original-secret-for-old-order';
  const currentSecret='fixture-current-secret-for-new-order';
  const legacy={
    id:'old', fulfillmentType:'PICKUP', status:'PENDING', paymentStatus:'PENDING',
    pickupCodeHash:pickupHash('11111',originalSecret), pickupCodeEncrypted:encrypt('11111',originalSecret),
    user:{name:'Cliente Fictício'}, items:[{quantity:2}], totalCents:5000
  };
  const db={
    order:{findUnique:vi.fn(async()=>legacy),update:vi.fn()},
    pickupCodeReservation:{findUnique:vi.fn(async()=>({orderId:'different'}))},
    $queryRaw:vi.fn(async()=>[legacy]),
    $transaction:async(callback:(tx:unknown)=>unknown)=>callback(db)
  };
  const app=Fastify();
  app.setErrorHandler((error, _req, reply)=>{
    if(error instanceof ApiError)return reply.code(error.statusCode).send({code:error.code});
    return reply.send(error);
  });
  registerCounter(app,db as unknown as PrismaClient,async req=>{
    if(!req.headers['x-fixture-role'])throw new ApiError(401,'UNAUTHORIZED','Login required');
    return {user:{role:req.headers['x-fixture-role']}};
  },currentSecret,true);
  const url='/api/staff/orders/old/attendance',headers={'x-fixture-role':'STAFF'};
  try {
    expect((await app.inject(url)).statusCode).toBe(401);
    expect((await app.inject({url,headers:{'x-fixture-role':'CUSTOMER'}})).statusCode).toBe(403);
    expect(db.order.findUnique).not.toHaveBeenCalled();
    const details=await app.inject({url,headers});
    expect(details.statusCode).toBe(200);
    expect(details.json()).toMatchObject({pickupRecoveryRequired:true,order:{id:'old',totalCents:5000}});
    expect(details.json().order).not.toHaveProperty('pickupCodeHash');
    expect(details.json().order).not.toHaveProperty('pickupCodeEncrypted');
    const mismatched=await app.inject({method:'POST',url:'/api/staff/orders/lookup',headers,payload:{code:'22334',expectedOrderId:'old'}});
    expect(mismatched.statusCode).toBe(404);
    expect(db.$queryRaw).not.toHaveBeenCalled();
    const legacyPickup=await app.inject({method:'POST',url:'/api/staff/orders/old/complete',headers,payload:{code:'11111',method:'PIX',recipientConfirmed:true,receivedAndDelivered:true}});
    expect(legacyPickup.statusCode).toBe(409);
    expect(legacyPickup.json().code).toBe('PICKUP_RECOVERY_REQUIRED');
    expect(db.order.update).not.toHaveBeenCalled();
  } finally { await app.close(); }
});
