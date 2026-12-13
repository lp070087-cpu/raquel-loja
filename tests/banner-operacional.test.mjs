import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PRODUTOS } from '../assets/js/dados.js';
import { htmlHero } from '../assets/js/hero.js';

test('o palco aparece quando o catálogo da API chega depois do carregamento do módulo',()=>{
  const backup=PRODUTOS.slice();
  try{
    PRODUTOS.splice(0);
    assert.match(htmlHero({loading:true}),/rm-hero-placeholder/);
    PRODUTOS.push(
      {id:'oleo-motul-7100-10w40',nome:'Óleo aprovado',marca:'Motul',foto:'public/banner/banner-01.jpg',preco:55,estoque:3},
      {id:'capacete-ls2-fechado',nome:'Sem estoque',marca:'LS2',foto:'public/banner/banner-02.jpg',preco:99,estoque:0},
      {id:'produto-fora-da-curadoria',nome:'Fora da seleção',marca:'Teste',foto:'public/banner/banner-03.jpg',preco:10,estoque:9},
    );
    const html=htmlHero();
    assert.match(html,/id="palco-hero"/);
    assert.match(html,/public\/banner\/banner-01.jpg/);
    assert.match(html,/produto.html\?id=oleo-motul-7100-10w40/);
    assert.doesNotMatch(html,/banner-02|banner-03/);
  }finally{
    PRODUTOS.splice(0,PRODUTOS.length,...backup);
  }
});
