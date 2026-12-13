import {test} from 'node:test';
import assert from 'node:assert/strict';
globalThis.document={querySelector:()=>null};globalThis.location={hostname:'localhost'};
const {reciboHtml,reciboCSS,saldoPendente,reciboAcoes,telefoneWhatsApp}=await import('../assets/js/recibo.js');
const o={orderNumber:'DEMO-42',createdAt:'2026-12-09T12:00Z',paymentStatus:'PAID',status:'COMPLETED',paymentMethod:'PIX',pickedUpAt:'2026-12-09T12:01Z',items:[{nameSnapshot:'<produto>',quantity:2,unitPriceCents:500,totalCents:1000}],subtotalCents:1000,totalCents:1000};
test('cabeçalho, totais, escape, dimensões e títulos',()=>{const h=reciboHtml(o);for(const t of ['RM MOTOS','62.413.762/0001-77','1272588-92','630','53160-800','COMPROVANTE DE VENDA','&lt;produto&gt;'])assert.ok(h.includes(t),t);assert.equal(h.includes(['DOCUMENTO','N\u00c3O','FISCAL'].join(' ')),false);assert.doesNotMatch(h,/data-pix-qr/);assert.match(reciboCSS,/Courier New/);assert.match(reciboCSS,/80mm/);assert.match(reciboHtml(o,'payment'),/COMPROVANTE DE PAGAMENTO/);assert.match(reciboHtml(o,'pickup'),/COMPROVANTE DE RETIRADA/);assert.match(reciboHtml(o,'copy'),/SEGUNDA VIA/);assert.match(reciboHtml({...o,status:'PENDING',paymentStatus:'PENDING'},'payment'),/COMPROVANTE DE PEDIDO/);});
test('QR usa somente saldo pendente e não repete cobrança após pagamento',()=>{const partial={...o,paymentStatus:'PENDING',status:'PENDING',totalCents:10000,counterPayment:null,events:[{type:'COUNTER_PAYMENT',details:{amountCents:2500}}]};assert.equal(saldoPendente(partial),7500);assert.match(reciboHtml(partial,'copy'),/PAGUE COM PIX/);assert.match(reciboHtml(partial,'copy'),/VALOR:/);assert.equal(saldoPendente({...partial,paymentStatus:'PAID'}),0);assert.doesNotMatch(reciboHtml({...partial,paymentStatus:'PAID'}),/data-pix-qr/);});
test('preserva identidade do snapshot',()=>assert.match(reciboHtml({...o,company:{name:'LOJA ANTERIOR'}}),/LOJA ANTERIOR/));

test('cobrança antes da confirmação e sem QR em estados encerrados',()=>{const pending={...o,status:'PENDING',paymentStatus:'PENDING',pickedUpAt:null,totalCents:50480,events:[{type:'COUNTER_PAYMENT',details:{amountCents:20000}}]};assert.equal(saldoPendente(pending),30480);assert.match(reciboAcoes(pending),/Gerar cobrança Pix \/ PDF/);assert.match(reciboHtml(pending,'copy'),/304,80/);for(const state of [{status:'CANCELLED'},{status:'COMPLETED'},{paymentStatus:'REFUNDED'},{paymentStatus:'PAID'}]){const closed={...pending,...state};assert.equal(saldoPendente(closed),0);assert.doesNotMatch(reciboHtml(closed,'copy'),/data-pix-qr/);assert.doesNotMatch(reciboAcoes(closed),/Gerar cobrança Pix/);}});
test('comprovante de convidado preserva o operador e agrupa as ações',()=>{
  const html=reciboHtml({...o,user:null,guestName:'Cliente visitante',guestPhone:'81999998888',pickedUpBy:{name:'Equipe RM'}});
  assert.match(html,/Cliente visitante/);
  assert.match(html,/Equipe RM/);
  assert.equal((reciboAcoes(o).match(/data-receipt=/g)||[]).length,1);
  assert.equal(telefoneWhatsApp('(81) 99999-8888'),'5581999998888');
  assert.equal(telefoneWhatsApp('+55 (81) 99999-8888'),'5581999998888');
  assert.equal(telefoneWhatsApp('https://example.com'),'');
});
