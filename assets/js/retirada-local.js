import { enderecoPublicado } from './loja-api.js';
import { esc, icone } from './utils.js';

export function localRetirada() {
  const data = enderecoPublicado;
  if (!data?.confirmed || !data.address || !data.city || !data.state) {
    return '<section class="retirada-local painel-dados mb-3"><h3>Onde retirar</h3><p>A loja ainda precisa confirmar o endereço de retirada. Confirme com a equipe antes de sair.</p></section>';
  }
  const address = [[data.address,data.number].filter(Boolean).join(', '),data.complement,data.neighborhood,data.city,data.state,data.zipCode,'Brasil'].filter(Boolean).join(', ');
  const route = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(data.latitude&&data.longitude ? data.latitude+','+data.longitude : address);
  return `<section class="retirada-local painel-dados mb-3">
    <h3>Onde retirar</h3><p>${esc(address)}</p>
    ${data.hours ? `<p>${esc(data.hours)}</p>` : ''}
    <a class="btn btn--pequeno btn--contorno" href="${esc(route)}" target="_blank" rel="noopener noreferrer">${icone('local',18)} Como chegar</a>
  </section>`;
}
