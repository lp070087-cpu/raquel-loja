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
  const key = 'rm_sound_' + user.id;
  const box = document.createElement('section');
  box.className = 'rm-box';
  box.innerHTML = `<h2>Preferências</h2><label><input type="checkbox" ${localStorage.getItem(key) === '1' ? 'checked' : ''}> Som de novos pedidos neste navegador</label><h2>Sessões ativas</h2>${sessions.map((s) => `<p>Desde ${new Date(s.createdAt).toLocaleString('pt-BR')} · ${s.current ? 'Esta sessão' : `<button data-session="${esc(s.id)}" class="btn btn--contorno">Encerrar sessão</button>`}</p>`).join('')}`;
  box.querySelector('input').onchange = (e) => localStorage.setItem(key, e.target.checked ? '1' : '0');
  box.onclick = async (e) => {
    if (e.target.dataset.session)
      try {
        await api('/sessions/' + encodeURIComponent(e.target.dataset.session), { method: 'DELETE' });
        e.target.parentNode.remove();
      } catch (err) {
        avisar(err.message);
      }
  };
  if(terminals.length)box.insertAdjacentHTML('beforeend','<h2>Aparelhos do balcão</h2>'+terminals.map(t=>'<p>'+esc(t.name)+' · '+(t.revokedAt?'Revogado':Date.parse(t.expiresAt)<Date.now()?'Expirado':'Autorizado')+'</p>').join(''))
  root.append(box);
}
export async function options(root, loyalty, refresh) {
  const { rules: r } = await api('/admin/operations');
  const box = document.createElement('section');
  box.className = 'rm-box';
  const fields = loyalty
    ? {
        enabled: 'Programa ativo',
        rate: 'Pontos por real',
        minimum: 'Compra elegível (centavos)',
        threshold: 'Pontos por resgate',
        percent: 'Usar percentual',
        value: 'Desconto (centavos ou %)',
        days: 'Validade em dias (0 sem prazo)',
        useMinimum: 'Compra mínima para usar (centavos)',
        cap: 'Limite de desconto (centavos, 0 sem limite)',
        combine: 'Combinar com cupons',
        earnDiscounted: 'Pontuar compras com desconto',
      }
    : {
        pickup: 'Retirada na loja',
        delivery: 'Entrega em domicílio',
        zone: 'Prefixo do CEP atendido (5 a 8 dígitos)',
        fee: 'Frete local (centavos)',
        operational: 'Equipe e cobrança na entrega disponíveis',
      };
  box.innerHTML = `<h2>${loyalty ? 'Programa de fidelidade' : 'Formas de atendimento'}</h2><p>${loyalty ? 'Pontos inteiros sobre o valor líquido sem frete, arredondados para baixo após pagamento.' : 'O cliente verá apenas os serviços ativos. Para entrega, configure CEP, frete e operação local.'}</p><form class="admin-editor-form"><div class="admin-field-grid">${Object.entries(
    fields,
  )
    .map(([k, label]) =>
      typeof r[k] === 'boolean'
        ? `<label class="admin-check"><input name="${k}" type="checkbox" ${r[k] ? 'checked' : ''}> ${label}</label>`
        : `<label>${label}<input class="entrada" name="${k}" ${k === 'zone' ? 'pattern="[0-9]{5,8}"' : 'type="number" required min="0" step="' + (k === 'rate' ? '0.01' : '1') + '"'} value="${esc(r[k])}"></label>`,
    )
    .join(
      '',
    )}<label hidden>Confirme sua senha para alterar regras financeiras<input class="entrada" type="password" autocomplete="current-password" name="pass"></label></div><p data-form-error role="alert"></p><button class="btn" type="submit">Salvar regras</button></form>`;
  const form = box.querySelector('form'),
    f = form.elements;
  form.oninput = () => {
    f.pass.required = !!(loyalty || (f.fee && +f.fee.value !== r.fee));
    f.pass.parentNode.hidden = !f.pass.required;
    if (f.zone) {
      f.zone.required = f.delivery.checked;
      f.operational.required = f.delivery.checked;
    }
  };
  form.oninput();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const rules = { ...r };
    for (const k in fields)
      rules[k] = typeof r[k] === 'boolean' ? f[k].checked : k === 'zone' ? f[k].value : Number(f[k].value);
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
  tools.onclick = async (e) => {
    const b = e.target;
    if (b.tagName !== 'BUTTON') return;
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
            ? 'Atual: ' + p.stock + ' → Final: ' + (p.stock + Number(f.qty.value))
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
  };
}
