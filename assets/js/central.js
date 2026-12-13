import { api } from './api.js';
import { esc, icone, moeda } from './utils.js';

export function central(root, user) {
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
  let timer, running=false, recent=[], selected, first=true;
  const hour=ts=>new Date(ts).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',timeZone:'America/Recife'});
  function open(id) {
    selected=id;
    for(const node of list.querySelectorAll('[data-id]')){
      node.classList.toggle('rm-selected',node.dataset.id===id);
      if(node.dataset.id===id)node.open=true;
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
      <button class="link-simples" data-notice="${esc(o.id)}">${esc(o.orderNumber)} · ${hour(o.createdAt)}</button>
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
    let el=[...grid.children].find(x=>x.dataset.id===id);
    if(!el){const order=recent.find(o=>o.id===id);if(!order)return;el=card(order);grid.append(el);}
    open(id);el.querySelector('summary').focus({preventScroll:true});
    el.scrollIntoView({block:'nearest'});
  };
  function card(o){
    const el=document.createElement('details');
    el.dataset.id=o.id;el.dataset.version=o.updatedAt;
    el.innerHTML=`<summary><b>${esc(o.orderNumber)} · ${esc(o.user?.name||o.guestName||'Cliente')}</b>
      <span>${hour(o.createdAt)} · <time></time> · ${o.items.reduce((sum,item)=>sum+item.quantity,0)} un.</span>
      <strong>${moeda(o.totalCents/100)}</strong> ${({PENDING:'Aguardando',READY:'Pronto',CONFIRMED:'Confirmado'})[o.status]||''}
      · ${o.paymentStatus==='PAID'?'Pago':'Pagamento pendente'}</summary>
      ${o.items.map(item=>`<p>${item.quantity} × ${esc(item.nameSnapshot)}</p>`).join('')}`;
    el.ontoggle=()=>{if(el.open&&!read.has(o.id))mark([o.id]);};
    return el;
  }
  function updateGrid(area, orders, keep=[]){
    const nodes=new Map([...area.children].map(el=>[el.dataset.id,el]));
    for(const el of nodes.values())if(!orders.some(o=>o.id===el.dataset.id)&&!keep.some(o=>o.id===el.dataset.id&&el.open))el.remove();
    orders.forEach((o,i)=>{
      let el=nodes.get(o.id);
      if(el?.dataset.version!==o.updatedAt){
        const next=card(o);next.open=!!el?.open||selected===o.id;
        if(!read.has(o.id)&&!first)next.classList.add('rm-new');
        el?.remove();el=next;
      }
      if(el!==area.children[i])area.insertBefore(el,area.children[i]||null);
      el.querySelector('time').textContent=Math.max(0,Math.floor((Date.now()-Date.parse(o.createdAt))/60000))+' min';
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
      if(!first&&recent.some(o=>!seen.has(o.id)&&!read.has(o.id)))playNotice();
      recent.forEach(o=>seen.add(o.id));notifications();
      updateGrid(grid,data.orders,recent);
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
