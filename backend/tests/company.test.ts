import {afterEach,expect,it} from 'vitest';
import {companySettings} from '../src/company.js';

const previous=process.env.PIX_KEY;
afterEach(()=>{if(previous===undefined)delete process.env.PIX_KEY;else process.env.PIX_KEY=previous;});

it('keeps the Pix key out of public settings and lets admins manage it',async()=>{
 process.env.PIX_KEY='5511999999999';
 const db={storeSetting:{findMany:async()=>[]}} as any;
 const publicSettings=await companySettings(db);
 const adminSettings=await companySettings(db,true);
 expect('pixKey' in publicSettings).toBe(false);
 expect(adminSettings.pixKey).toBe('5511999999999');
 db.storeSetting.findMany=async()=>[{key:'pixKey',value:''}];
 expect((await companySettings(db,true)).pixKey).toBe('');
});
