import { esc, moeda } from './utils.js';

export const botoesComprovante = '<div class="admin-actions"><button class="btn btn--pequeno btn--contorno" type="button" data-comprovante="print">Imprimir em 80 mm</button><button class="btn btn--pequeno btn--contorno" type="button" data-comprovante="pdf">Salvar PDF</button></div><p class="micro texto-2">Para enviar pelo WhatsApp, escolha “Salvar como PDF” e anexe o arquivo na conversa.</p>';

const paymentNames = { CASH:'Dinheiro', PIX:'Pix presencial', CARD:'Cartão na maquininha' };

export function imprimirComprovante(order, payment, method) {
  const frame = document.createElement('iframe');
  frame.title = 'Comprovante de retirada';
  frame.style.cssText = 'position:fixed;width:0;height:0;border:0';
  const lines = (order.items || []).map(item => `<div class="linha"><div>${esc(item.nameSnapshot)}<small>${esc(item.quantity)} × ${moeda(item.unitPriceCents / 100)}</small></div><strong>${moeda((item.totalCents ?? item.quantity * item.unitPriceCents) / 100)}</strong></div>`).join('');
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><title>RM Motos - ${esc(payment.orderNumber)}</title>
<style>
@page { size: 80mm 297mm; margin: 4mm; }
*{box-sizing:border-box} body{width:72mm;max-width:100%;margin:0;color:#000;background:#fff;font:10pt "Courier New",Courier,monospace;font-weight:700;overflow-wrap:anywhere}
header{text-align:center;border-bottom:1px dashed;padding-bottom:2mm} h1{font-size:15pt;margin:0 0 2mm} h2,p{margin:2mm 0}
h2{font-size:11pt} small{display:block} .linha{display:flex;justify-content:space-between;gap:2mm;padding:1.5mm 0;break-inside:avoid}
.linha strong{white-space:nowrap} .total{border-top:1px dashed;font-size:12pt} footer{border-top:1px dashed;margin-top:2mm;padding-top:2mm}
</style><body><header><h1>RM MOTOS</h1>Comprovante de retirada</header>
<h2>Pedido ${esc(payment.orderNumber)}</h2>
<p>${esc(order.user?.name || 'Cliente')}</p>
<p>${esc(new Date(payment.pickedUpAt || order.createdAt).toLocaleString('pt-BR',{timeZone:'America/Recife'}))}</p>
${lines}<div class="linha total"><strong>Total pago</strong><strong>${moeda(payment.totalCents / 100)}</strong></div>
<footer>Pagamento: ${esc(method || paymentNames[payment.paymentMethod] || 'Confirmado no balcão')}</footer></body></html>`;
  frame.addEventListener('load', () => {
    const page = frame.contentWindow;
    page.addEventListener('afterprint', () => frame.remove(), { once:true });
    page.focus();
    page.print();
  }, { once:true });
  frame.srcdoc = html;
  document.body.append(frame);
}
