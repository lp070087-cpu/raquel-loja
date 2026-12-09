import {test} from 'node:test';
import assert from 'node:assert/strict';
globalThis.document={querySelector:()=>null};globalThis.location={hostname:'localhost'};
const {reciboHtml,reciboCSS}=await import('../assets/js/recibo.js');
const o={orderNumber:'DEMO-42',createdAt:'2026-12-09T12:00Z',paymentStatus:'PAID',status:'COMPLETED',paymentMethod:'PIX',pickedUpAt:'2026-12-09T12:01Z',items:[{nameSnapshot:'<produto>',quantity:2,unitPriceCents:500,totalCents:1000}],subtotalCents:1000,totalCents:1000};
test('cabeçalho, totais, escape, dimensões e títulos',()=>{const h=reciboHtml(o);for(const t of ['RM MOTOS','62.413.762/0001-77','1272588-92','630','53160-800','COMPROVANTE DE VENDA','&lt;produto&gt;','DOCUMENTO NÃO FISCAL'])assert.ok(h.includes(t),t);assert.match(reciboCSS,/Courier New/);assert.match(reciboCSS,/80mm/);assert.match(reciboHtml(o,'payment'),/COMPROVANTE DE PAGAMENTO/);assert.match(reciboHtml(o,'pickup'),/COMPROVANTE DE RETIRADA/);assert.match(reciboHtml(o,'copy'),/SEGUNDA VIA/);assert.match(reciboHtml({...o,status:'PENDING',paymentStatus:'PENDING'},'payment'),/COMPROVANTE DE PEDIDO/);});
test('preserva identidade do snapshot',()=>assert.match(reciboHtml({...o,company:{name:'LOJA ANTERIOR'}}),/LOJA ANTERIOR/));
