import assert from 'node:assert/strict';
import test from 'node:test';
import {centavosCampo,ligarDinheiro,moedaCampo} from '../assets/js/dinheiro.js';

test('formata e lê centavos no padrão brasileiro sem arredondamento',()=>{
  for(const [n,value] of [[1,'R$ 0,01'],[10,'R$ 0,10'],[100,'R$ 1,00'],[1000,'R$ 10,00'],[10000,'R$ 100,00'],[100000,'R$ 1.000,00']]){
    assert.equal(moedaCampo(n),value);
    assert.equal(centavosCampo(value),n);
  }
});
test('máscara mantém centavos após exclusão e aceita colagem brasileira ou decimal simples',()=>{
  const handlers={};
  const field={value:'R$ 10,0',selectionEnd:7,addEventListener:(k,fn)=>{handlers[k]=fn;},setSelectionRange(){},dispatchEvent(){}};
  ligarDinheiro(field);
  handlers.input();
  assert.equal(field.value,'R$ 1,00');
  handlers.paste({clipboardData:{getData:()=> 'R$ 1.234,56'},preventDefault(){}});
  assert.equal(field.value,'R$ 1.234,56');
  handlers.paste({clipboardData:{getData:()=> '25.5'},preventDefault(){}});
  assert.equal(field.value,'R$ 25,50');
});
