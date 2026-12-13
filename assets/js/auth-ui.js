import { icone } from './utils.js';

export function authBrand() {
  return '<a class="marca" href="/index.html" aria-label="RM Motos, início"><span class="marca__simbolo"><span class="marca__mono" data-letras="2" aria-hidden="true">RM</span></span><span class="marca__texto"><span class="marca__nome"><span class="marca__forte">RM</span><span class="marca__resto">Motos</span></span></span></a>';
}

export function authVisual(team = false) {
  return `<aside class="rm-auth__visual" aria-label="RM Motos">
    ${authBrand()}
    <div class="rm-auth__visual-copy">
      <div class="rm-auth__kicker">${icone(team ? 'painel' : 'moto', 19)} ${team ? 'Área da equipe' : 'Peças e acessórios'}</div>
      <p class="rm-auth__headline">${team ? 'Sua loja.<br>Seu controle.' : 'Sua próxima aventura começa aqui.'}</p>
      <p>${team ? 'Gerencie seus pedidos, produtos, estoque e atendimento em um só lugar.' : 'Acompanhe seus pedidos, encontre as peças certas para sua moto e aproveite os benefícios da RM Motos.'}</p>
    </div>
  </aside>`;
}

export function authField({ id, name = id, label, type = 'text', icon, attrs = '', hint = '' }) {
  return `<div class="rm-auth__field">
    <label for="${id}">${label}</label>
    <div class="rm-auth__control">${icone(icon, 19)}
      <input class="entrada" id="${id}" name="${name}" type="${type}" aria-describedby="${id}-hint ${id}-error" required ${attrs}>
      ${type === 'password' ? `<button class="rm-auth__show" type="button" data-auth-reveal aria-label="Mostrar ${name === 'pin' ? 'PIN' : 'senha'}" aria-pressed="false">${icone('olho', 19)}</button>` : ''}
    </div>
    <small id="${id}-hint" class="rm-auth__hint"${hint ? '' : ' hidden'}>${hint}</small>
    <small id="${id}-error" class="rm-auth__error" data-auth-error></small>
  </div>`;
}

export function authSubmit(label) {
  return `<button class="btn rm-auth__submit" type="submit"><span>${label}</span><span class="rm-auth__submit-icon" aria-hidden="true">${icone('seta', 19)}</span></button>`;
}

export function authBusy(button, state) {
  button.disabled = state === 'busy' || state === 'success';
  button.dataset.state = state;
  button.setAttribute('aria-busy', String(state === 'busy'));
  if (state === 'success') button.querySelector('.rm-auth__submit-icon').innerHTML = icone('check', 19);
}

export function authError(input, text = '') {
  const output = input.closest('.rm-auth__field')?.querySelector('[data-auth-error]');
  if (!output) return;
  output.textContent = text;
  if (text) input.setAttribute('aria-invalid', 'true');
  else input.removeAttribute('aria-invalid');
}

export function listenAuthFields(root) {
  root.addEventListener('click', event => {
    const button = event.target.closest('[data-auth-reveal]');
    if (!button) return;
    const input = button.previousElementSibling;
    const visible = input.type === 'password';
    input.type = visible ? 'text' : 'password';
    button.setAttribute('aria-pressed', String(visible));
    button.setAttribute('aria-label', `${visible ? 'Ocultar' : 'Mostrar'} ${input.name === 'pin' ? 'PIN' : 'senha'}`);
  });
  root.addEventListener('invalid', event => {
    const input = event.target;
    if (!input.closest('.rm-auth__field')) return;
    event.preventDefault();
    authError(input, input.validationMessage);
    if (input.form?.querySelector(':invalid') === input) input.focus();
  }, true);
  root.addEventListener('input', event => {
    if (event.target.closest('.rm-auth__field')) authError(event.target);
  });
}
