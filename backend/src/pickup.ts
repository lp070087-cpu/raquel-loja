import { createHmac, randomInt } from 'node:crypto';
import type { Prisma } from '@prisma/client';
import { ApiError, decrypt, encrypt, equal } from './domain.js';
export function generatePickupCode() { return randomInt(0,100000).toString().padStart(5,'0'); }
export function pickupHash(code:string,secret:string) {
  return createHmac('sha256',secret).update('raquel-pickup-v1:'+code).digest('hex');
}
export async function reservePickupCode(tx:Prisma.TransactionClient,secret:string,generate=generatePickupCode) {
  for(let i=0;i<128;i++) {
    const code=generate();
    if(!/^\d{5}$/.test(code)) throw new Error('INVALID_PICKUP_GENERATOR');
    const codeHash=pickupHash(code,secret);
    const result=await tx.pickupCodeReservation.createMany({data:[{codeHash}],skipDuplicates:true});
    if(result.count) return {codeHash,encrypted:encrypt(code,secret)};
  }
  throw new ApiError(503,'PICKUP_CODE_UNAVAILABLE','Não foi possível reservar um código. Contate a loja.');
}

// A legacy code remains on its original order until the administrator confirms the owner.
export function pickupRecoveryRequired(order: {
  fulfillmentType: string, status: string, pickedUpAt?: Date | null,
  pickupCodeEncrypted?: string | null, pickupCodeHash?: string | null
}, secret: string, recovery: boolean) {
  if (!recovery || order.fulfillmentType !== 'PICKUP' || order.pickedUpAt ||
      !['PENDING', 'CONFIRMED', 'READY'].includes(order.status) || !order.pickupCodeEncrypted) return false;
  try {
    const code = decrypt(order.pickupCodeEncrypted, secret);
    return !/^\d{5}$/.test(code) || !equal(pickupHash(code, secret), order.pickupCodeHash || '');
  } catch {
    return true;
  }
}
