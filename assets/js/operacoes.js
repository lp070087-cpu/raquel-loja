import {centavosCampo,ligarDinheiro,moedaCampo} from './dinheiro.js';
import { api } from './api.js';
import { esc, avisar } from './utils.js';
export function modal(target) {
  const dialog = document.createElement('dialog');
  dialog.className = 'rm-dialog';
  dialog.append(...target.childNodes);
  target.append(dialog);
  dialog.addEventListener('cancel', (e) => {
    if (dialog.querySelector('button[type=submit]:disabled')) e.preventDefault();
  });
  dialog.onclose = () => dialog.remove();
  dialog.onclick = (e) => {
    if (e.target === dialog && !dialog.querySelector('form')) dialog.close();
  };
  dialog.showModal();
  return dialog;
}
export async function saved(root) {
  const btn = root.querySelector('form.admin-editor-form button[type=submit]:disabled');
  if (!btn) return;
  btn.textContent = '✓ Salvo';
  btn.classList.add('rm-ok');
  btn.closest('form').querySelector('[data-form-error]').textContent = '';
  await new Promise((r) => setTimeout(r, 650));
  btn.closest('dialog')?.close();
}
export async function preferences(root, user) {
  const [{sessions},{terminals}]=await Promise.all([api('/sessions'),api('/admin/terminals')]);
  const box=root.querySelector('[data-account-security]');
  const prefs=root.querySelector('[data-account-prefs]');
  const sound='rm_sound_'+user.id, unread='rm_notices_'+user.id;
  prefs.insertAdjacentHTML('beforeend',`<label><input type="checkbox" data-sound ${localStorage.getItem(sound)==='1'?'checked':''}> Som de novos pedidos neste aparelho</label>
    <label><input type="checkbox" data-unread ${localStorage.getItem(unread)==='unread'?'checked':''}> Mostrar apenas notificações não lidas</label>
    <a href="#configuracoes">Configurações operacionais</a>`);
  prefs.querySelector('[data-sound]').onchange=e=>localStorage.setItem(sound,e.target.checked?'1':'0');
  prefs.querySelector('[data-unread]').onchange=e=>localStorage.setItem(unread,e.target.checked?'unread':'all');
  box.insertAdjacentHTML('beforeend',`<h3>Sessões conectadas</h3><p>Os horários ajudam a reconhecer onde seu acesso foi iniciado.</p>
    <ul class="rm-session-list">${sessions.map(s=>`<li ${s.current?'':'data-other-session'}>${s.current?'Este acesso':'Outro acesso'} · ${new Date(s.createdAt).toLocaleString('pt-BR')} ${s.current?'':`<button type="button" data-session="${esc(s.id)}" class="btn btn--contorno">Encerrar</button>`}</li>`).join('')}</ul>
    ${sessions.some(s=>!s.current)?'<button type="button" class="btn btn--contorno" data-other>Encerrar outras sessões</button>':''}
    <h3>Dispositivos do balcão</h3><p>${terminals.filter(t=>!t.revokedAt&&Date.parse(t.expiresAt)>Date.now()).length} autorizado(s). <a href="#funcionarios">Gerenciar dispositivos</a></p>`);
  box.addEventListener('click',async e=>{
    const button=e.target.closest('[data-session],[data-other]');
    if(!button)return;
    if(button.hasAttribute('data-other')&&!window.confirm('Encerrar todas as outras sessões desta conta?'))return;
    button.disabled=true;
    try{
      if(button.dataset.session){
        await api('/sessions/'+encodeURIComponent(button.dataset.session),{method:'DELETE'});
        button.closest('li').remove();
      }else{
        await api('/sessions/others',{method:'DELETE'});
        box.querySelectorAll('[data-other-session]').forEach(li=>li.remove());
      }
      if(!box.querySelector('[data-other-session]'))box.querySelector('[data-other]')?.remove();
      avisar('Sessões atualizadas.');
    }catch(err){avisar(err.message,'erro');button.disabled=false;}
  });
}
export async function options(root, loyalty, refresh) {
  const { rules: r, summary } = await api('/admin/operations');
  const box = document.createElement('section');
  box.className = 'rm-box';
  const fields = loyalty
    ? {
        enabled: 'Ativar programa',
        rate: 'Pontos por real',
        minimum: 'Valor mínimo da compra (R$)',
        threshold: 'Pontos por resgate',
        percent: 'Usar percentual',
        value: 'Desconto',
        days: 'Validade em dias (0 sem prazo)',
        useMinimum: 'Compra mínima para resgatar (R$)',
        cap: 'Limite de desconto (R$) · zero sem limite',
        combine: 'Combinar com cupons',
        earnDiscounted: 'Pontuar compras com desconto',
      }
    : {
        pickup: 'Retirada na loja',
        delivery: 'Entrega em domicílio',
        zone: 'Prefixo do CEP atendido (5 a 8 dígitos)',
        fee: 'Frete local (R$)',
        operational: 'Equipe e cobrança na entrega disponíveis',
      };
  const isMoney=(key)=>['minimum','useMinimum','cap','fee'].includes(key);
  function field(k){
    const label=fields[k],value=r[k];
    if(k==='value')return `<label data-fixed>Desconto (R$)<input class="entrada" name="fixed" data-money value="${moedaCampo(r.percent?0:r.value)}" inputmode="numeric" maxlength="20"></label>
      <label data-percent>Desconto (%)<input class="entrada" name="percentage" type="number" min="1" max="100" step="1" value="${r.percent?r.value:1}"></label>`;
    if(typeof value==='boolean')return `<label class="admin-check ${k==='enabled'?'rm-switch':''}"><input name="${k}" type="checkbox" ${k==='enabled'?'role="switch"':''} ${value?'checked':''}> ${label}</label>`;
    if(isMoney(k))return `<label>${label}<input class="entrada" data-money name="${k}" inputmode="numeric" maxlength="20" value="${moedaCampo(value)}"></label>`;
    return `<label>${label}<input class="entrada" name="${k}" ${k==='zone'?'pattern="[0-9]{5,8}"':'type="number" required min="'+(k==='threshold'?1:0)+'" step="'+(k==='rate'?'0.01':'1')+'"'} value="${esc(value)}"></label>`;
  }
  const group=(title,keys)=>`<fieldset class="admin-settings-group"><legend>${title}</legend>${keys.map(field).join('')}</fieldset>`;
  box.innerHTML=`<h2>${loyalty?'Programa de fidelidade':'Formas de atendimento'}</h2>
    <p>${loyalty?'Recompense seus clientes e incentive novas compras.':'O cliente verá apenas os serviços ativos. Para entrega, configure CEP, frete e operação local.'}</p>
    ${loyalty&&summary?`<div class="rm-loyalty-stats"><span><b>${summary.participants}</b> Participantes</span><span><b>${summary.earned}</b> Pontos creditados líquidos</span><span><b>${summary.redeemed}</b> Resgates não estornados</span><span><b>${moedaCampo(summary.discountCents)}</b> Descontos concedidos</span></div>`:''}
    <form class="admin-editor-form">
    ${loyalty?field('enabled'):''}<div class="admin-field-grid">
    ${loyalty?[
      group('1. Acúmulo de pontos',['rate','minimum','earnDiscounted']),
      group('2. Conversão em benefício',['threshold','percent','value']),
      group('3. Validade dos pontos',['days']),
      group('4. Limites e condições',['useMinimum','cap','combine'])
    ].join(''):Object.keys(fields).map(field).join('')}
    </div>
    ${loyalty?`<section class="rm-loyalty-simulator"><h3>Simulador de benefícios</h3><label>Valor da compra simulada<input class="entrada" data-money name="simulation" value="R$ 500,00" inputmode="numeric" maxlength="20"></label><output aria-live="polite"></output></section>`:''}
    <label hidden>Confirme sua senha para alterar regras financeiras<input class="entrada" type="password" autocomplete="current-password" name="pass"></label>
    <p data-form-error role="alert"></p><button class="btn" type="submit">Salvar regras</button></form>`;
  const form = box.querySelector('form'),
    f = form.elements;
  form.querySelectorAll('[data-money]').forEach(ligarDinheiro);
  function readRules(){
    const rules={...r};
    for(const k in fields){
      if(k==='value')rules.value=f.percent.checked?Number(f.percentage.value):centavosCampo(f.fixed.value);
      else rules[k]=typeof r[k]==='boolean'?f[k].checked:k==='zone'?f[k].value:isMoney(k)?centavosCampo(f[k].value):Number(f[k].value);
    }
    return rules;
  }
  function update(){
    const changed=readRules();
    f.pass.required=Object.keys(fields).some(k=>!['pickup','delivery','zone','operational'].includes(k)&&changed[k]!==r[k]);
    f.pass.parentNode.hidden=!f.pass.required;
    if(f.zone)f.zone.required=f.delivery.checked;
    if(!loyalty)return;
    f.fixed.closest('label').hidden=f.fixed.disabled=changed.percent;
    f.percentage.closest('label').hidden=f.percentage.disabled=!changed.percent;
    const value=centavosCampo(f.simulation.value);
    const rate=Number(f.rate.value);
    const points=value>=changed.minimum&&Number.isSafeInteger(value)&&Number.isFinite(rate)&&rate>=0&&rate<=100
      ? Number(BigInt(value)*BigInt(Math.round(rate*100))/10000n):0;
    let benefit=changed.percent&&Number.isSafeInteger(value)&&Number.isInteger(changed.value)?Number(BigInt(value)*BigInt(changed.value)/100n):changed.value;
    if(!Number.isSafeInteger(benefit)||benefit<0)benefit=0;
    benefit=Math.min(benefit,changed.cap||benefit,value);
    form.querySelector('output').textContent=`${moedaCampo(value)} → ${points} ponto(s). ${changed.threshold} ponto(s) → ${changed.percent?changed.value+'%':moedaCampo(changed.value)} de desconto. ${value<changed.useMinimum?'Compra abaixo do mínimo para resgate.':'Benefício nesta compra, se houver saldo: '+moedaCampo(benefit)+'.'}`;
  }
  form.addEventListener('input',update);
  form.addEventListener('change',update);
  update();
  form.onsubmit=async e=>{
    e.preventDefault();
    const rules=readRules();
    const b = form.querySelector('button');
    b.disabled = true;
    try {
      await api('/admin/operations', {
        method: 'PUT',
        body: { rules, previous: r, currentPassword: f.pass.value || undefined },
      });
      await saved(box);
      await refresh();
    } catch (err) {
      box.querySelector('p[role]').textContent = err.message;
      b.disabled = false;
    }
  };
  if (!loyalty) {
    root.querySelector('[data-editor]').before(box);
    return;
  }
  const tabs = document.createElement('div');
  tabs.className = 'admin-actions';
  tabs.innerHTML =
    '<button class="btn">Cupons de desconto</button><button class="btn btn--contorno">Programa de fidelidade</button>';
  const content = [...root.children];
  root.prepend(tabs);
  root.append(box);
  box.hidden = true;
  tabs.onclick = (e) => {
    if (e.target.tagName !== 'BUTTON') return;
    box.hidden = e.target === tabs.firstChild;
    content.forEach((c) => (c.hidden = !box.hidden));
    for (const b of tabs.children) b.classList.toggle('btn--contorno', b !== e.target);
  };
}
const selection = new Set();
export function inventory(root, products, path, editor, refresh) {
  const list = root.querySelector('[data-stock-list]'),
    tools = document.createElement('section');
  tools.className = 'rm-box admin-actions';
  tools.innerHTML = `<button class="btn" data-add>Adicionar ao estoque</button><label><input type="checkbox" data-page> Página inteira</label><button class="btn btn--contorno" data-filter>Todos do filtro</button><button class="btn btn--contorno" data-all>Todo o estoque</button><button class="btn btn--contorno" data-clear>Cancelar seleção</button><strong></strong><button class="btn btn--contorno" data-zero>Zerar estoque selecionado</button><button hidden class="btn btn--contorno" data-restore>Recuperar último zeramento</button>`;
  const add=tools.querySelector('[data-add]');
  root.querySelector('[data-stock-new]').after(add);
  list.before(tools);
  const sync = () => {
    for (const el of list.querySelectorAll('[data-pick]')) el.checked = selection.has(el.dataset.pick);
    tools.querySelector('strong').textContent = selection.size + ' selecionados';
    tools.querySelector('[data-zero]').disabled = !selection.size;
    tools.querySelector('[data-page]').checked = !!products.length && products.every((p) => selection.has(p.id));
  };
  sync();
  list.onchange = (e) => {
    if (e.target.dataset.pick) {
      selection[e.target.checked ? 'add' : 'delete'](e.target.dataset.pick);
      sync();
    }
  };
  tools.querySelector('[data-page]').onchange = (e) => {
    products.forEach((p) => selection[e.target.checked ? 'add' : 'delete'](p.id));
    sync();
  };
  const endpoint = '/admin/selection';
  const restore = tools.querySelector('[data-restore]');
  api('/admin/last-zero')
    .then((d) => (restore.hidden = !d.last))
    .catch(() => {});
  root.addEventListener('click',async e=>{
    const b=e.target.closest('button');
    if(!b||(b!==add&&!tools.contains(b)))return;
    if (b.hasAttribute('data-clear')) {
      selection.clear();
      sync();
      return;
    }
    b.disabled = true;
    try {
      const { products: rows, last } = await api(b.hasAttribute('data-filter') ? path : endpoint);
      if (b.hasAttribute('data-add')) {
        const form = editor(
          root,
          'Adicionar ao estoque',
          `<label>Buscar por nome<input type="search" class="entrada" name="query"></label><label>Produto<select class="entrada" name="product" required></select></label><label>Unidades a acrescentar<input type="number" class="entrada" name="qty" min="1" max="1000000" required value="1"></label><output></output><a href="#produtos">Cadastrar novo produto</a>`,
          async (data) => {
            const p = rows.find((x) => x.id === data.product);
            await api('/admin/stock/' + encodeURIComponent(p.id), {
              method: 'POST',
              body: { delta: +data.qty, expectedStock: p.stock, reason: 'Reposição' },
            });
            await saved(root);
            await refresh();
          },
          'Confirmar reposição',
        );
        const f = form.elements;
        function update() {
          const p = rows.find((x) => x.id === f.product.value);
          form.querySelector('output').textContent = p
            ? 'Atual: ' + p.stock + ' · Adicionar: ' + Number(f.qty.value) + ' · Final: ' + (p.stock + Number(f.qty.value))
            : 'Nenhum produto encontrado';
        }
        f.query.oninput = () => {
          f.product.replaceChildren(
            ...rows
              .filter((x) => x.name.toLowerCase().includes(f.query.value.toLowerCase()))
              .map((x) => new Option(x.name, x.id)),
          );
          update();
        };
        f.query.oninput();
        form.oninput = update;
        return;
      }
      if (b.hasAttribute('data-all') || b.hasAttribute('data-filter')) {
        selection.clear();
        rows.forEach((p) => selection.add(p.id));
        return;
      }
      const undo = b === restore,
        chosen = rows.filter((p) => selection.has(p.id)),
        sum = (k) => chosen.reduce((n, p) => n + p[k], 0);
      if (undo && !last) throw Error('Atualize o estoque.');
      editor(
        root,
        undo ? 'Recuperar saldos' : 'Zerar estoque selecionado',
        `<p>${undo ? 'A recuperação será bloqueada se os saldos mudaram.' : chosen.length + ' produtos · ' + sum('stock') + ' unidades disponíveis serão zeradas. ' + sum('reserved') + ' reservadas permanecem vinculadas aos pedidos.'}</p><label><input type="checkbox" required> Confirmo esta operação</label><label>Senha administrativa<input class="entrada" type="password" name="currentPassword" autocomplete="current-password" required></label>`,
        async (data) => {
          await api('/admin/inventory', {
            method: 'POST',
            body: {
              confirm: true,
              currentPassword: data.currentPassword,
              ...(undo
                ? { restore: last }
                : { items: chosen.map(({ id, stock, updatedAt }) => ({ id, stock, updatedAt })) }),
            },
          });
          selection.clear();
          await saved(root);
          await refresh();
        },
        undo ? 'Recuperar' : 'Confirmar zeramento',
      );
    } catch (err) {
      avisar(err.message);
    } finally {
      b.disabled = false;
      sync();
    }
  });
}
