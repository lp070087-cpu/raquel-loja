import {LOJA} from './dados.js';
import {api} from './api.js';
let carregamento;
export let enderecoPublicado = null;
/** Only public, allowlisted store information. Credentials never reach this API. */
export function carregarLoja() {
 if(carregamento)return carregamento;
 carregamento=(async()=>{
  try {
   const {settings}=await api('/store');
   if(!settings||typeof settings!=='object')return false;
   const has=key=>typeof settings[key]==='string'&&settings[key].trim();
   if(has('name'))LOJA.nome=settings.name;
   if(typeof settings.email==='string')LOJA.email=settings.email;
   for(const [key,target] of Object.entries({legalName:'razaoSocial',cnpj:'cnpj',stateRegistration:'ie',segment:'segmento'}))if(typeof settings[key]==='string')LOJA[target]=settings[key];
   if(has('phone')||has('whatsapp')){const contact=settings.whatsapp||settings.phone;const digits=contact.replace(/\D/g,'');if(digits.length>=10&&digits.length<=15){LOJA.whatsapp=digits.length<=11?'55'+digits:digits;LOJA.whatsappExibicao=contact;}}
   for(const [key,target] of Object.entries({address:'rua',number:'numero',complement:'complemento',neighborhood:'bairro',city:'cidade',state:'estado',zipCode:'cep'}))if(typeof settings[key]==='string')LOJA.endereco[target]=settings[key];
   if(has('city'))LOJA.cidade=settings.city;
   if(has('state'))LOJA.estado=settings.state;
   if(has('openingHours'))LOJA.horario=[{dia:'Atendimento',hora:settings.openingHours}];
   enderecoPublicado = {
     address:has('address'), number:has('number'), complement:has('complement'), latitude: has('latitude'), longitude: has('longitude'), cnpj:has('cnpj'),
     phone:has('phone'), whatsapp:has('whatsapp'), email:has('email'), neighborhood:has('neighborhood'), city:has('city'),
     state:has('state'), zipCode:has('zipCode'), hours:has('openingHours'),
     confirmed:settings.addressConfirmed==='true',
   };
   LOJA.enderecoConfirmado=settings.addressConfirmed==='true';
   LOJA.ponto=LOJA.enderecoConfirmado&&has('latitude')&&has('longitude')?{lat:Number(settings.latitude),lon:Number(settings.longitude)}:null;
   document.documentElement.dataset.loja='servidor';return true;
  } catch {document.documentElement.dataset.loja='padrao';return false;}
 })();
 return carregamento;
}
