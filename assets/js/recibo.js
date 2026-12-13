import {LOJA} from './dados.js';
import {esc,moeda} from './utils.js';
import {carregarLoja} from './loja-api.js';
import {api} from './api.js';
const money=n=>moeda(Number(n||0)/100);
const date=v=>v?new Date(v).toLocaleString('pt-BR',{timeZone:'America/Recife'}):'';
const status={PAID:'CONFIRMADO',PENDING:'PENDENTE',REFUNDED:'ESTORNADO',FAILED:'FALHOU',CANCELLED:'CANCELADO'};
const method={ON_PICKUP:'Na retirada',CASH:'Dinheiro',PIX:'Pix presencial',CARD:'Cartão'};
export function empresaAtual(){const e=LOJA.endereco;return {name:LOJA.nome,legalName:LOJA.razaoSocial,cnpj:LOJA.cnpj,stateRegistration:LOJA.ie,segment:LOJA.segmento,address:e.rua,number:e.numero,complement:e.complemento,neighborhood:e.bairro,city:e.cidade,state:e.estado,zipCode:e.cep}}
export function saldoPendente(o){
 if(o.paymentStatus!=='PENDING'||['CANCELLED','COMPLETED'].includes(o.status))return 0;
 const total=Math.max(0,Number(o.totalCents)||0);
 const eventPayments=(o.events||[]).filter(e=>e.type==='COUNTER_PAYMENT').reduce((sum,e)=>sum+Math.max(0,Number(e.details?.amountCents)||0),0);
 const payments=(o.payments||[]).reduce((sum,p)=>sum+Math.max(0,Number(p.amountCents)||0),0);
 const paid=Math.max(Number(o.counterPayment?.amountCents)||0,eventPayments,payments);
 return Math.max(0,total-paid);
}
export function reciboHtml(o,kind='sale',company=empresaAtual()){
 const c=o.company||o.events?.find(e=>e.type==='CREATED_STOCK_RESERVED')?.details?.company||company;
 const paid=o.paymentStatus==='PAID',done=o.status==='COMPLETED'&&o.pickedUpAt;
 const title=kind==='copy'?'SEGUNDA VIA':kind==='payment'&&paid?'COMPROVANTE DE PAGAMENTO':kind==='pickup'&&done?'COMPROVANTE DE RETIRADA':paid?'COMPROVANTE DE VENDA':'COMPROVANTE DE PEDIDO';
 const row=(a,b,cl='')=>`<div class="line ${cl}"><span>${esc(a)}</span><strong>${esc(b)}</strong></div>`;
 const customer=o.user||{};
 const balance=saldoPendente(o);
 const pix=balance>0?`<section class="pix-payment" data-pix-qr><b>PAGUE COM PIX</b><div>Escaneie o QR Code abaixo para realizar o pagamento.</div><div class="pix-image"></div><strong class="pix-value">VALOR: ${money(balance)}</strong></section>`:'';
 const demo=(o.orderNumber?.startsWith('DEMO-')||globalThis.location?.hostname==='127.0.0.1')?'<div class="demo-warning">DEMONSTRAÇÃO — QR DE TESTE; NÃO UTILIZAR PARA PAGAMENTO.</div>':'';
 return `<article class="receipt">${demo}<header><h1>${esc(c.name)}</h1><b>${esc(c.segment)}</b><hr><b>${esc(c.legalName)}</b><div>CNPJ: ${esc(c.cnpj)}</div><div>IE: ${esc(c.stateRegistration)}</div><div>${esc(c.address)}, ${esc(c.number)}${c.complement?' '+esc(c.complement):''} —</div><div>${esc(c.neighborhood)} — ${esc(c.city)} - ${esc(c.state)}</div><div>CEP: ${esc(c.zipCode)}</div><hr><h2>${title}</h2></header>
 ${row('PEDIDO',o.orderNumber,'emphasis')}${row('Pagamento',o.status==='CANCELLED'?'CANCELADO':status[o.paymentStatus]||o.paymentStatus)}${row('Data',date(kind==='payment'?o.counterPayment?.createdAt||o.createdAt:kind==='pickup'?o.pickedUpAt:o.createdAt))}
 ${row('Cliente',customer.name||'Não informado')}${customer.phone?row('Telefone',customer.phone):''}<hr>
 <div class="cols labels"><b>QTD</b><b>UNITÁRIO</b><b>TOTAL</b></div>
 ${(o.items||[]).map(i=>`<section class="item"><b>${esc(i.nameSnapshot)}</b><div class="cols"><span>${esc(i.quantity)}</span><span>${money(i.unitPriceCents)}</span><strong>${money(i.totalCents)}</strong></div></section>`).join('')}
 <hr>${row('Subtotal',money(o.subtotalCents))}${o.discountCents?row('Desconto','- '+money(o.discountCents)):''}${o.shippingCents?row('Frete',money(o.shippingCents)):''}${row('TOTAL',money(o.totalCents),'emphasis')}<hr>
 ${row('Forma',method[o.paymentMethod]||o.paymentMethod)}${o.counterPayment?.employee?.name?row('Operador',o.counterPayment.employee.name):''}${o.fulfillmentType==='PICKUP'?row('Retirada',done?date(o.pickedUpAt):o.status==='CANCELLED'?'Cancelada':'Aguardando'):''}
 ${o.pickupCode&&!done&&o.status!=='CANCELLED'?row('Código de retirada',o.pickupCode):''}
 ${pix}<hr><footer>Obrigado pela preferência!</footer></article>`;
}
export const reciboCSS=`*{box-sizing:border-box}body{margin:0;background:white;color:black;font-family:"Courier New",Courier,monospace}.receipt{width:72mm;max-width:100%;margin:auto;padding:2mm 1mm;font-size:10pt;font-weight:700;line-height:1.23;overflow-wrap:anywhere}.receipt header,.receipt footer{text-align:center}.receipt h1{font-size:17pt;margin:0}.receipt h2{font-size:11pt;margin:0 0 2mm}.receipt hr{border:0;border-top:1px dashed #000;margin:2mm 0}.receipt .line{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:2mm;margin:1mm 0}.receipt .line strong{text-align:right}.receipt .emphasis{font-size:12pt;font-weight:bold}.receipt .cols{display:grid;grid-template-columns:22% 39% 39%;text-align:right;font-size:9pt}.receipt .cols>:first-child{text-align:left}.receipt .item{margin:1.5mm 0;break-inside:avoid}.receipt .labels{margin-bottom:1mm}.receipt .pix-payment{text-align:center;margin:3mm 0;break-inside:avoid}.receipt .pix-payment>div{margin:1mm auto}.receipt .pix-payment .pix-image{min-height:30mm}.receipt .pix-payment img{display:block;width:30mm;height:30mm;margin:1mm auto;image-rendering:pixelated}.receipt .demo-warning{text-align:center;border:1px dashed #000;padding:1mm;margin-bottom:2mm;font:700 8pt Arial,sans-serif}.actions{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;padding:12px}.actions button,.actions a{font:inherit;padding:8px;color:black;background:white;border:1px solid #222;border-radius:4px;text-decoration:none}@page{size:80mm 297mm;margin:4mm}@media print{body{margin:0}.receipt{width:100%;padding:0;margin:0}.actions{display:none!important}}`;
export async function inserirQrPix(root,o){
 const box=root.querySelector('[data-pix-qr]');if(!box)return false;
 const amountCents=saldoPendente(o);if(!amountCents){box.remove();return false;}
 const params={orderNumber:String(o.orderNumber||'')};if(params.orderNumber.startsWith('DEMO-'))params.amountCents=String(amountCents);const query=new URLSearchParams(params);
 try{
  const result=await api('/pix/qr?'+query.toString());
  if(!Number.isSafeInteger(result.amountCents)||result.amountCents<1||typeof result.qrDataUrl!=='string'||!result.qrDataUrl.startsWith('data:image/png;base64,'))throw new Error('Invalid Pix QR response');
  const img=(root.ownerDocument||root).createElement('img');img.alt='QR Code Pix';img.src=result.qrDataUrl;
  await img.decode();box.querySelector('.pix-value').textContent='VALOR: '+money(result.amountCents);box.querySelector('.pix-image')?.append(img);return true;
 }catch{box.remove();return false;}
}
export function abrirRecibo(o,kind='sale',popup){
 const win=popup||window.open('','_blank');if(!win)return alert('Permita a abertura de uma nova janela para visualizar o comprovante.');
 win.document.write('<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Comprovante RM MOTOS</title><body><p>Carregando comprovante...</p></body></html>');win.document.close();
 carregarLoja().then(async()=>{
 if(win.closed)return;
 win.document.head.insertAdjacentHTML('beforeend','<style>'+reciboCSS+'</style>');
 const due=saldoPendente(o);
 win.document.body.innerHTML=reciboHtml(o,kind)+`<div class="actions"><button id="print" ${due>0?'disabled':''}>Imprimir / Salvar PDF</button><a id="share" target="_blank" rel="noopener noreferrer">WhatsApp</a><span id="qr-status" role="status"></span></div>`;
 const qrReady=await inserirQrPix(win.document,o);
 if(due>0){win.document.getElementById('print').disabled=!qrReady;if(!qrReady)win.document.getElementById('qr-status').textContent='QR Pix indisponível; confira as configurações empresariais.';}
 win.document.getElementById('print').onclick=()=>{const h=Math.ceil(win.document.querySelector('.receipt').getBoundingClientRect().height/3.78)+12;const s=win.document.createElement('style');s.textContent='@page{size:80mm '+Math.max(100,Math.min(1000,h))+'mm;margin:4mm}';win.document.head.append(s);win.print();s.remove()};
 const text=win.document.querySelector('.receipt').innerText.replace(/^Código de retirada.*$/gm,'');
 win.document.getElementById('share').href='https://wa.me/?text='+encodeURIComponent(text);
 });
}
export function reciboAcoes(o){return '<div class="admin-actions"><button class="btn btn--contorno" type="button" data-receipt="sale">'+(saldoPendente(o)>0?'Gerar cobrança Pix / PDF':'Comprovante / PDF')+'</button><button class="btn btn--contorno" type="button" data-receipt="copy">Segunda via</button>'+(o.paymentStatus==='PAID'?'<button class="btn btn--contorno" type="button" data-receipt="payment">Pagamento</button>':'')+(o.pickedUpAt?'<button class="btn btn--contorno" type="button" data-receipt="pickup">Retirada</button>':'')+'</div>'}
export function bindRecibos(root,o){root.querySelectorAll('[data-receipt]').forEach(b=>b.addEventListener('click',()=>abrirRecibo(o,b.dataset.receipt)))}
