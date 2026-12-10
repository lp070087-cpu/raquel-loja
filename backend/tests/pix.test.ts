import {describe,expect,it} from 'vitest';
import QRCode from 'qrcode';
import {buildPixPayload,isPixKey,pendingPixAmount} from '../src/pix.js';

function fields(payload:string){let offset=0;const out:Record<string,string>={};while(offset+4<=payload.length){const id=payload.slice(offset,offset+2),size=Number(payload.slice(offset+2,offset+4));if(!Number.isInteger(size)||offset+4+size>payload.length)break;out[id]=payload.slice(offset+4,offset+4+size);offset+=4+size;}return out;}
function crc16(value:string){let crc=0xffff;for(const byte of Buffer.from(value,'utf8')){crc^=byte<<8;for(let bit=0;bit<8;bit++)crc=crc&0x8000?(crc<<1)^0x1021:crc<<1;crc&=0xffff;}return crc.toString(16).toUpperCase().padStart(4,'0');}

describe('Pix BR Code',()=>{
 it.each([[10000,'100.00'],[15750,'157.50'],[35000,'350.00']])('encodes the exact order balance: %i cents',async(amountCents,amount)=>{
  const payload=buildPixPayload({key:'fixture@example.invalid',amountCents,merchantName:'RM MOTOS',city:'OLINDA',txid:'RQ-TEST-42'});
  const top=fields(payload),merchant=fields(top['26']),additional=fields(top['62']);
  expect(top['00']).toBe('01');expect(top['01']).toBe('11');expect(merchant['00']).toBe('BR.GOV.BCB.PIX');expect(merchant['01']).toBe('fixture@example.invalid');
  expect(top['54']).toBe(amount);expect(top['53']).toBe('986');expect(top['58']).toBe('BR');expect(top['59']).toBe('RM MOTOS');expect(top['60']).toBe('OLINDA');expect(additional['05']).toBe('RQTEST42');
  expect(payload.slice(-4)).toBe(crc16(payload.slice(0,-4)));
  expect(await QRCode.toDataURL(payload,{width:320,margin:2})).toMatch(/^data:image\/png;base64,/);
 });
 it('rejects missing keys and invalid or zero balances',()=>{
  expect(()=>buildPixPayload({key:' ',amountCents:100,merchantName:'RM MOTOS',city:'OLINDA'})).toThrow();
  expect(()=>buildPixPayload({key:'not a Pix key',amountCents:100,merchantName:'RM MOTOS',city:'OLINDA'})).toThrow();
  expect(()=>buildPixPayload({key:'fixture@example.invalid',amountCents:0,merchantName:'RM MOTOS',city:'OLINDA'})).toThrow();
  expect(()=>buildPixPayload({key:'fixture@example.invalid',amountCents:100,merchantName:'',city:'OLINDA'})).toThrow();
  expect(isPixKey('+5511999999999')).toBe(true);
 });
 it('calculates the remaining amount and stops when paid or canceled',()=>{
  const order={totalCents:15750,paymentStatus:'PENDING',status:'PENDING',events:[{details:{amountCents:2500}},{details:{amountCents:3250}}]};
  expect(pendingPixAmount(order)).toBe(10000);
  expect(pendingPixAmount({...order,counterPayment:{amountCents:15750}})).toBe(0);
  expect(pendingPixAmount({...order,paymentStatus:'PAID'})).toBe(0);
  expect(pendingPixAmount({...order,status:'CANCELLED'})).toBe(0);
 });
});
