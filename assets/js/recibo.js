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
 const customer={name:o.user?.name||o.guestName,phone:o.user?.phone||o.guestPhone};
 const balance=saldoPendente(o);
 const pix=balance>0?`<section class="pix-payment" data-pix-qr><b>PAGUE COM PIX</b><div>Escaneie o QR Code abaixo para realizar o pagamento.</div><div class="pix-image"></div><strong class="pix-value">VALOR: ${money(balance)}</strong></section>`:'';
 const demo=(o.orderNumber?.startsWith('DEMO-')||globalThis.location?.hostname==='127.0.0.1')?'<div class="demo-warning">DEMONSTRAÇÃO — QR DE TESTE; NÃO UTILIZAR PARA PAGAMENTO.</div>':'';
 return `<article class="receipt">${demo}<header><h1>${esc(c.name)}</h1><b>${esc(c.segment)}</b><hr><b>${esc(c.legalName)}</b><div>CNPJ: ${esc(c.cnpj)}</div><div>IE: ${esc(c.stateRegistration)}</div><div>${esc(c.address)}, ${esc(c.number)}${c.complement?' '+esc(c.complement):''} —</div><div>${esc(c.neighborhood)} — ${esc(c.city)} - ${esc(c.state)}</div><div>CEP: ${esc(c.zipCode)}</div><hr><h2>${title}</h2></header>
 ${row('PEDIDO',o.orderNumber,'emphasis')}${row('Pagamento',o.status==='CANCELLED'?'CANCELADO':status[o.paymentStatus]||o.paymentStatus)}${row('Data',date(kind==='payment'?o.counterPayment?.createdAt||o.createdAt:kind==='pickup'?o.pickedUpAt:o.createdAt))}
 ${row('Cliente',customer.name||'Não informado')}${customer.phone?row('Telefone',customer.phone):''}<hr>
 <div class="cols labels"><b>QTD</b><b>UNITÁRIO</b><b>TOTAL</b></div>
 ${(o.items||[]).map(i=>`<section class="item"><b>${esc(i.nameSnapshot)}</b><div class="cols"><span>${esc(i.quantity)}</span><span>${money(i.unitPriceCents)}</span><strong>${money(i.totalCents)}</strong></div></section>`).join('')}
 <hr>${row('Subtotal',money(o.subtotalCents))}${o.discountCents?row('Desconto','- '+money(o.discountCents)):''}${o.shippingCents?row('Frete',money(o.shippingCents)):''}${row('TOTAL',money(o.totalCents),'emphasis')}<hr>
 ${row('Forma',method[o.paymentMethod]||o.paymentMethod)}${o.counterPayment?.employee?.name||o.pickedUpBy?.name?row('Operador',o.counterPayment?.employee?.name||o.pickedUpBy.name):''}${o.fulfillmentType==='PICKUP'?row('Retirada',done?date(o.pickedUpAt):o.status==='CANCELLED'?'Cancelada':'Aguardando'):''}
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
export function reciboAcoes(o){
 return `<div class="admin-actions"><button class="btn btn--contorno" type="button" data-receipt="sale">${saldoPendente(o)>0?'Gerar cobrança Pix / PDF':'Comprovante / 2ª via'}</button></div>`;
}
export function bindRecibos(root,o){
 root.querySelectorAll('[data-receipt]').forEach(button=>button.addEventListener('click',()=>abrirRecibo(o)));
}

export function telefoneWhatsApp(value) {
 const digits=String(value||'').replace(/\D/g,'');
 if(/^\d{10,11}$/.test(digits))return '55'+digits;
 return /^55\d{10,11}$/.test(digits)?digits:'';
}

function printReceipt(paper,mode){
 const frame=document.createElement('iframe');
 frame.className='rm-receipt-print';frame.title='Comprovante para impressão';
 frame.setAttribute('aria-hidden','true');
 const height=Math.max(100,Math.min(750,Math.ceil(paper.scrollHeight*25.4/96)+12));
 const format=mode==='thermal'?`@page{size:80mm ${height}mm;margin:4mm}`:'@page{size:A4 portrait;margin:12mm}@media print{.receipt{width:72mm;margin:0 auto}}';
 frame.srcdoc=`<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>Comprovante RM Motos</title><style>${reciboCSS}${format}</style><body>${paper.outerHTML}</body></html>`;
 frame.addEventListener('load',async()=>{
  const win=frame.contentWindow;
  try{
   await Promise.all([...win.document.images].map(img=>img.decode()));
   win.addEventListener('afterprint',()=>frame.remove(),{once:true});
   win.focus();win.print();
  }catch{frame.remove();}
 },{once:true});
 document.body.append(frame);
}

let receiptDialog;
export function abrirRecibo(order,kind='sale'){
 if(receiptDialog?.open)receiptDialog.close();
 const opener=document.activeElement;
 const dialog=document.createElement('dialog');
 receiptDialog=dialog;
 dialog.className='rm-receipt-dialog';
 dialog.setAttribute('aria-labelledby','rm-receipt-title');
 dialog.innerHTML=`<div class="rm-receipt-layout">
   <header class="rm-receipt-header">
     <div><h2 id="rm-receipt-title">Comprovante / 2ª via</h2><p>Pedido ${esc(order.orderNumber)} <span class="admin-tag">${esc(order.status==='CANCELLED'?'CANCELADO':status[order.paymentStatus]||order.paymentStatus)}</span></p></div>
     <button type="button" class="btn btn--contorno rm-receipt-close" aria-label="Fechar comprovante" autofocus>×</button>
   </header>
   <div class="rm-receipt-scroll" aria-label="Visualização do comprovante">
     <form id="rm-receipt-share" class="rm-receipt-share" hidden aria-label="Compartilhar pelo WhatsApp">
       <div class="rm-receipt-share-fields">
        <label>WhatsApp do cliente<input class="entrada" name="phone" type="tel" inputmode="tel" autocomplete="off" value="${esc(order.user?.phone||order.guestPhone||'')}" placeholder="DDD e número" required></label>
        <label>PDF salvo no dispositivo<input class="entrada" name="pdf" type="file" accept="application/pdf,.pdf"></label>
       </div>
       <button type="button" class="btn btn--pequeno btn--contorno" data-share-receipt-file hidden>Compartilhar PDF pelo dispositivo</button>
     </form>
     <div data-receipt-paper><p role="status">Carregando comprovante…</p></div>
   </div>
   <footer class="rm-receipt-controls">
     <div class="rm-receipt-buttons">
       <button type="button" class="btn" data-print-receipt="thermal" disabled>Imprimir térmica (80 mm)</button>
       <button type="button" class="btn btn--contorno" data-print-receipt="a4" disabled>Imprimir A4</button>
       <button type="button" class="btn btn--contorno" data-print-receipt="pdf" disabled>Salvar como PDF</button>
       <button type="button" class="btn btn--contorno" data-toggle-receipt-share aria-controls="rm-receipt-share" aria-expanded="false">WhatsApp</button>
       <button type="submit" class="btn btn--contorno" form="rm-receipt-share" hidden>Enviar pelo WhatsApp</button>
     </div>
     <p class="rm-receipt-note">Para obter o PDF, selecione “Salvar como PDF” na janela de impressão.</p>
     <p class="rm-receipt-feedback" role="status" aria-live="polite"></p>
   </footer>
 </div>`;
 const scroll=dialog.querySelector('.rm-receipt-scroll'), feedback=dialog.querySelector('.rm-receipt-feedback');
 dialog.querySelector('.rm-receipt-close').onclick=()=>dialog.close();
 dialog.addEventListener('click',e=>{if(e.target===dialog)dialog.close();});
 dialog.addEventListener('close',()=>{
  dialog.remove();
  if(receiptDialog===dialog)receiptDialog=null;
  if(opener?.isConnected&&!opener.disabled)opener.focus({preventScroll:true});
 },{once:true});
 dialog.querySelectorAll('[data-print-receipt]').forEach(button=>button.onclick=()=>{
  const paper=scroll.querySelector('.receipt');
  if(paper)printReceipt(paper,button.dataset.printReceipt);
 });
 const shareForm=dialog.querySelector('#rm-receipt-share'), paper=dialog.querySelector('[data-receipt-paper]');
 const shareToggle=dialog.querySelector('[data-toggle-receipt-share]');
 const shareSubmit=dialog.querySelector('button[form="rm-receipt-share"]');
 shareToggle.addEventListener('click',()=>{
  const opening=shareForm.hidden;
  shareForm.hidden=shareSubmit.hidden=!opening;
  shareToggle.setAttribute('aria-expanded',String(opening));
  shareToggle.textContent=opening?'Fechar WhatsApp':'WhatsApp';
  if(opening){scroll.scrollTop=0;shareForm.elements.phone.focus({preventScroll:true});}
  else feedback.textContent='';
 });
 const shareFile=shareForm.querySelector('[data-share-receipt-file]');
 const selectedPdf=()=>{
  const file=shareForm.elements.pdf.files[0];
  return file&&(file.type==='application/pdf'||(!file.type&&/\.pdf$/i.test(file.name)))?file:null;
 };
 shareForm.elements.pdf.addEventListener('change',()=>{
  const file=selectedPdf();
  shareFile.hidden=!(file&&navigator.canShare?.({files:[file]}));
  feedback.textContent=file?'PDF selecionado. Confira o número antes de compartilhar.':shareForm.elements.pdf.files.length?'Selecione um comprovante em PDF.':'';
 });
 shareFile.addEventListener('click',async()=>{
  const file=selectedPdf();
  if(!file||!navigator.canShare?.({files:[file]}))return;
  feedback.textContent='Confira o aplicativo e o destinatário antes de enviar.';
  try{await navigator.share({files:[file],title:'Comprovante RM Motos'});}
  catch(error){if(error.name!=='AbortError')feedback.textContent='O compartilhamento não abriu. Anexe o PDF salvo diretamente no WhatsApp.';}
 });
 shareForm.addEventListener('submit',event=>{
  event.preventDefault();
  const field=shareForm.elements.phone;
  const phone=telefoneWhatsApp(field.value);
  if(!phone){feedback.textContent='Informe um número brasileiro com DDD.';field.focus();return;}
  const chat='https://wa.me/'+phone;
  feedback.textContent='Anexe o PDF salvo no WhatsApp e confira o destinatário antes de enviar.';
  window.open(chat,'_blank','noopener,noreferrer');
 });
 document.body.append(dialog);
 dialog.showModal();
 carregarLoja().then(async()=>{
  if(!dialog.open)return;
  paper.innerHTML=reciboHtml(order,kind).replace('class="receipt"','class="receipt rm-receipt-paper"');
  const pending=saldoPendente(order)>0;
  const qrReady=pending&&await inserirQrPix(paper,order);
  if(!dialog.open)return;
  for(const button of dialog.querySelectorAll('[data-print-receipt]'))button.disabled=pending&&!qrReady;
  if(pending&&!qrReady)feedback.textContent='QR Pix indisponível. Confira as configurações empresariais antes de imprimir a cobrança.';
 });
 return dialog;
}
