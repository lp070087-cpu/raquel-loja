import { api } from './api.js';
import { moeda, esc } from './utils.js';
import { carrinho, inicializarComercio } from './carrinho.js';
import { criarPedido } from './comercio-api.js';
import * as cupom from './cupom.js';
export async function benefits() {
  const { rules: r } = await api('/options');
  if (!r.enabled) return '';
  const points = await api('/points');
  return `<section class="rm-box"><h3>Fidelidade · ${points.balance} pontos</h3><p>${r.threshold} pontos valem ${r.percent ? r.value + '%' : moeda(r.value / 100)}. Faltam ${Math.max(0, r.threshold - points.balance)} pontos para o próximo resgate.</p><details><summary>Movimentações</summary>${points.history
    .reverse()
    .map(
      (h) =>
        `<p>${new Date(h.createdAt).toLocaleDateString('pt-BR')} · ${{ earn: 'Compra', spend: 'Resgate', 'undo-earn': 'Estorno', 'undo-spend': 'Devolução' }[h.kind]} · ${h.amount} pontos ${h.expiresAt ? ' · validade ' + new Date(h.expiresAt).toLocaleDateString('pt-BR') : ''}</p>`,
    )
    .join('')}</details></section>`;
}
export async function checkout(root) {
  root.innerHTML = '<p role="status">Conferindo produtos e disponibilidade…</p>';
  try {
    const [signed, { rules: r }] = await Promise.all([inicializarComercio(), api('/options')]);
    const items = carrinho.detalhados();
    const { orders } = signed ? { orders: [] } : await api('/guest');
    const previous = orders.length
      ? `<section class="rm-box"><h3>Pedidos deste navegador</h3>${orders.map((o) => `<a class="btn btn--contorno" href="pedido.html?id=${encodeURIComponent(o.id)}">${esc(o.orderNumber)}</a>`).join('')}</section>`
      : '';
    if (!items.length || (!r.pickup && !r.delivery)) {
      root.innerHTML = `<p class="mensagem">${items.length ? 'Atendimento temporariamente indisponível.' : 'Seu carrinho está vazio.'}</p><a href="catalogo.html" class="btn">Ver produtos</a>${previous}`;
      return;
    }
    const user = signed ? (await api('/profile')).user : null;
    if (signed) await cupom.revalidarSeguro();
    const subtotal = Math.round(carrinho.subtotal() * 100),
      discount = signed ? Math.round((cupom.atual()?.desconto || 0) * 100) : 0;
    const points = signed && r.enabled ? (await api('/points')).balance : 0;
    const redeemable = r.enabled && points >= r.threshold && subtotal >= r.useMinimum && (!discount || r.combine);
    const modes = [
      r.pickup && ['PICKUP', 'Retirada na loja'],
      r.delivery && ['DELIVERY', 'Entrega local · ' + moeda(r.fee / 100)],
    ].filter(Boolean);
    root.innerHTML = `<form class="rm-checkout"><section class="rm-box"><h2>${user ? 'Dados da conta' : 'Comprar como visitante'}</h2>
 ${user ? `<p>${esc(user.name)} · ${esc(user.phone)} <a href="conta.html">Atualizar</a></p>` : `<label>Nome<input class="entrada" name="customer" autocomplete="name" minlength="3" maxlength="100" required></label><label>Telefone com DDD<input class="entrada" type="tel" autocomplete="tel" name="phone" maxlength="16" required></label><p>${r.enabled ? 'Ganhe ' + r.rate + ' ponto(s) por real em compras elegíveis com uma conta. ' : ''}<a href="conta.html?next=checkout.html">Entrar ou criar conta</a></p><p class="micro">Guarde o código. A consulta fica disponível neste navegador por 30 dias pelo checkout.</p>`}
 <h2>Atendimento</h2>${modes.map(([id, label], i) => `<label class="rm-mode"><input type="radio" name="mode" value="${id}" ${i ? '' : 'checked'}> ${label}</label>`).join('')}
 <fieldset hidden disabled><legend>Entrega local · CEP iniciado por ${esc(r.zone)}</legend><label>CEP<input class="entrada" name="zip" inputmode="numeric" autocomplete="postal-code" maxlength="9" required></label><label>Endereço, número, bairro e cidade<textarea class="entrada" name="address" minlength="8" maxlength="300" required></textarea></label></fieldset></section>
 <aside class="rm-box"><h2>Seu pedido</h2>${items.map((i) => `<p>${i.qtd} × ${esc(i.nome)} · <b>${moeda(i.subtotal)}</b></p>`).join('')}<a href="carrinho.html">Editar carrinho</a>
 ${discount ? ' · Cupom −' + moeda(discount / 100) : ''}
 ${redeemable ? `<label class="rm-mode"><input type="checkbox" name="redeem"> Usar ${r.threshold} pontos</label>` : ''}
 <h2 data-total></h2><p data-pay></p><p role="alert"></p><button type="submit" class="btn btn--bloco">Finalizar pedido</button></aside></form>${previous}`;
    const form = root.querySelector('form'),
      f = form.elements,
      area = form.querySelector('fieldset'),
      button = form.querySelector('button'),
      error = form.querySelector('[role=alert]');
    const key = 'rm_checkout_' + JSON.stringify([user?.id, items.map((i) => [i.id, i.qtd])]);
    const idempotencyKey = sessionStorage.getItem(key) || crypto.randomUUID();
    sessionStorage.setItem(key, idempotencyKey);
    let expectedTotal;
    function update() {
      const delivery = f.mode.value === 'DELIVERY';
      area.disabled = area.hidden = !delivery;
      const net = subtotal - discount;
      const benefit = f.redeem?.checked
        ? Math.min(net, r.cap || net, r.percent ? Math.floor((net * r.value) / 100) : r.value)
        : 0;
      expectedTotal = net - benefit + (delivery ? r.fee : 0);
      form.querySelector('[data-total]').textContent = 'Total ' + moeda(expectedTotal / 100);
      form.querySelector('[data-pay]').textContent = delivery
        ? 'Pagamento na entrega.'
        : 'Pagamento na retirada, diretamente na loja.';
    }
    form.onchange = update;
    update();
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (button.disabled) return;
      button.disabled = true;
      error.textContent = 'Conferindo o pedido…';
      try {
        const phone = (user?.phone || f.phone?.value || '').replace(/\D/g, '');
        if (!signed && !/^\d{10,11}$/.test(phone)) throw Error('Informe o telefone com DDD.');
        const zip = f.zip.value.replace(/\D/g, '');
        if (!area.disabled && (zip.length !== 8 || !zip.startsWith(r.zone)))
          throw Error('Confira o CEP da área atendida.');
        const { order } = await criarPedido({
          expectedTotal,
          idempotencyKey,
          fulfillmentType: f.mode.value,
          couponCode: signed ? cupom.codigoSalvo() || undefined : undefined,
          redeem: !!f.redeem?.checked,
          destination: area.disabled ? undefined : { zip, address: f.address.value, contact: phone },
          guest: signed
            ? undefined
            : { name: f.customer.value, phone, items: items.map((i) => ({ productId: i.id, quantity: i.qtd })) },
        });
        sessionStorage.removeItem(key);
        cupom.limpar();
        if (!signed) carrinho.limpar();
        location.assign('pedido.html?id=' + encodeURIComponent(order.id));
      } catch (err) {
        button.disabled = false;
        error.textContent = err.message;
      }
    };
  } catch (err) {
    root.textContent = err.message;
  }
}
