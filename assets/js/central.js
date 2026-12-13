import { api } from './api.js';
import { esc, moeda } from './utils.js';
export function central(root, user) {
  const bell = document.createElement('details'),
    list = document.createElement('section');
  bell.className = 'rm-bell';
  bell.innerHTML =
    '<summary>🔔 Notificações <b>0</b></summary><div></div><button class="btn btn--contorno">Marcar todas como lidas</button>';
  list.innerHTML = '<h2>Fila de hoje</h2><p role="status">Buscando pedidos…</p><div class="rm-queue"></div>';
  root.prepend(bell);
  root.append(list);
  const grid = list.lastElementChild,
    status = list.querySelector('p'),
    key = 'rm_read_' + user.id;
  let stored = [];
  try {
    stored = JSON.parse(localStorage.getItem(key) || '[]');
  } catch {}
  const read = new Set(Array.isArray(stored) ? stored : []),
    seen = new Set();
  let running = false,
    timer,
    first = true,
    recent = [],
    selected;
  const time = (o) => new Date(o.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  function open(id) {
    selected = id;
    for (const node of grid.children) {
      node.classList.toggle('rm-selected', node.dataset.id === id);
      if (node.dataset.id === id) node.open = true;
    }
  }
  function mark(ids) {
    ids.forEach((id) => read.add(id));
    try {
      localStorage.setItem(key, JSON.stringify([...read].slice(-200)));
    } catch {}
    notifications();
  }
  function notifications() {
    const unread = recent.filter((o) => !read.has(o.id));
    bell.querySelector('b').textContent = unread.length;
    bell.querySelector('div').innerHTML =
      unread
        .map(
          (o) =>
            `<button type="button" class="btn btn--contorno" data-notice="${esc(o.id)}">${time(o)} · ${esc(o.orderNumber)} · Ver e marcar lida</button>`,
        )
        .join('') || 'Tudo lido';
  }
  bell.lastElementChild.onclick = () => mark(recent.map((o) => o.id));
  bell.querySelector('div').onclick = (e) => {
    const id = e.target.dataset.notice;
    if (!id) return;
    mark([id]);
    open(id);
    bell.open = false;
    let el = [...grid.children].find((x) => x.dataset.id === id);
    if (!el) {
      el = card(recent.find((o) => o.id === id));
      grid.append(el);
      open(id);
    }
    el.scrollIntoView({ block: 'center' });
  };
  function card(o) {
    const el = document.createElement('details');
    el.dataset.id = o.id;
    el.dataset.version = o.updatedAt;
    el.innerHTML = `<summary><b>${esc(o.orderNumber)} · ${esc(o.user?.name || o.guestName)}</b><span>${time(o)} · <time></time> · ${o.items.reduce((a, x) => a + x.quantity, 0)} un.</span><strong>${moeda(o.totalCents / 100)}</strong> ${{ PENDING: 'Aguardando', READY: 'Pronto', CONFIRMED: 'Confirmado' }[o.status]} · ${o.paymentStatus === 'PAID' ? 'Pago' : 'Pagamento pendente'}</summary>${o.items.map((i) => `<p>${i.quantity} × ${esc(i.nameSnapshot)}</p>`).join('')}`;
    el.ontoggle = () => {
      if (el.open && !read.has(o.id)) mark([o.id]);
    };
    return el;
  }
  async function poll() {
    if (!root.isConnected) {
      document.removeEventListener('visibilitychange', poll);
      window.removeEventListener('online', poll);
      return;
    }
    if (running) return;
    clearTimeout(timer);
    if (document.hidden) {
      timer = setTimeout(poll, 30000);
      return;
    }
    running = true;
    try {
      const data = await api('/staff/queue');
      recent = data.recent;
      const incoming = recent.filter((o) => !seen.has(o.id) && !read.has(o.id));
      if (!first && incoming.length && localStorage.getItem('rm_sound_' + user.id) === '1') {
        try {
          const a = new AudioContext(),
            osc = a.createOscillator(),
            gain = a.createGain();
          gain.gain.value = 0.05;
          osc.connect(gain).connect(a.destination);
          osc.start();
          osc.stop(a.currentTime + 0.12);
          osc.onended = () => a.close();
        } catch {}
      }
      first = false;
      recent.forEach((o) => seen.add(o.id));
      notifications();
      for (const el of [...grid.children])
        if (
          !data.orders.some((o) => o.id === el.dataset.id) &&
          !recent.some((o) => o.id === el.dataset.id && el.open)
        )
          el.remove();
      data.orders.forEach((o, i) => {
        let el = [...grid.children].find((x) => x.dataset.id === o.id);
        if (el?.dataset.version !== o.updatedAt) {
          const next = card(o);
          next.open = !!el?.open || selected === o.id;
          el?.remove();
          el = next;
          if (!read.has(o.id)) el.classList.add('rm-new');
        }
        if (el !== grid.children[i]) grid.insertBefore(el, grid.children[i] || null);
        el.querySelector('time').textContent =
          Math.max(0, Math.floor((Date.now() - Date.parse(o.createdAt)) / 60000)) + ' min';
      });
      status.textContent = data.orders.length
        ? 'Por ordem de chegada · até 10 retiradas'
        : 'Sem retiradas aguardando hoje.';
    } catch {
      status.textContent = 'Conexão interrompida. Tentando novamente…';
    } finally {
      running = false;
      timer = setTimeout(poll, 10000);
    }
  }
  document.addEventListener('visibilitychange', poll);
  window.addEventListener('online', poll);
  poll();
  return { open, poll };
}
