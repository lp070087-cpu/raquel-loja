import {api} from './api.js';
import {esc,icone} from './utils.js';
import {authBusy,authError,authField,authSubmit} from './auth-ui.js';
import {monograma} from './marca.js';

export async function montarAcessosBalcao(root,employees){
  const box=document.createElement('section');box.className='admin-summary-panel admin-counter-access';root.querySelector('[data-list]').append(box);
  async function draw(){
    box.innerHTML='<p role="status">Consultando os acessos do balcão…</p>';
    try{
      const {terminals}=await api('/admin/terminals');
      box.innerHTML=`<div class="rm-queue-heading"><h2>${icone('computador',20)} Acesso rápido do balcão</h2></div><p class="admin-section-note">Autorize este computador para a equipe entrar com o PIN individual.</p><button type="button" class="btn btn--pequeno" data-enroll-terminal>Autorizar este computador</button><div class="admin-counter-people">${employees.filter(e=>e.role==='STAFF').map(e=>`<div><strong>${esc(e.name)}</strong><button class="btn btn--pequeno btn--contorno" data-set-pin="${esc(e.id)}">Definir PIN</button><button class="link-simples" data-remove-pin="${esc(e.id)}">Desativar PIN</button></div>`).join('')||'<p class="texto-2">Libere um funcionário para configurar o PIN.</p>'}</div><h3>Computadores autorizados</h3><div class="admin-counter-people">${terminals.map(t=>`<div><span>${esc(t.name)}<small>${t.revokedAt?'Revogado':Date.parse(t.expiresAt)<=Date.now()?'Expirado':`Autorizado até ${esc(new Date(t.expiresAt).toLocaleDateString('pt-BR'))}`}</small></span>${!t.revokedAt&&Date.parse(t.expiresAt)>Date.now()?`<button class="btn btn--pequeno btn--contorno" data-revoke-terminal="${esc(t.id)}">Revogar acesso</button>`:''}</div>`).join('')||'<p class="texto-2">Nenhum computador autorizado.</p>'}</div><div data-counter-editor></div>`;
    }catch(error){box.innerHTML=`<p role="alert">${esc(error.message)}</p>`;}
  }
  box.addEventListener('click',event=>{
    const target=event.target.closest('[data-enroll-terminal],[data-set-pin],[data-remove-pin],[data-revoke-terminal]');if(!target)return;
    const isPin=target.hasAttribute('data-set-pin'),enroll=target.hasAttribute('data-enroll-terminal');
    const path=enroll?'/admin/terminals':isPin||target.hasAttribute('data-remove-pin')?`/admin/employees/${encodeURIComponent(target.dataset.setPin||target.dataset.removePin)}/pin`:`/admin/terminals/${encodeURIComponent(target.dataset.revokeTerminal)}`;
    const title=enroll?'Autorizar este computador':isPin?'Definir PIN individual':target.hasAttribute('data-remove-pin')?'Desativar PIN':'Revogar computador';
    const slot=box.querySelector('[data-counter-editor]');
    slot.innerHTML=`<form class="admin-pin-form"><h3>${title}</h3>${enroll?'<label>Nome do computador<input class="entrada" name="name" required maxlength="80" placeholder="Ex.: Balcão 1"></label>':''}${isPin?'<label>PIN de 6 dígitos<input class="entrada" name="pin" type="password" inputmode="numeric" autocomplete="new-password" pattern="[0-9]{6}" minlength="6" maxlength="6" required></label><label>Confirmar PIN<input class="entrada" name="confirmPin" type="password" inputmode="numeric" autocomplete="new-password" pattern="[0-9]{6}" minlength="6" maxlength="6" required></label>':''}<label>Senha da administração<input class="entrada" name="currentPassword" type="password" autocomplete="current-password" required maxlength="128"></label><p role="status" data-counter-feedback></p><div class="admin-actions"><button class="btn btn--pequeno" type="submit">${title}</button><button class="btn btn--pequeno btn--contorno" type="button" data-counter-cancel>Cancelar</button></div></form>`;
    slot.querySelector('[data-counter-cancel]').addEventListener('click',()=>slot.replaceChildren());slot.querySelector('input').focus({preventScroll:true});
    slot.querySelector('form').addEventListener('submit',async e=>{
      e.preventDefault();const form=e.currentTarget,feedback=form.querySelector('[data-counter-feedback]'),button=form.querySelector('[type="submit"]');if(!form.reportValidity())return;
      if(isPin&&form.elements.pin.value!==form.elements.confirmPin.value){feedback.textContent='Os PINs precisam ser iguais.';return;}
      button.disabled=true;feedback.textContent='Confirmando acesso…';
      try{await api(path,{method:enroll?'POST':isPin?'PUT':'DELETE',body:{currentPassword:form.elements.currentPassword.value,...(enroll?{name:form.elements.name.value.trim()}:{}),...(isPin?{pin:form.elements.pin.value}:{})}});form.reset();await draw();}
      catch(error){feedback.textContent=error.message;button.disabled=false;form.elements.currentPassword.value='';if(isPin){form.elements.pin.value='';form.elements.confirmPin.value='';}}
    });
  });await draw();
}

export function montarLoginBalcao(){
  const standard=document.querySelector('#login-convencional');
  const box=document.querySelector('#login-balcao');
  if(!standard||!box)return;
  const button=document.createElement('button');
  button.type='button';button.className='btn btn--contorno rm-auth__secondary';
  button.innerHTML=`${icone('chave',18)} Entrar com nome e PIN`;
  standard.append(button);
  const feedback=document.getElementById('erro-login');
  function renderPin(terminal,employees){
    standard.hidden=true;box.hidden=false;
    box.innerHTML=`<div class="rm-auth__panel"><h1 tabindex="-1">Acesso rápido</h1><p class="rm-auth__intro">Computador autorizado: ${esc(terminal.name)}.</p>
      <form id="form-pin" class="rm-auth__form">
        <div class="rm-auth__profile"><span class="rm-auth__avatar" aria-hidden="true">${icone('usuarios',20)}</span>
        <div class="rm-auth__field"><label for="operador-pin">Funcionário</label><select id="operador-pin" class="entrada" name="employeeId" aria-describedby="operador-pin-error" required><option value="">Selecione seu nome</option>${employees.map(e=>`<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('')}</select><small class="rm-auth__error" id="operador-pin-error" data-auth-error></small></div></div>
        ${authField({id:'pin-individual',name:'pin',type:'password',label:'PIN individual',icon:'chave',attrs:'inputmode="numeric" pattern="[0-9]{6}" minlength="6" maxlength="6" autocomplete="off"',hint:'Digite os seis dígitos do seu PIN.'})}
        <p class="rm-auth__message" role="status" data-pin-feedback></p>
        ${authSubmit('Entrar')}
      </form><div class="rm-auth__links"><button class="rm-auth__link" type="button" data-standard-login>Voltar ao login convencional</button></div></div>`;
    box.querySelector('h1').focus();
    const form=box.querySelector('form');
    form.elements.employeeId.addEventListener('change',()=>{
      const name=employees.find(e=>e.id===form.elements.employeeId.value)?.name;
      const avatar=box.querySelector('.rm-auth__avatar');
      if(name) avatar.textContent=monograma(name);
      else avatar.innerHTML=icone('usuarios',20);
    });
    box.querySelector('[data-standard-login]').addEventListener('click',()=>{
      box.replaceChildren();box.hidden=true;standard.hidden=false;button.focus();
    });
    form.addEventListener('submit',async event=>{
      event.preventDefault();
      if(!form.reportValidity())return;
      const submit=form.querySelector('[type="submit"]'),status=form.querySelector('[data-pin-feedback]');
      authBusy(submit,'busy');status.textContent='Verificando PIN…';status.dataset.error='false';
      try{
        await api('/counter/login',{method:'POST',body:{employeeId:form.elements.employeeId.value,pin:form.elements.pin.value}});
        form.reset();authBusy(submit,'success');status.textContent='Acesso confirmado.';
        location.replace('funcionario.html');
      }catch(error){
        form.elements.pin.value='';
        if(error.status===401){authError(form.elements.pin,error.message);status.textContent='';form.elements.pin.focus();}
        else{status.textContent=error.message;status.dataset.error='true';}
        authBusy(submit,'');
      }
    });
  }
  button.addEventListener('click',async()=>{
    button.disabled=true;
    feedback.textContent='Verificando autorização do computador…';feedback.dataset.error='false';
    try{
      const {terminal,employees}=await api('/counter/access');
      feedback.textContent='';
      renderPin(terminal,employees);
    }catch(error){
      feedback.textContent=`${error.message} A administração pode autorizar este computador em Funcionários.`;
      feedback.dataset.error='true';
    }
    finally{button.disabled=false;}
  });
  if(new URLSearchParams(location.search).get('modo')==='balcao')button.click();
}
