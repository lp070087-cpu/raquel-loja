import {geocodificar,carregarLeaflet} from './mapa.js';
import {esc,moeda,icone} from './utils.js';
import {dataEquipe,statusPedido} from './admin-funcionario.js';
const money=value=>moeda(Number(value||0)/100);
const method=value=>({CASH:'Dinheiro',PIX:'Pix presencial',CARD:'Cartão na maquininha'})[value]||value;
const section=(title,body)=>`<section class="admin-summary-panel"><h2>${esc(title)}</h2>${body}</section>`;
const paymentIcons = { CASH:'dinheiro', PIX:'carteira', CARD:'cartao' };
const paymentDay = new Intl.DateTimeFormat('pt-BR', {
  day:'2-digit', month:'2-digit', year:'numeric', timeZone:'America/Recife',
});

export function cardsPagamentos(payments) {
  if (!payments.length) return section('Recebimentos','<p class="texto-2">Nenhum pagamento confirmado nesta consulta.</p>');

  let total = 0;
  const days = new Map();
  const methods = new Map();
  for (const payment of payments) {
    const amount = Number(payment.amountCents) || 0;
    total += amount;
    const day = paymentDay.format(new Date(payment.createdAt));
    days.set(day, (days.get(day) || 0) + amount);
    methods.set(payment.method, (methods.get(payment.method) || 0) + amount);
  }
  const peak = Math.max(1,...days.values());
  const movement = [...days].reverse().map(([day,amount])=>`
    <li class="admin-payment-day">
      <span>${esc(day)}</span><strong>${money(amount)}</strong>
      <div class="admin-payment-track" aria-hidden="true"><i style="width:${100*amount/peak}%"></i></div>
    </li>`).join('');
  const amounts = [...methods].map(([key,amount])=>`
    <div class="admin-payment-method"><span>${icone(paymentIcons[key]||'carteira',18)} ${esc(method(key))}</span><strong>${money(amount)}</strong></div>`).join('');

  return `
    <div class="admin-payments-overview">
      <section class="admin-payment-total">
        <span class="admin-payment-total__icon">${icone('carteira',24)}</span>
        <h2>Recebido nesta página</h2><strong>${money(total)}</strong>
        <p>${payments.length} ${payments.length===1?'recebimento confirmado':'recebimentos confirmados'}</p>
        <div class="admin-payment-methods">${amounts}</div>
      </section>
      <section class="admin-payment-movement">
        <h2>Movimentação por dia</h2>
        <p class="texto-2">Valores dos recebimentos exibidos nesta página.</p>
        <ol>${movement}</ol>
      </section>
    </div>
    <div class="admin-section-heading"><h2>Recebimentos no balcão</h2></div>
    <div class="admin-payment-grid">${payments.map(p=>`
      <article class="admin-payment-card">
        <div class="admin-item-card__top"><span class="admin-payment-card__method">${icone(paymentIcons[p.method]||'carteira',18)} ${esc(method(p.method))}</span><span class="admin-tag admin-tag--active">Recebido</span></div>
        <h3>${money(p.amountCents)}</h3><strong>Pedido ${esc(p.order?.orderNumber||p.orderId)}</strong>
        <p>${esc(dataEquipe(p.createdAt))} · ${esc(p.employee?.name||'Equipe')}</p>
      <button type="button" class="btn btn--pequeno btn--contorno" data-payment-receipt="${esc(p.orderId)}">Comprovante</button></article>`).join('')}</div>`;
}
export function resumoRelatorios({summary={},statuses=[],payments=[],topProducts=[],notice}){
  const values=[['Pedidos',summary._count||0],['Total em pedidos',money(summary._sum?.totalCents)],['Descontos',money(summary._sum?.discountCents)],['Recebido no balcão',money(payments.reduce((sum,p)=>sum+Number(p._sum?.amountCents||0),0))]];
  const max=Math.max(1,...statuses.map(s=>Number(s._count||0)));
  return `<p class="admin-section-note">${esc(notice||'Valores de pedidos incluem situações pendentes ou canceladas. Recebimentos consideram somente pagamentos confirmados.')}</p><div class="admin-metrics admin-report-metrics">${values.map(([title,value])=>`<article class="cartao-metrica"><span class="cartao-metrica__rotulo">${esc(title)}</span><strong class="cartao-metrica__valor">${esc(value)}</strong></article>`).join('')}</div><div class="admin-report-grid">${section('Pedidos por situação',statuses.length?statuses.map(s=>`<div class="admin-report-row"><span>${esc(statusPedido(s.status))}</span><strong>${esc(s._count||0)}</strong><div class="admin-report-track" aria-hidden="true"><i style="width:${Math.round(Number(s._count||0)/max*100)}%"></i></div></div>`).join(''):'<p>Nenhum pedido registrado.</p>')}${section('Recebimentos por método',payments.length?payments.map(p=>`<div class="admin-report-row"><span>${esc(method(p.method))}<small>${esc(p._count||0)} recebimentos</small></span><strong>${money(p._sum?.amountCents)}</strong></div>`).join(''):'<p>Nenhum recebimento confirmado.</p>')}${section('Produtos mais pedidos',topProducts.length?`<ol class="admin-ranking">${topProducts.map(p=>`<li><div><strong>${esc(p.nameSnapshot||p.productId)}</strong><small>${esc(p._sum?.quantity||0)} unidades</small></div><span>${money(p._sum?.totalCents)}</span></li>`).join('')}</ol>`:'<p>Os produtos aparecerão após os primeiros pedidos.</p>')}</div>`;
}
export function organizarConfiguracoes(form){
  const grid=form.querySelector('.admin-field-grid');
  const groups=[['Identidade empresarial',['name','legalName','segment','cnpj','stateRegistration']],['Recebimento Pix',['pixKey']],['Contato',['phone','whatsapp','email']],['Endereço comercial',['address','number','complement','neighborhood','city','state','zipCode','addressConfirmed']],['Horários e confirmação',['openingHours','currentPassword']]];
  const fields=groups.map(([title,names])=>{const fieldset=document.createElement('fieldset');fieldset.className='admin-settings-group';const legend=document.createElement('legend');legend.textContent=title;fieldset.append(legend);for(const name of names){const label=form.elements[name]?.closest('label');if(label)fieldset.append(label);}return fieldset;});
  grid.replaceChildren(...fields);grid.classList.add('admin-settings-fields');
}

export function montarMapaConfiguracoes(form, settings) {
  const names=['address','number','complement','neighborhood','city','state','zipCode'];
  const fields=names.map(name=>form.elements[name]);
  const values=()=>fields.map(field=>field.name==='zipCode'?field.value.replace(/\D/g,''):field.value.trim());
  const full=()=>values().filter(Boolean).concat('Brasil').join(', ');
  const card=document.createElement('section');
  card.className='admin-map-preview';
  card.innerHTML=`<h3>Localização da loja</h3><p>Confira o endereço completo. Quando necessário, clique no mapa ou arraste o pino até a entrada da loja.</p>
    <div class="admin-actions"><button type="button" class="btn btn--contorno" data-map>Conferir no mapa</button>
    <a class="btn btn--contorno" target="_blank" rel="noopener noreferrer" hidden>Abrir no Google Maps</a></div>
    <p role="status"></p><div class="rm-map-canvas" hidden aria-label="Mapa para confirmar a entrada da loja"></div>
    <input type="hidden" name="latitude" value="${esc(settings.latitude||'')}"><input type="hidden" name="longitude" value="${esc(settings.longitude||'')}">`;
  form.querySelector('.admin-settings-fields').after(card);
  const screen=card.querySelector('.rm-map-canvas'), link=card.querySelector('a'), status=card.querySelector('[role=status]');
  const btn=card.querySelector('button');
  let map,marker,sequence=0;
  function pin(L,point){
    if(marker)marker.setLatLng(point);
    else marker=L.marker(point,{draggable:true}).addTo(map).on('dragend',event=>pin(L,event.target.getLatLng()));
    const p=L.latLng(point);
    form.elements.latitude.value=p.lat.toFixed(7);form.elements.longitude.value=p.lng.toFixed(7);
    status.textContent='Pino preparado. Confirme o endereço e salve para usar esta localização na loja.';
  }
  btn.onclick=async()=>{
    const [street,number,,district,city,state,cep]=values();
    if(!street||!number||!district||!city||!state||cep.length!==8){status.textContent='Informe rua, número, bairro, cidade, UF e CEP para conferir.';return;}
    const generation=++sequence;
    btn.disabled=true;status.textContent='Localizando o endereço completo…';
    const address=full();
    link.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(address);link.hidden=false;
    try{
      const saved=form.elements.latitude.value&&form.elements.longitude.value;
      const [L,found]=await Promise.all([carregarLeaflet(),saved?null:geocodificar(address)]);
      if(generation!==sequence||!form.isConnected)return;
      screen.hidden=false;
      map?.remove();marker=null;
      const exact=saved||(found&&String(found.numero)===number);
      const center=saved?[Number(form.elements.latitude.value),Number(form.elements.longitude.value)]:found?[found.lat,found.lon]:[0,0];
      map=L.map(screen,{scrollWheelZoom:false}).setView(center,exact?17:found?14:1);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'}).addTo(map);
      map.on('click',event=>pin(L,event.latlng));
      if(exact)pin(L,center);
      else status.textContent='O número exato não foi localizado. Confira o endereço e indique manualmente a entrada no mapa.';
    }catch{
      if(generation===sequence)status.textContent='O mapa interativo está indisponível. Consulte o endereço no Google Maps antes de confirmar.';
    }finally{btn.disabled=false;}
  };
  form.addEventListener('input',event=>{
    if(!fields.includes(event.target))return;
    sequence++;
    map?.remove();map=null;marker=null;
    screen.hidden=link.hidden=true;
    form.elements.latitude.value=form.elements.longitude.value='';
    form.elements.addressConfirmed.checked=false;
    status.textContent='Endereço alterado. Confira e confirme a nova localização antes de salvar.';
  });
}
