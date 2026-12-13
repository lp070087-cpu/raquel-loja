import { api } from './api.js';
import { esc, icone, moeda } from './utils.js';

const relativeTime=new Intl.RelativeTimeFormat('pt-BR',{numeric:'always'});
export function waitTime(timestamp, now=Date.now()){
  const minutes=Math.max(0,Math.floor((now-Date.parse(timestamp))/60000));
  if(minutes<1)return 'Agora';
  if(minutes<60)return relativeTime.format(-minutes,'minute');
  if(minutes<1440)return relativeTime.format(-Math.floor(minutes/60),'hour');
  return relativeTime.format(-Math.floor(minutes/1440),'day');
}

export function orderReferences(orders, previous=new Map()){
  const references=new Map(),used=new Set();
  const unique=[...new Map(orders.map(order=>[order.id,order])).values()];
  unique.sort((a,b)=>a.id.localeCompare(b.id));
  for(const order of unique){
    const reference=previous.get(order.id);
    if(reference===undefined)continue;
    references.set(order.id,reference);
    used.add(Number(reference));
  }
  for(const order of unique){
    if(references.has(order.id))continue;
    let hash=2166136261;
    for(const char of order.orderNumber)hash=Math.imul(hash^char.charCodeAt(0),16777619);
    const base=(hash>>>0)%100000;
    let number=base;
    while(used.has(number))number=(number+1)%100000;
    used.add(number);
    references.set(order.id,String(number).padStart(5,'0'));
  }
  return references;
}

export function central(root, user, onSelect) {
  const bell = document.createElement('div');
  bell.className = 'rm-notifications';
  bell.innerHTML = `<button class="btn btn--contorno rm-bell-button" aria-expanded="false" aria-label="Notificações" type="button">${icone('sino',20)}<b>0</b></button>
    <section class="rm-notification-popover" hidden aria-label="Notificações de pedidos"><h3>Notificações</h3><div data-notices></div>
    <button type="button" class="btn btn--contorno" data-all>Marcar todas como lidas</button></section>`;
  const list = document.createElement('section');
  list.innerHTML = `<div class="rm-queue-heading"><h2>Fila de hoje</h2><button type="button" class="btn btn--contorno" data-refresh-queue>${icone('recarregar',18)} Atualizar pedidos</button></div>
    <p role="status" data-update>Buscando pedidos…</p><div class="rm-queue" data-today></div>
    <section class="rm-older-queue" hidden><h2>Retiradas pendentes de dias anteriores</h2><div class="rm-queue" data-older></div></section>`;
  root.prepend(bell);
  root.append(list);
  const trigger=bell.querySelector('button'), panel=bell.querySelector('section'), notices=panel.querySelector('[data-notices]');
  const refresh=list.querySelector('[data-refresh-queue]'), status=list.querySelector('[data-update]');
  const grid=list.querySelector('[data-today]'), older=list.querySelector('[data-older]');
  const key='rm_read_'+user.id;
  const disposables=new AbortController();
  let stored=[];
  try { const data=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(data))stored=data; } catch {}
  const read=new Set(stored), seen=new Set();
  let timer, running=false, recent=[], selected, first=true, references=new Map();
  const hour=ts=>new Date(ts).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Recife'});
  function open(id) {
    selected=id;
    for(const node of list.querySelectorAll('[data-id]')){
      node.classList.toggle('rm-selected',node.dataset.id===id);
      node.setAttribute('aria-pressed',String(node.dataset.id===id));
    }
  }
  function mark(ids){
    ids.forEach(id=>read.add(id));
    try{localStorage.setItem(key,JSON.stringify([...read].slice(-200)));}catch{}
    notifications();
  }
  function notifications(){
    const unread=recent.filter(o=>!read.has(o.id));
    trigger.querySelector('b').textContent=unread.length;
    trigger.setAttribute('aria-label',`Notificações, ${unread.length} não lidas`);
    const rows=localStorage.getItem('rm_notices_'+user.id)==='unread'?unread:recent;
    notices.innerHTML=rows.map(o=>`<div class="rm-notice-row">
      <button class="link-simples" data-notice="${esc(o.id)}">${esc(references.get(o.id))} · ${hour(o.createdAt)}</button>
      ${read.has(o.id)?'<span>Lida</span>':`<button class="link-simples" data-mark="${esc(o.id)}">Marcar como lida</button>`}</div>`).join('')||'<p>Você está em dia!</p>';
    panel.querySelector('[data-all]').disabled=!unread.length;
  }
  function close(focus=false){
    panel.hidden=true;trigger.setAttribute('aria-expanded','false');
    if(focus)trigger.focus();
  }
  trigger.onclick=()=>{
    if(!panel.hidden){close();return;}
    notifications();panel.hidden=false;trigger.setAttribute('aria-expanded','true');
  };
  document.addEventListener('click',e=>{if(!bell.contains(e.target))close();},{signal:disposables.signal});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){e.preventDefault();close(true);}},{signal:disposables.signal});
  panel.querySelector('[data-all]').onclick=()=>mark(recent.map(o=>o.id));
  notices.onclick=e=>{
    const target=e.target.closest('[data-notice],[data-mark]');
    if(!target)return;
    if(target.dataset.mark){mark([target.dataset.mark]);return;}
    const id=target.dataset.notice;
    mark([id]);close();
    onSelect(id,references.get(id));
  };
  function card(o, reference){
    const el=document.createElement('button');
    el.type='button';el.className='rm-queue-card';
    el.dataset.id=o.id;el.dataset.version=o.updatedAt;el.dataset.reference=reference;
    el.setAttribute('aria-pressed',String(selected===o.id));
    el.classList.toggle('rm-selected',selected===o.id);
    el.innerHTML=`<strong class="rm-queue-reference">Pedido ${esc(reference)}</strong>
      <b>${esc(o.user?.name||o.guestName||'Cliente')}</b>
      <span>${hour(o.createdAt)} · <time></time> · ${o.items.reduce((sum,item)=>sum+item.quantity,0)} un.</span>
      <span><strong>${moeda(o.totalCents/100)}</strong> · ${esc(({PAID:'Pago',PENDING:'Pagamento pendente',REFUNDED:'Reembolsado',CANCELLED:'Pagamento cancelado'})[o.paymentStatus]||o.paymentStatus)}</span>
      <span class="rm-queue-action">Abrir atendimento</span>`;
    el.onclick=()=>{if(!read.has(o.id))mark([o.id]);onSelect(o.id,reference);};
    return el;
  }
  function updateGrid(area, orders){
    const nodes=new Map([...area.children].map(el=>[el.dataset.id,el]));
    const active=new Set(orders.map(o=>o.id));
    for(const el of nodes.values())if(!active.has(el.dataset.id))el.remove();
    orders.forEach((o,i)=>{
      const reference=references.get(o.id);
      let el=nodes.get(o.id);
      if(el?.dataset.version!==o.updatedAt||el.dataset.reference!==reference){
        const next=card(o,reference);
        if(!read.has(o.id)&&!first)next.classList.add('rm-new');
        const focused=el===document.activeElement;
        el?.remove();el=next;
        area.insertBefore(el,area.children[i]||null);
        if(focused)el.focus({preventScroll:true});
      }
      if(el!==area.children[i])area.insertBefore(el,area.children[i]||null);
      el.querySelector('time').textContent=waitTime(o.createdAt);
    });
  }
  function playNotice(){
    if(localStorage.getItem('rm_sound_'+user.id)!=='1')return;
    try{
      const audio=new AudioContext(),osc=audio.createOscillator(),gain=audio.createGain();
      gain.gain.value=.05;osc.connect(gain).connect(audio.destination);
      osc.start();osc.stop(audio.currentTime+.12);osc.onended=()=>audio.close();
    }catch{}
  }
  async function poll(){
    if(!root.isConnected){disposables.abort();return;}
    if(running)return;
    clearTimeout(timer);
    if(document.hidden){timer=setTimeout(poll,30000);return;}
    running=true;refresh.disabled=true;refresh.setAttribute('aria-busy','true');
    try{
      const data=await api('/staff/queue');
      recent=data.recent;
      references=orderReferences([...data.orders,...(data.older||[]),...recent],references);
      if(!first&&recent.some(o=>!seen.has(o.id)&&!read.has(o.id)))playNotice();
      recent.forEach(o=>seen.add(o.id));notifications();
      updateGrid(grid,data.orders);
      updateGrid(older,data.older||[]);
      older.closest('section').hidden=!older.children.length;
      status.textContent=`${data.orders.length?'':'Sem retiradas aguardando hoje. '}Atualizado às ${hour(Date.now())}.`;
      first=false;
    }catch{status.textContent='Conexão interrompida. Tentando novamente…';}
    finally{running=false;refresh.disabled=false;refresh.removeAttribute('aria-busy');timer=setTimeout(poll,10000);}
  }
  refresh.onclick=poll;
  document.addEventListener('visibilitychange',poll,{signal:disposables.signal});
  window.addEventListener('online',poll,{signal:disposables.signal});
  poll();
  return {open,poll};
}
