const inteiro = new Intl.NumberFormat('pt-BR');
export const moedaCampo = centavos => {
  const n = BigInt(centavos || 0);
  return `R$ ${inteiro.format(n / 100n)},${String(n % 100n).padStart(2,'0')}`;
};
export const centavosCampo = valor => {
  const digits = String(valor ?? '').replace(/\D/g,'').slice(0,13);
  return digits ? Number(BigInt(digits)) : 0;
};
export function ligarDinheiro(campo) {
  const render = (centavos) => { campo.value = moedaCampo(centavos); };
  campo.addEventListener('beforeinput',event=>{
    if(event.inputType==='insertText'&&centavosCampo(campo.value)===0)campo.select();
  });
  campo.addEventListener('input', () => {
    const right = campo.value.slice(campo.selectionEnd).replace(/\D/g,'').length;
    render(centavosCampo(campo.value));
    let pos = campo.value.length;
    for(let n=right;pos>3 && n>0;){ if(/\d/.test(campo.value[--pos])) n--; }
    campo.setSelectionRange(pos,pos);
  });
  campo.addEventListener('paste', event => {
    const value=event.clipboardData.getData('text').trim().replace(/^R\$\s*/,'');
    const match=/^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(value) || /^(\d+)\.(\d{1,2})$/.exec(value);
    event.preventDefault();
    if(!match||match[1].replace(/\./g,'').length>11)return;
    render(BigInt(match[1].replace(/\./g,''))*100n+BigInt((match[2]||'').padEnd(2,'0')));
    campo.dispatchEvent(new Event('change',{bubbles:true}));
  });
}
