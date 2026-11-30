import { icone } from './utils.js';

export function montarMenuLateral(lateral, painel, { rotulo, largura, secao }) {
  const mobile = matchMedia(`(max-width: ${largura}px)`);
  const abrir = document.createElement('button');
  abrir.type = 'button';
  abrir.className = 'btn btn--contorno menu-lateral__abrir';
  abrir.innerHTML = `${icone('menu', 18)}<span>${rotulo}</span>`;
  abrir.setAttribute('aria-expanded', 'false');
  abrir.setAttribute('aria-haspopup', 'dialog');

  const dialogo = document.createElement('dialog');
  dialogo.id = `${lateral.id}-dialogo`;
  dialogo.className = 'menu-lateral__dialogo';
  dialogo.setAttribute('aria-label', rotulo);
  abrir.setAttribute('aria-controls', dialogo.id);

  const fechar = document.createElement('button');
  fechar.type = 'button';
  fechar.className = 'btn btn--contorno menu-lateral__fechar';
  fechar.innerHTML = `${icone('fechar', 18)}<span>Fechar menu</span>`;
  fechar.autofocus = true;

  painel.prepend(abrir);
  lateral.after(dialogo);
  const fecharNoDesktop = event => { if (!event.matches) dialogo.close(); };
  abrir.addEventListener('click', () => {
    dialogo.append(fechar, lateral);
    dialogo.showModal();
    abrir.setAttribute('aria-expanded', 'true');
    mobile.addEventListener('change', fecharNoDesktop);
  });
  fechar.addEventListener('click', () => dialogo.close());
  dialogo.addEventListener('click', event => {
    if (event.target === dialogo || event.target.closest(secao)) dialogo.close();
  });
  dialogo.addEventListener('close', () => {
    mobile.removeEventListener('change', fecharNoDesktop);
    dialogo.before(lateral);
    abrir.setAttribute('aria-expanded', 'false');
  });
}
