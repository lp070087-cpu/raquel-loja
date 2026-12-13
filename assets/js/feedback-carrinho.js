import { icone } from './utils.js';

let timer;
const buttons = new WeakMap();

export function feedbackCarrinho(texto, tipo = 'ok') {
  let status = document.getElementById('status-carrinho');
  if (!status) {
    status = document.createElement('div');
    status.id = 'status-carrinho';
    status.className = 'aviso-carrinho';
    status.setAttribute('aria-atomic', 'true');
    document.body.append(status);
  }
  clearTimeout(timer);
  status.dataset.tipo = tipo;
  status.setAttribute('role', tipo === 'ok' ? 'status' : 'alert');
  status.innerHTML = `${icone(tipo === 'ok' ? 'checkCirculo' : 'info', 17)}<span></span>`;
  status.classList.add('visivel');
  status.lastElementChild.textContent = texto;
  timer = setTimeout(() => {
    status.classList.remove('visivel');
    status.lastElementChild.textContent = '';
  }, 2000);
}

export function feedbackAdicao(resultado, botao) {
  if (!resultado.adicionadas) return;
  const { adicionadas } = resultado;
  if (resultado.aviso) feedbackCarrinho(resultado.aviso, 'alerta');
  else feedbackCarrinho(adicionadas > 1 ? `${adicionadas} itens adicionados ao carrinho` :
    resultado.existente ? 'Quantidade atualizada' : 'Produto adicionado');
  if (!botao?.isConnected) return;

  let estado = buttons.get(botao);
  if (!estado) {
    const original = document.createElement('span');
    original.className = 'adicao-original';
    original.append(...botao.childNodes);
    const confirmado = document.createElement('span');
    confirmado.className = 'adicao-confirmada';
    confirmado.innerHTML = `${icone('checkCirculo', 17)} Adicionado`;
    confirmado.setAttribute('aria-hidden', 'true');
    botao.append(original, confirmado);
    estado = { original, confirmado, timer: null };
    buttons.set(botao, estado);
  }
  clearTimeout(estado.timer);
  botao.classList.add('adicao-ativa');
  estado.timer = setTimeout(() => {
    botao.classList.remove('adicao-ativa');
    botao.replaceChildren(...estado.original.childNodes);
    buttons.delete(botao);
  }, 950);
}
