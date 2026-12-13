import { PRODUTOS, CATEGORIAS } from './dados.js';
import { api } from './api.js';

let carregamento;
const categoriasOriginais=CATEGORIAS.map(c=>({...c}));
/** Mantém a estrutura visual existente; preços e estoque vêm do servidor. */
export function carregarCatalogo() {
  if (carregamento) return carregamento;
  carregamento = (async () => {
    document.documentElement.dataset.catalogo = 'carregando';
    const progresso = document.createElement('div');
    progresso.className = 'container mensagem';
    progresso.setAttribute('role', 'status');
    progresso.setAttribute('aria-live', 'polite');
    progresso.textContent = 'Carregando produtos e disponibilidade…';
    document.querySelector('main')?.prepend(progresso);
    try {
      const [resposta,categoryData]=await Promise.all([api('/products'),api('/categories').catch(()=>null)]);
      const originals=new Map(PRODUTOS.map(p=>[p.id,p]));
      if (!Array.isArray(resposta.products)) throw new Error('Catálogo indisponível.');
      const produtos = resposta.products.filter((p) => p.active !== false && Number(p.stock) > 0).map((p) => {
        const original = originals.get(p.id) || {};
        return { ...original, ...p, nome: p.nome || p.name,
          preco: p.priceCents / 100, estoque: p.stock,
          descricao: p.descricao || p.description,
        };
      });
      PRODUTOS.splice(0, PRODUTOS.length, ...produtos);
      try {
        const {categories}=categoryData;
        if(Array.isArray(categories))CATEGORIAS.splice(0,CATEGORIAS.length,...categories.filter(c=>c.active!==false).map(c=>{
          const original=categoriasOriginais.find(item=>item.slug===c.slug);
          const produto=produtos.find(p=>p.categoryId===c.id||p.categoria===c.slug);
          return {...original,id:c.id,slug:c.slug,nome:c.name,chamada:original?.chamada||c.name,grupo:original?.grupo||'outros',foto:c.imageUrl||original?.foto||produto?.foto||null};
        }));
      } catch { /* Keep the existing visual catalog if category metadata is temporarily unavailable. */ }
      document.documentElement.dataset.catalogo = 'servidor';
      return true;
    } catch {
      PRODUTOS.splice(0, PRODUTOS.length);
      document.documentElement.dataset.catalogo = 'indisponivel';
      const aviso = document.createElement('div');
      aviso.className = 'container mensagem mensagem--alerta';
      aviso.setAttribute('role', 'status');
      aviso.textContent = 'Não foi possível confirmar a disponibilidade. Atualize a página para consultar o estoque.';
      document.querySelector('main')?.prepend(aviso);
      return false;
    } finally {
      progresso.remove();
    }
  })();
  return carregamento;
}
