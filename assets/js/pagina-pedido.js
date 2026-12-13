/* ============================================================================
   PÁGINA — PEDIDO (confirmação)
   ----------------------------------------------------------------------------
   É a tela que a cliente vê depois de fechar. Mostra o CÓDIGO DE RETIRADA
   quando o pedido é para retirada na loja, ou os dados de envio quando é
   entrega.

   O pedido pertence à sessão autenticada e é consultado na API. Código de
   retirada e totais vêm do servidor, sem consultar pedidos do navegador.
   ============================================================================ */

import { LOJA, produtoPorId } from './dados.js';
import { moeda, esc, icone, avisar, dataHora, prepararRevelar } from './utils.js';
import { nomeStatus, corStatus } from './carrinho.js';
import { api, apiBase } from './api.js';
import { linhaProduto } from './componentes.js';
import {localRetirada} from './retirada-local.js';

export async function montarPedido() {
  const alvo = document.getElementById('pedido-container');
  if (!alvo) return;

  const q = new URLSearchParams(window.location.search);
  const id = q.get('id');
  alvo.innerHTML = '<p class="mensagem" role="status">Consultando seu pedido…</p>';
  let pedido;
  try {
    if (!id) throw new Error('Selecione um pedido em Minha Conta.');
    const [resultado,perfilResult] = await Promise.all([api('/orders/' + encodeURIComponent(id)),api('/profile').catch(()=>({user:null}))]);
    const remoto = resultado.order || resultado;
    const endereco = remoto.addressSnapshot || {};
    const perfil = perfilResult.user;
    pedido = {
      guest:!!remoto.guestName,id: remoto.orderNumber, criadoEm: remoto.createdAt,
      tipo: remoto.fulfillmentType === 'PICKUP' ? 'retirada' : 'entrega',
      status: ({ PENDING: 'aguardando-retirada', CONFIRMED: 'aguardando-retirada', READY: 'aguardando-retirada', READY_FOR_PICKUP: 'aguardando-retirada', SHIPPED: 'em-transito', COMPLETED: 'concluido', CANCELLED: 'cancelado' })[remoto.status] || remoto.status,
      codigoRetirada: remoto.pickupCode || null, recuperacaoRetirada: remoto.pickupRecoveryRequired === true,
      retiradoEm: remoto.pickedUpAt,
      cliente: { nome: perfil?.name || remoto.guestName || '', telefone: perfil?.phone || remoto.guestPhone || '', email: perfil?.email || '' },
      itens: remoto.items.map(i => ({ id: i.productId, nome: i.nameSnapshot, foto: i.imageUrl?.startsWith('/api/media/') ? apiBase + i.imageUrl.slice(4) : i.imageUrl || produtoPorId(i.productId)?.foto, preco: i.unitPriceCents / 100, qtd: i.quantity, subtotal: i.totalCents / 100 })),
      subtotal: remoto.subtotalCents / 100, frete: remoto.shippingCents / 100,
      desconto: remoto.discountCents / 100, total: remoto.totalCents / 100,
      pagamento: `${({ ON_PICKUP:remoto.fulfillmentType==='DELIVERY'?'Na entrega':'Na retirada, diretamente na loja', CASH: 'Dinheiro no balcão', PIX: 'Pix presencial', CARD: 'Cartão na maquininha' })[remoto.paymentMethod] || remoto.paymentMethod} — ${({PAID:'confirmado', PENDING:'pendente', FAILED:'falhou', REFUNDED:'estornado'})[remoto.paymentStatus] || remoto.paymentStatus}`,
      entrega: { transportadora: 'Entrega local', servico: '', prazo: 'A confirmar', endereco: { rua: endereco.address||endereco.street||'', numero: endereco.number, complemento: endereco.complement, bairro: endereco.neighborhood, cidade: endereco.city, estado: endereco.state, cep: endereco.zip||endereco.zipCode } },
    };
  } catch (error) {
    if (error.status === 401) { window.location.href = 'conta.html?next=' + encodeURIComponent('pedido.html?id=' + (id || '')); return; }
    alvo.innerHTML = `<div class="mensagem mensagem--erro" role="alert">${esc(error.message)}</div><a class="btn" href="conta.html">Ir para Minha Conta</a>`;
    return;
  }

  document.title = `Pedido ${pedido.id} — ${LOJA.nome}`;

  const retirada = pedido.tipo === 'retirada';

  alvo.innerHTML = `
  <div class="confirmacao">

    <div class="confirmacao__topo">
      <div class="confirmacao__icone${retirada ? '' : ' confirmacao__icone--entrega'}">
        ${icone(retirada ? 'checkCirculo' : 'caminhao', 48)}
      </div>
      <h1 class="mt-2">${pedido.status === 'cancelado' ? 'Pedido cancelado' : pedido.retiradoEm ? 'Pedido retirado!' : 'Pedido registrado!'}</h1>
      <p class="forte pedido-numero">Pedido ${esc(pedido.id)}</p>
    </div>

    ${
      retirada && pedido.codigoRetirada
        ? `
    <div class="codigo-retirada">
      <div class="codigo-retirada__formas" aria-hidden="true"><span></span><span></span></div>
      <p class="codigo-retirada__rotulo">Código de retirada</p>
      <p class="codigo-retirada__valor" id="codigo-valor" data-codigo="${esc(pedido.codigoRetirada)}">${esc(pedido.codigoRetirada)}</p>
      <p class="codigo-retirada__nota">
        Guarde este código. Ele será pedido no balcão da loja para liberar o seu pedido.
      </p>
      <div class="codigo-retirada__acoes">
        <button class="btn" type="button" id="btn-copiar-codigo">${icone('copiar', 18)} Copiar código</button>
        <button class="btn btn--claro" type="button" id="btn-imprimir">${icone('lista', 18)} Imprimir</button>
      </div>
    </div>` : ''}
    <dl class="pedido-resumo painel-dados">
      <div><dt>Status</dt><dd><span class="selo ${corStatus(pedido.status)}">${esc(nomeStatus(pedido.status))}</span></dd></div>
      <div><dt>Total</dt><dd><strong>${moeda(pedido.total)}</strong></dd></div>
      <div><dt>Pagamento</dt><dd>${esc(pedido.pagamento)}</dd></div>
    </dl>

    ${retirada ? `
      <p class="pedido-orientacao">${
        pedido.status === 'cancelado' ? 'Este pedido foi cancelado e não está disponível para retirada.' :
        pedido.retiradoEm ? 'Retirada registrada em ' + esc(dataHora(pedido.retiradoEm)) + '. Este código foi encerrado.' :
        pedido.codigoRetirada ? 'Apresente o código no balcão. A entrega dos produtos exige pagamento confirmado pela loja.' :
        pedido.recuperacaoRetirada ? 'A retirada está temporariamente bloqueada. Apresente sua identificação e o comprovante da compra no balcão para recuperar o código.' :
        'Código indisponível para este pedido.'
      }</p>` : `
    <div class="painel-dados mb-3">
      <h3>${icone('caminhao', 20)} Entrega</h3>
      <div class="painel-dados__linha"><span class="rot">Endereço</span><span class="val">${esc([pedido.entrega.endereco.rua,pedido.entrega.endereco.numero,pedido.entrega.endereco.complemento,pedido.entrega.endereco.bairro,pedido.entrega.endereco.cidade,pedido.entrega.endereco.estado].filter(Boolean).join(', '))}</span></div>
      <div class="painel-dados__linha"><span class="rot">CEP</span><span class="val">${esc(pedido.entrega.endereco.cep)}</span></div>
    </div>

    <div class="aviso-demostrativo mb-3">
      ${icone('info', 16)}
      <span>Consulte a loja para confirmar a entrega. Nenhum pagamento online é processado.</span>
    </div>`
    }

    ${retirada && pedido.status !== 'cancelado' ? localRetirada() : ''}

    <div class="detalhe-pedido">
      ${cartaoPedido('Itens do pedido', 'caixa',
        `${new Set(pedido.itens.map(i => i.id)).size} produtos diferentes · ${pedido.itens.reduce((total, i) => total + i.qtd, 0)} unidades`,
        'Ver pedido', 'Recolher pedido', `
        ${pedido.itens.map((i) => linhaProduto(i)).join('')}
        <div class="painel-dados__linha mt-2"><span class="rot">Subtotal</span><span class="val">${moeda(pedido.subtotal)}</span></div>
        ${pedido.desconto > 0 ? `<div class="painel-dados__linha"><span class="rot">Desconto</span><span class="val">− ${moeda(pedido.desconto)}</span></div>` : ''}
        ${
          !retirada
            ? `<div class="painel-dados__linha"><span class="rot">Frete</span><span class="val">${pedido.frete === 0 ? 'Grátis' : moeda(pedido.frete)}</span></div>`
            : ''
        }
        <div class="painel-dados__linha" style="font-size:1.1rem">
          <span class="rot forte">Total</span><span class="val forte">${moeda(pedido.total)}</span>
        </div>
      `)}
      ${cartaoPedido('Dados do pedido', 'lista', 'Identificação e informações da compra.',
        'Ver detalhes', 'Recolher detalhes', `
        <div class="painel-dados__linha"><span class="rot">Número do pedido</span><span class="val forte">${esc(pedido.id)}</span></div>
        <div class="painel-dados__linha"><span class="rot">Cliente</span><span class="val">${esc(pedido.cliente.nome)}</span></div>
        ${pedido.cliente.telefone ? `<div class="painel-dados__linha"><span class="rot">Telefone</span><span class="val">${esc(pedido.cliente.telefone)}</span></div>` : ''}
        ${pedido.cliente.email ? `<div class="painel-dados__linha"><span class="rot">E-mail</span><span class="val">${esc(pedido.cliente.email)}</span></div>` : ''}
        <div class="painel-dados__linha"><span class="rot">Data</span><span class="val">${dataHora(pedido.criadoEm)}</span></div>
        <div class="painel-dados__linha"><span class="rot">Forma</span><span class="val">${retirada ? 'Retirada na loja' : 'Entrega em casa'}</span></div>
        <div class="painel-dados__linha"><span class="rot">Pagamento</span><span class="val">${esc(pedido.pagamento)}</span></div>
        <div class="painel-dados__linha"><span class="rot">Status</span><span class="val"><span class="selo ${corStatus(pedido.status)}">${esc(nomeStatus(pedido.status))}</span></span></div>
      `)}
    </div>

    <div class="hero__ctas mt-4" style="justify-content:center">
      <a class="btn btn--grande" href="${pedido.guest?'checkout.html':'conta.html?secao=pedidos'}">${icone('lista', 20)} Ver meus pedidos</a>
      <a class="btn btn--grande btn--contorno" href="catalogo.html">Continuar comprando</a>
      ${LOJA.whatsapp?`<a class="btn btn--grande btn--contorno" target="_blank" rel="noopener" href="https://wa.me/${LOJA.whatsapp}?text=${encodeURIComponent(`Olá! Fiz o pedido ${pedido.id}${retirada ? ' (retirada na loja)' : ''} e queria confirmar.`)}">${icone('telefone',20)} Falar com a loja</a>`:''}
    </div>

  </div>`;

  /* ---------------------------------------------------------- copiar ----- */
  const btnCopiar = document.getElementById('btn-copiar-codigo');
  if (btnCopiar) {
    btnCopiar.addEventListener('click', () => {
      const codigo = pedido.codigoRetirada;
      copiar(codigo)
        .then(() => {
          btnCopiar.innerHTML = `${icone('check', 18)} Código copiado!`;
          avisar('Código copiado. É este que você apresenta no balcão.');
          setTimeout(() => {
            btnCopiar.innerHTML = `${icone('copiar', 18)} Copiar código`;
          }, 2600);
        })
        .catch(() => {
          // navegador antigo sem área de transferência moderna
          const campo = document.getElementById('codigo-valor');
          if (campo) {
            const faixa = document.createRange();
            faixa.selectNodeContents(campo);
            const sel = window.getSelection();
            sel.removeAllRanges();
            sel.addRange(faixa);
          }
          avisar('Selecione o código e copie manualmente.', 'alerta');
        });
    });
  }

  // O comprovante impresso inclui também os detalhes recolhidos na tela.
  let recolhidos = [];
  window.addEventListener('beforeprint', () => {
    recolhidos = [...alvo.querySelectorAll('.pedido-cartao:not([open])')];
    recolhidos.forEach(cartao => { cartao.open = true; });
  });
  window.addEventListener('afterprint', () => {
    recolhidos.forEach(cartao => { cartao.open = false; });
    recolhidos = [];
  });

  const btnImprimir = document.getElementById('btn-imprimir');
  if (btnImprimir) btnImprimir.addEventListener('click', () => window.print());

  alvo.querySelectorAll('.pedido-cartao').forEach(ligarCartao);
  prepararRevelar();
}

function cartaoPedido(titulo, simbolo, descricao, abrir, fechar, conteudo) {
  return `<details class="pedido-cartao painel-dados">
    <summary>
      <span class="pedido-cartao__icone">${icone(simbolo, 22)}</span>
      <span class="pedido-cartao__cabecalho"><strong>${titulo}</strong><small>${descricao}</small></span>
      <span class="pedido-cartao__acao"><span class="pedido-cartao__abrir">${abrir}</span><span class="pedido-cartao__fechar">${fechar}</span>${icone('setaBaixo', 15)}</span>
    </summary>
    <div class="pedido-cartao__conteudo">${conteudo}</div>
  </details>`;
}

function ligarCartao(cartao) {
  const resumo = cartao.querySelector('summary');
  const conteudo = cartao.querySelector('.pedido-cartao__conteudo');
  let animacao;
  resumo.addEventListener('click', (event) => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !conteudo.animate) return;
    event.preventDefault();
    const abrir = animacao ? !animacao.abrindo : !cartao.open;
    const alturaAtual = cartao.open ? conteudo.getBoundingClientRect().height : 0;
    animacao?.cancel();
    cartao.open = true;
    const alturaFinal = abrir ? conteudo.scrollHeight : 0;
    animacao = conteudo.animate([{ height: alturaAtual + 'px' }, { height: alturaFinal + 'px' }],
      { duration: 210, easing: 'ease-in-out' });
    animacao.abrindo = abrir;
    animacao.onfinish = () => {
      cartao.open = abrir;
      animacao = undefined;
    };
  });
}

/* Copia texto usando a API moderna, com alternativa antiga. */
function copiar(texto) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(String(texto));
  }
  return new Promise((resolve, reject) => {
    try {
      const area = document.createElement('textarea');
      area.value = String(texto);
      area.setAttribute('readonly', '');
      area.style.cssText = 'position:fixed;top:-1000px;opacity:0';
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand('copy');
      area.remove();
      ok ? resolve() : reject(new Error('copia indisponivel'));
    } catch (e) {
      reject(e);
    }
  });
}
