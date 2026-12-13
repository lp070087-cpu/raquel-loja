import {central} from './central.js'
import {reciboAcoes,bindRecibos,abrirRecibo} from './recibo.js';
import {api} from './api.js';
import {esc,moeda,icone} from './utils.js';
export async function montarAtendimento(root,account) {
  root.innerHTML='<p role="status">Verificando acesso ao atendimento…</p>';
  let user=account, confirmRecipient=false;try {
    user??=(await api('/auth/me')).user;
    if(!['STAFF','ADMIN'].includes(user.role))throw new Error('Entre com sua conta individual autorizada da equipe.');
    ({confirmRecipient}=await api('/staff/pickup-options'));
  } catch(error){root.innerHTML=`<div class="mensagem mensagem--erro" role="alert">${esc(error.message)} <a href="login.html">Entrar como funcionário</a></div>`;return;}
  root.innerHTML=`<section class="bloco atendimento-real"><h2>Atendimento de retirada</h2><p>Pagamento realizado na retirada, diretamente na loja</p>
    <p>Digite o código apresentado pelo cliente para conferir os produtos e o total do pedido.</p><form id="atendimento-busca">
    <div class="campo"><label class="campo__rotulo" for="atendimento-codigo">Código de retirada</label><input class="entrada" id="atendimento-codigo" inputmode="numeric" pattern="[0-9]{5}" minlength="5" maxlength="5" autocomplete="off" required></div>
    <button class="btn" type="submit">Consultar pedido</button></form><p id="atendimento-feedback" role="status" aria-live="polite"></p><div id="atendimento-resultado"></div></section>`;
  const form=root.querySelector('form'),feedback=root.querySelector('#atendimento-feedback'),result=root.querySelector('#atendimento-resultado');let order,code,selectedId,selectedReference,recoveryRequired,isBusy=false;
  const queue=central(root,user,selectOrder);const codeField=form.querySelector('#atendimento-codigo');
  let timer,lastCode;
  form.addEventListener('input',()=>{
    clearTimeout(timer);code=null;lastCode=null;
    if(selectedId&&order) render();
    else {result.replaceChildren();order=null;queue.open(null);}
    if(!recoveryRequired&&/^\d{5}$/.test(codeField.value))timer=setTimeout(()=>form.requestSubmit(),450);
  });
  const names={CASH:'Dinheiro',PIX:'Pix presencial',CARD:'Cartão na maquininha',ON_PICKUP:'Definido no balcão'};
  function draw(){
    const closed=['COMPLETED','CANCELLED'].includes(order.status);
    const verified=Boolean(code)&&!recoveryRequired;
    const reference=selectedReference||order.orderNumber;
    result.innerHTML=`<h3>Pedido ${esc(reference)}</h3><p>Cliente: ${esc(order.user.name)}</p><ul>${order.items.map(i=>`<li>${esc(i.nameSnapshot)} — ${i.quantity} × ${moeda(i.unitPriceCents/100)}</li>`).join('')}</ul>${order.discountCents>0?`<p>Desconto: ${moeda(order.discountCents/100)}</p>`:''}<p><strong>Total: ${moeda(order.totalCents/100)}</strong></p><p>Situação: ${esc(({COMPLETED:'Retirado',CANCELLED:'Cancelado',PENDING:'Aguardando atendimento',CONFIRMED:'Pagamento recebido',READY:'Pronto para retirada'})[order.status]||order.status)}</p><p>Pagamento: ${order.paymentStatus==='PAID'?'Confirmado':'Pendente'} · ${esc(names[order.paymentMethod]||order.paymentMethod)}</p>
    ${recoveryRequired?'<p role="alert">Retirada bloqueada até a recuperação autorizada do código pela administração.</p>':!closed&&!verified?'<p>Consulte o código de retirada apresentado pelo cliente para habilitar as ações.</p>':''}
    ${selectedId?'<button class="btn btn--contorno" type="button" data-clear-selection>Consultar outro pedido</button>':''}
    ${!closed&&order.paymentStatus==='PENDING'?`<div class="campo"><label class="campo__rotulo" for="atendimento-metodo">Método recebido no balcão</label><select class="entrada" id="atendimento-metodo" required ${verified?'':'disabled'}><option value="">Escolha o pagamento recebido</option><option value="CASH">Dinheiro</option><option value="PIX">Pix presencial</option><option value="CARD">Cartão na maquininha</option></select></div>`:''}
    ${!closed&&verified&&confirmRecipient?'<label class="admin-check"><input type="checkbox" id="atendimento-titular"> Conferi o cliente e os itens apresentados no balcão</label>':''}
    ${!closed?`<button class="btn" type="button" data-balcao="complete" ${verified&&order.paymentStatus==='PAID'&&!confirmRecipient?'':'disabled'}>${order.paymentStatus==='PAID'?'Concluir retirada':'Receber e entregar'}</button>`:''}
    ${!closed&&order.paymentStatus==='PENDING'?'<button class="btn btn--contorno" type="button" data-balcao="cancel" ' +(!verified||confirmRecipient?'disabled':'')+'>Cancelar pedido e devolver estoque</button>':''}
    ${order.counterPayment?`<p class="micro">Recebimento registrado em ${esc(new Date(order.counterPayment.createdAt).toLocaleString('pt-BR'))}. Funcionário: ${esc(order.counterPayment.employeeId)}.</p>`:''}
    ${(!closed && ['PENDING','PAID'].includes(order.paymentStatus)) || (order.status==='COMPLETED' && order.paymentStatus==='PAID') ? reciboAcoes(order) : ''}
    ${order.pickedUpAt?`<p>Entrega registrada em ${esc(new Date(order.pickedUpAt).toLocaleString('pt-BR'))}.</p>`:''}`;
  }
  result.addEventListener('change',()=>{
    const verified=Boolean(code)&&!recoveryRequired&&(!confirmRecipient||result.querySelector('#atendimento-titular')?.checked);
    const complete=result.querySelector('[data-balcao="complete"]'),cancel=result.querySelector('[data-balcao="cancel"]');
    if(complete)complete.disabled=!verified||!(order.paymentStatus==='PAID'||result.querySelector('#atendimento-metodo')?.value);
    if(cancel)cancel.disabled=!verified;
  });
  function drawCompleted(completed,openReceipt=false){
    result.innerHTML=`<section class="rm-attendance-completed"><span class="admin-tag admin-tag--active">${icone('check',17)} Atendimento concluído</span>
      <h3>Pedido ${esc(completed.orderNumber)}</h3><dl>
       <div><dt>Cliente</dt><dd>${esc(completed.user?.name||completed.guestName||'Cliente')}</dd></div>
       <div><dt>Valor total</dt><dd>${moeda(completed.totalCents/100)}</dd></div>
       <div><dt>Forma de pagamento</dt><dd>${esc(names[completed.paymentMethod]||completed.paymentMethod)}</dd></div>
       <div><dt>Pagamento</dt><dd>Confirmado</dd></div><div><dt>Retirada</dt><dd>Entregue</dd></div>
      </dl><div class="admin-actions"><button type="button" class="btn" data-receipt="sale">Comprovante / 2ª via</button><button type="button" class="btn btn--contorno" data-next-order>Atender outro pedido</button></div></section>`;
    bindRecibos(result,completed);
    result.querySelector('[data-next-order]').onclick=()=>{
      reset();codeField.focus();
    };
    if(openReceipt){result.querySelector('[data-receipt]').focus({preventScroll:true});abrirRecibo(completed);}
  }
  function reset(){
    clearTimeout(timer);form.reset();result.replaceChildren();
    order=null;lastCode=null;code=null;selectedId=null;selectedReference=null;recoveryRequired=false;
    queue.open(null);feedback.textContent='';
    codeField.disabled=false;form.querySelector('button').disabled=false;
  }
  function render(){
    queue.open(order.id);
    if(order.status==='COMPLETED'&&order.paymentStatus==='PAID'&&order.pickedUpAt)drawCompleted(order);
    else {draw();bindRecibos(result,order);}
  }
  function selectOrder(id,reference){
    if(isBusy)return;
    reset();selectedId=id;selectedReference=reference;
    busy(async()=>{
      const data=await api(`/staff/orders/${encodeURIComponent(id)}/attendance`);
      order=data.order;recoveryRequired=data.pickupRecoveryRequired;render();
      result.scrollIntoView({block:'nearest'});
      if(!recoveryRequired)codeField.focus({preventScroll:true});
    },'Pedido aberto para conferência.');
  }
  async function lookup(candidate){
    const data=await api('/staff/orders/lookup',{method:'POST',body:{code:candidate,...(selectedId?{expectedOrderId:selectedId}:{})}});
    code=candidate;lastCode=candidate;order=data.order;recoveryRequired=false;render();
  }
  async function busy(fn,message='Operação confirmada pelo servidor.'){
    isBusy=true;codeField.disabled=true;
    for(const b of form.querySelectorAll('button'))b.disabled=true;
    feedback.textContent='Consultando o servidor…';
    try{await fn();feedback.textContent=message;}
    catch(e){lastCode=null;feedback.textContent=e.message;}
    finally{isBusy=false;codeField.disabled=recoveryRequired;form.querySelector('button').disabled=recoveryRequired;}
  }
  form.addEventListener('submit',e=>{
    e.preventDefault();clearTimeout(timer);
    if(isBusy||recoveryRequired||!form.reportValidity())return;
    if(lastCode===codeField.value&&order)return;
    code=null;
    if(!selectedId)result.replaceChildren();
    busy(()=>lookup(codeField.value),'Código conferido pelo servidor.');
  });
  result.addEventListener('click',e=>{
    if(isBusy)return;
    if(e.target.closest('[data-clear-selection]')){reset();codeField.focus();return;}
    const button=e.target.closest('[data-balcao]');if(!button||button.disabled||!code||recoveryRequired)return;const action=button.dataset.balcao;const body={code};
    if(confirmRecipient)body.recipientConfirmed=result.querySelector('#atendimento-titular')?.checked===true;
    if(action==='complete'){body.receivedAndDelivered=true;if(order.paymentStatus==='PENDING'){body.method=result.querySelector('select').value;if(!body.method)return;}}
    if(action==='cancel'){const reason=prompt('Motivo do cancelamento (mínimo 3 caracteres):');if(!reason||reason.trim().length<3)return;body.reason=reason.trim();if(!confirm('Cancelar o pedido e devolver os itens ao estoque?'))return;}
    busy(async()=>{
      const response=await api(`/staff/orders/${encodeURIComponent(order.id)}/${action}`,{method:'POST',body});
      if(action==='complete'){
        const done=response.completed;
        order={...order,...done,status:'COMPLETED',paymentStatus:'PAID',
          counterPayment:order.counterPayment||{createdAt:done.pickedUpAt,employee:{name:user.name}}};
        queue.open(null);queue.poll();drawCompleted(order,true);
      }else await lookup(code);
    });
  });
}
