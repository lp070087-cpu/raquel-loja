import type {Prisma} from '@prisma/client';
export const companyDefaults = {name:'RM MOTOS',legalName:'RM MOTOS LTDA',cnpj:'62.413.762/0001-77',stateRegistration:'1272588-92',segment:'PEÇAS E ACESSÓRIOS',address:'ESTRADA DE ÁGUAS COMPRIDAS',number:'630',complement:'',neighborhood:'ÁGUAS COMPRIDAS',city:'OLINDA',state:'PE',zipCode:'53160-800',addressConfirmed:'true',pixKey:''};
export const companyKeys = [...Object.keys(companyDefaults),'phone','whatsapp','email','openingHours','latitude','longitude'];
export async function companySettings(db: Pick<Prisma.TransactionClient,'storeSetting'>, includePixKey=false) {
 const keys=includePixKey?companyKeys:companyKeys.filter(key=>key!=='pixKey');
 const rows=await db.storeSetting.findMany({where:{key:{in:keys}}});
 const saved=Object.fromEntries(rows.map(s=>[s.key,s.value]));
 // A legacy address was stored as one string; the approved commercial address replaces it until separated fields are saved.
 if(!saved.address || /rua das meninas|699/i.test(saved.address)) for(const key of ['address','neighborhood','city','state','zipCode','addressConfirmed']) delete saved[key];
 if(saved.name && /^rm motos$/i.test(saved.name)) saved.name=companyDefaults.name;
 if(saved.name && /^moto peças$/i.test(saved.name)) delete saved.name;
 if(saved.phone?.replace(/\D/g,'')==='81900000000') delete saved.phone;
 if(saved.whatsapp?.replace(/\D/g,'')==='5581900000000') delete saved.whatsapp;
 if(saved.email==='contato@motopecas.com.br') delete saved.email;
 const settings={...companyDefaults,...saved};
 if(includePixKey&&!Object.prototype.hasOwnProperty.call(saved,'pixKey')&&process.env.PIX_KEY)settings.pixKey=process.env.PIX_KEY;
 if(!includePixKey){const {pixKey,...publicSettings}=settings;return publicSettings;}
 return settings;
}
