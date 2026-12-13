import {installCard} from './pwa.js';
import { centavosCampo, ligarDinheiro, moedaCampo } from './dinheiro.js';
import {modal,saved,options,inventory,preferences} from './operacoes.js'
import {reciboAcoes,bindRecibos,abrirRecibo,saldoPendente} from './recibo.js';
import {cardsPagamentos,resumoRelatorios,organizarConfiguracoes,montarMapaConfiguracoes} from './admin-resumos.js';
import {montarAcessosBalcao} from './admin-balcao.js';
import { api } from './api.js';
import { esc, moeda, avisar, icone } from './utils.js';
import { montarAtendimento } from './admin-atendimento.js';
import { tabelaEquipe, tabelaPedidos, dataEquipe, statusPedido, caminhoLista, controlesLista, estadoLista } from './admin-funcionario.js';
import {camposFotos,enviarFotos} from './admin-fotos.js';
import {carregamentoPainel} from './admin-carregamento.js';

const money = value => moeda(Number(value || 0)/100);
const button = (name,id,title) => `<button class="btn btn--pequeno btn--contorno" type="button" data-${name}="${esc(id)}">${title}</button>`;
const input = (name,title,value='',attrs='required') => `<label>${title}<input class="entrada" name="${name}" value="${esc(value ?? '')}" ${attrs}></label>`;
const check = (name,title,value) => `<label class="admin-check"><input type="checkbox" name="${name}" ${value?'checked':''}> ${title}</label>`;
const select = (name,title,options,value) => `<label>${title}<select class="entrada" name="${name}" aria-label="${title}">${options.map(([id,text])=>`<option value="${esc(id)}" ${String(value)===String(id)?'selected':''}>${esc(text)}</option>`).join('')}</select></label>`;
const password = () => input('currentPassword','Sua senha atual','','type="password" autocomplete="current-password" required maxlength="128"');
const numeric = value => Number.isFinite(Number(value)) ? Number(value) : 0;
const moneyField=(name,label,n)=>input(name,label,moedaCampo(n),'type="text" inputmode="numeric" maxlength="20" data-money required');
const personCell = name => `<span class="admin-person"><span aria-hidden="true">${esc(String(name||'').trim().split(/\s+/).slice(0,2).map(part=>part.charAt(0).toUpperCase()).join(''))}</span><strong>${esc(name)}</strong></span>`;

const categoryIcons = new Map([
  ['oleos', 'gota'], ['filtros', 'filtro'], ['freios', 'disco'],
  ['transmissao', 'corrente'], ['pneus', 'pneu'], ['capacetes', 'capacete'],
  ['capas', 'capa'], ['capas-de-chuva', 'capa'], ['acessorios', 'ferramenta'],
]);

function stockIcon(product) {
  return `<span class="admin-category-icon">${icone(categoryIcons.get(product.category?.slug) || 'caixa', 18)}</span>`;
}

function stockProduct(product) {
  const photo = product.images?.[0]?.imageUrl;
  const image = photo ? `<img class="admin-stock-photo" src="${esc(photo.startsWith('public/') ? '../'+photo : photo)}" alt="" loading="lazy" decoding="async">` : '';
  const category = product.category?.name ? `<small>${esc(product.category.name)}</small>` : '';
  return `<div class="admin-stock-product">${image}${stockIcon(product)}<div><strong>${esc(product.name)}</strong>${category}</div></div>`;
}

const quickValue = (kind, product, value) => `<button type="button" class="admin-quick-value" data-quick-${kind}="${esc(product.id)}" aria-label="${kind==='price'?'Editar preço':'Editar estoque'} de ${esc(product.name)}">${value}${icone('lapis',14)}</button>`;
function bindQuickValues(root, products) {
  root.addEventListener('click', event => {
    const target = event.target.closest('[data-quick-price],[data-quick-stock]');
    if (!target) return;
    const isPrice = target.hasAttribute('data-quick-price');
    const product = products.find(item => item.id === (target.dataset.quickPrice ?? target.dataset.quickStock));
    if (!product) return;
    const form = document.createElement('form');
    form.className = 'rm-inline';
    form.innerHTML = (isPrice ? moneyField('value','Preço (R$)',product.priceCents) :
      input('value','Quantidade',product.stock,'type="number" min="0" max="1000000" step="1" required')+
      '<button type="button" data-step="-1" aria-label="Diminuir">−</button><button type="button" data-step="1" aria-label="Aumentar">+</button>')+
      '<button type="submit" aria-label="Salvar">✓</button><button type="button" data-cancel aria-label="Cancelar">×</button><small role="alert"></small>';
    target.replaceWith(form);
    const field = form.elements.value;
    if (isPrice) ligarDinheiro(field);
    const restore = () => { form.replaceWith(target); target.focus({preventScroll:true}); };
    form.querySelector('[data-cancel]').onclick=restore;
    form.onkeydown=e=>{if(e.key==='Escape'&&!field.disabled){e.preventDefault();restore();}};
    form.querySelectorAll('[data-step]').forEach(btn=>btn.onclick=()=>btn.dataset.step==='1'?field.stepUp():field.stepDown());
    form.onsubmit=async e=>{
      e.preventDefault();
      if(field.disabled||!form.reportValidity())return;
      const value=isPrice?centavosCampo(field.value):Number(field.value);
      const before=isPrice?product.priceCents:product.stock;
      if (value===before){restore();return;}
      const controls=[...form.elements];
      controls.forEach(el=>{el.disabled=true});
      try{
        if(isPrice){
          if(!Number.isSafeInteger(value)||value<1||value>100000000)throw new Error('Informe um preço válido.');
          await api('/admin/products/'+encodeURIComponent(product.id),{method:'PATCH',body:{priceCents:value}});
          product.priceCents=value;
        }else{
          await api('/admin/stock/'+encodeURIComponent(product.id),{method:'POST',body:{delta:value-before,expectedStock:before,reason:'Inventário'}});
          product.stock=value;
          const metrics=root.querySelectorAll('.admin-stock-overview strong');
          if(metrics.length===4)for(const [i,delta] of [[1,value-before],[2,Number(value>0&&value<=5)-Number(before>0&&before<=5)],[3,Number(!value)-Number(!before)]])metrics[i].textContent=Number(metrics[i].textContent)+delta;
        }
        target.innerHTML=(isPrice?money(value):value+' un.')+icone('check',14);
        target.classList.add('rm-ok');restore();
        setTimeout(()=>{target.classList.remove('rm-ok');if(target.isConnected)target.innerHTML=(isPrice?money(product.priceCents):product.stock+' un.')+icone('lapis',14)},700);
      }catch(error){form.querySelector('[role=alert]').textContent=error.message;controls.forEach(el=>{el.disabled=false});field.focus();}
    };
    field.focus({preventScroll:true});
    field.select();
  });
}
function cardsGestao(items,type) {
  if(!items.length)return '<div class="painel"><div class="painel__corpo">Nenhum registro encontrado.</div></div>';
  return `<div class="admin-card-grid" data-card-kind="${type}">${items.map(item=>{
    const product=type==='product';
    const photo=product?item.images?.[0]?.imageUrl:item.imageUrl;
    const image=photo?`<img class="admin-item-card__photo" src="${esc(photo.startsWith('public/')?'../'+photo:photo)}" alt="${esc(item.name)}" loading="lazy" decoding="async">`:'<div class="admin-item-card__photo admin-item-card__photo--empty">Sem foto</div>';
    return `<article class="admin-item-card"><div class="admin-item-card__top"><span class="admin-tag ${item.active?'admin-tag--active':''}">${item.active?'Ativo':'Inativo'}</span><span class="micro texto-2">${product?stockIcon(item):'Categoria'}</span></div>${image}<h2>${esc(item.name)}</h2><p class="micro texto-2">${esc(product?item.sku:item.slug+' · '+(item._count?.products??0)+' produtos')}</p>${product?`<p class="admin-item-card__category">${esc(item.category?.name||'Sem categoria')}</p><dl class="admin-item-card__values"><div><dt>Preço</dt><dd>${quickValue('price',item,money(item.priceCents))}</dd></div><div><dt>Estoque</dt><dd>${quickValue('stock',item,esc(item.stock)+' un.')}</dd></div></dl>`:''}<div class="admin-item-card__actions">${button(`edit-${type}`,item.id,'Editar')}${item.active?button(`disable-${type}`,item.id,'Desativar'):button('activate-'+type,item.id,'Ativar')}</div></article>`;
  }).join('')}</div>`;
}
function mount(root,html,actions='') {
  root.innerHTML=`<div data-feedback role="status" aria-live="polite"></div><div class="admin-actions">${actions}</div><div data-editor></div><div data-list>${html}</div>`;
}
function metrics(items) {
  return `<div class="admin-metrics">${items.map(([title,value,icon='grafico',link,tone='neutral'])=>`
    <article class="cartao-metrica cartao-metrica--${tone}">
      <div class="cartao-metrica__topo"><span class="cartao-metrica__icone">${icone(icon,20)}</span>${link?`<a class="admin-metric-link" href="#${link}" aria-label="Abrir ${esc(title)}">${icone('seta',18)}</a>`:''}</div>
      <span class="cartao-metrica__rotulo">${esc(title)}</span>
      <strong class="cartao-metrica__valor">${esc(value)}</strong>
    </article>`).join('')}</div>`;
}
function feedback(root,message,error=false) {
  const target=root.querySelector('[data-feedback]');
  if(target) { target.className=`mensagem mensagem--${error?'erro':'ok'}`; target.textContent=message; }
}
function editor(root,title,fields,handler,submit='Salvar alterações') {
  const target=root.querySelector('[data-editor]');
  target.innerHTML=`<section class="painel admin-editor"><div class="painel__topo"><h2>${esc(title)}</h2></div><div class="painel__corpo"><form class="admin-editor-form"><div class="admin-field-grid">${fields}</div><p class="micro texto-2">A operação é validada no servidor e vinculada à sua conta.</p><p data-form-error role="alert"></p><div class="admin-actions"><button class="btn" type="submit">${submit}</button><button class="btn btn--contorno" type="button" data-close-editor>Cancelar</button></div></form></div></section>`;
  const dialog=title==='Informações da loja'?null:modal(target)
  const form=target.querySelector('form');
  form.querySelectorAll('[data-money]').forEach(ligarDinheiro);
  form.elements.photoFiles?.addEventListener('change',async event=>{
    const preview=form.querySelector('.admin-photo-preview')
    preview.querySelectorAll('[data-new]').forEach(el=>el.remove())
    for(const file of Array.from(event.target.files).slice(0,10)){
      if(file.type!=='image/jpeg'||file.size>8388608){form.querySelector('[data-form-error]').textContent='Use um JPG de até 8 MB.';continue}
      const image=new Image();image.alt='Prévia da foto';image.dataset.new='true'
      const url=URL.createObjectURL(file);image.onload=image.onerror=()=>URL.revokeObjectURL(url)
      image.src=url;preview.append(image)
    }
  })
  if(form.elements.value?.type==='number'&&form.elements.reason){
  const v=form.elements.value
  v.insertAdjacentHTML('afterend','<div class="admin-actions"><button type="button" class="btn btn--contorno" data-minus>−</button><button type="button" class="btn" data-plus>+</button></div>')
  form.querySelector('[data-minus]').onclick=()=>v.stepDown()
  form.querySelector('[data-plus]').onclick=()=>v.stepUp()
  }
  form.querySelector('[data-close-editor]').addEventListener('click',()=>dialog?dialog.close():target.replaceChildren());
  form.addEventListener('submit',async event=>{
    event.preventDefault(); if(!form.reportValidity())return;
    const controls=[...form.querySelectorAll('button')]; controls.forEach(control=>control.disabled=true);
    form.querySelector('[data-form-error]').textContent='Salvando no servidor…';
    try { await handler(Object.fromEntries(new FormData(form)),form); }
    catch(error) { form.querySelector('[data-form-error]').textContent=error.message; }
    finally { controls.forEach(control=>control.disabled=false); }
  });
  target.querySelector('input,select,textarea')?.focus({preventScroll:true});

  return form;
}
function confirmChange(root,title,handler,extra='') {
  editor(root,title,extra+password(),async data=>{await handler(data);avisar('Operação confirmada pelo servidor.');},'Confirmar operação');
}
function safeUrl(value) {
  const text=value.trim();
  if(!text)return '';
  if(/^\/api\/media\/[0-9a-f]{64}$/.test(text))return text;
  if(text.startsWith('public/')) {
    const decoded=decodeURIComponent(text);
    if(!/^public\/[a-zA-Z0-9_./ -]+$/.test(decoded)||decoded.includes('..'))throw new Error('Use um caminho válido dentro de public/, sem subir pastas.');
    return text;
  }
  const url=new URL(text);
  if(url.protocol!=='https:'||url.username||url.password)throw new Error('Use uma URL HTTPS ou um caminho iniciado por public/.');
  return text;
}
function compatibilityRows(items=[]) {
  const rows=items.length?items:[{}];
  return `<fieldset class="admin-compat"><legend>Compatibilidades confirmadas</legend><p class="micro texto-2">Deixe sem marca e modelo para produto universal. Só cadastre aplicações verificadas.</p><div data-compat-rows>${rows.map(c=>compatibilityRow(c)).join('')}</div><button class="btn btn--pequeno btn--contorno" type="button" data-add-compat>Adicionar aplicação</button></fieldset>`;
}
function compatibilityRow(c={}) {
  return `<div class="admin-compat-row">${input('compatBrand','Marca',c.brand,'maxlength="100"')}${input('compatModel','Modelo',c.model,'maxlength="100"')}${input('compatVersion','Versão (opcional)',c.version,'maxlength="100"')}${input('compatFrom','Ano inicial',c.yearFrom,'type="number" min="1950" max="2100"')}${input('compatTo','Ano final',c.yearTo,'type="number" min="1950" max="2100"')}<button class="link-simples" type="button" data-remove-compat>Remover aplicação</button></div>`;
}
function readCompatibilities(form) {
  const rows=[...form.querySelectorAll('.admin-compat-row')];
  return rows.filter(row=>row.querySelector('[name="compatBrand"]').value.trim()||row.querySelector('[name="compatModel"]').value.trim()).map(row=>{
    const value=name=>row.querySelector(`[name="${name}"]`).value.trim();
    const result={brand:value('compatBrand'),model:value('compatModel'),version:value('compatVersion')||null,yearFrom:Number(value('compatFrom')),yearTo:Number(value('compatTo'))};
    if(!result.brand||!result.model||result.yearFrom<1950||result.yearTo<result.yearFrom)throw new Error('Complete a marca, o modelo e um intervalo válido de anos para cada aplicação.');
    return result;
  });
}

function editProduct(root,p,categories,save){
        const form=editor(root,p.id?'Editar produto':'Novo produto',`${input('name','Nome',p.name,'required maxlength="200"')}${input('slug','Identificador da página',p.slug,'required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxlength="150"')}${input('sku','SKU',p.sku,'required maxlength="100"')}${moneyField('price','Preço (R$)',p.priceCents)}${select('categoryId','Categoria',[['','Sem categoria'],...categories.map(c=>[c.id,c.name])],p.categoryId||'')}${!p.id?input('initialStock','Estoque inicial',0,'required type="number" min="0" step="1"'):''}${check('active','Produto ativo',p.active!==false)}<label class="admin-span">Descrição<textarea class="entrada" name="description" required maxlength="10000" rows="4">${esc(p.description||'')}</textarea></label>${camposFotos((p.images||[]).map(image=>image.imageUrl))}${compatibilityRows(p.compatibilities)}`,async(data,form)=>{
          const photoUrls=await enviarFotos(form); const body={name:data.name.trim(),slug:data.slug.trim(),sku:data.sku.trim(),description:data.description.trim(),priceCents:centavosCampo(data.price),categoryId:data.categoryId||null,active:form.elements.active.checked,images:photoUrls.map(safeUrl).filter(Boolean).map((imageUrl,position)=>({imageUrl,position})),compatibilities:readCompatibilities(form),currentPassword:data.currentPassword};
          if(!p.id)body.initialStock=Number(data.initialStock);
          await save(`/admin/products${p.id?`/${encodeURIComponent(p.id)}`:''}`,p.id?'PATCH':'POST',body);
        });
        if(!p.id)form.elements.name.placeholder='Ex.: Óleo para moto 20W50 1L';
        form.querySelector('[data-add-compat]').addEventListener('click',()=>form.querySelector('[data-compat-rows]').insertAdjacentHTML('beforeend',compatibilityRow()));
        form.addEventListener('click',event=>{const remove=event.target.closest('[data-remove-compat]');if(remove)remove.closest('.admin-compat-row').remove();});
}

export async function montarGestao(root,section,refresh,account) {
  root.innerHTML=carregamentoPainel('Consultando os dados da loja');
  const save=async(path,method,body)=>{await api(path,{method,body});await saved(root);avisar('Alteração salva no servidor.');await refresh();};
  try {
    if(section==='atendimento') { await montarAtendimento(root,account); return; }
    if(section==='dashboard') {
      const {metrics:m,recentOrders}=await api('/admin/dashboard');
      const indicators=[
        ['Pedidos',m.orders,'sacola','pedidos'],
        ['Aguardando atendimento',m.pendingOrders,'relogio','atendimento','attention'],
        ['Clientes',m.customers,'usuarios','clientes'],
        ['Produtos',m.products,'caixa','produtos'],
        ['Estoque baixo',m.lowStock,'grafico','estoque','attention'],
        ['Recebimentos confirmados',money(m.paidCents),'carteira','pagamentos','income'],
      ];
      mount(root,`${metrics(indicators)}<div class="admin-section-heading"><h2>Últimos pedidos</h2><a class="btn btn--pequeno btn--contorno" href="#pedidos">Ver todos os pedidos ${icone('seta',16)}</a></div>${orderCards(recentOrders)}`);
      bindOrders(root,refresh);bindOrderPrint(root); return;
    }
    if(section==='produtos') {
      const [data,{categories}]=await Promise.all([api(caminhoLista('/admin/products','admin-products')),api('/admin/categories')]),{products}=data;
      mount(root,cardsGestao(products,'product'),button('new-product','','Novo produto'));
      bindQuickValues(root,products,save);
      controlesLista(root,'admin-products',products,data,refresh,{search:'Buscar por nome ou SKU'});
      const state=estadoLista('admin-products'),filters=document.createElement('div');
      filters.className='admin-category-filters';filters.setAttribute('role','group');filters.setAttribute('aria-label','Filtrar produtos por categoria');
      filters.innerHTML=[{id:'',name:'Todas as categorias'},...categories].map(c=>`<button type="button" class="btn btn--pequeno btn--contorno" data-product-category="${esc(c.id)}" aria-pressed="${(state.categoryId||'')===c.id}">${esc(c.name)}</button>`).join('');
      const availability=document.createElement('select');availability.className='entrada';availability.setAttribute('aria-label','Disponibilidade');availability.innerHTML='<option value="">Toda disponibilidade</option><option value="yes">Em estoque</option><option value="no">Sem estoque</option>';availability.value=state.available||'';availability.onchange=()=>{state.available=availability.value;state.skip=0;refresh()};root.querySelector('[data-list]').prepend(filters,availability);
      filters.addEventListener('click',event=>{const button=event.target.closest('[data-product-category]');if(!button)return;state.categoryId=button.dataset.productCategory;state.skip=0;refresh();});
      root.querySelector('[data-new-product]').addEventListener('click',()=>editProduct(root,{categoryId:state.categoryId||''},categories,save));
      root.addEventListener('click',event=>{
        const edit=event.target.closest('[data-edit-product]'),disable=event.target.closest('[data-disable-product]');
        const activate=event.target.closest('[data-activate-product]');if(activate)editor(root,'Ativar produto?','',()=>save('/admin/products/'+encodeURIComponent(activate.dataset.activateProduct),'PATCH',{active:true}),'Ativar');if(edit)editProduct(root,products.find(p=>p.id===edit.dataset.editProduct),categories,save);
        if(disable)editor(root,'Desativar produto?','<p>O histórico será preservado.</p>',()=>save('/admin/products/'+encodeURIComponent(disable.dataset.disableProduct),'PATCH',{active:false}),'Desativar');
      }); return;
    }
    if(section==='categorias') {
      const {categories}=await api('/admin/categories');
      mount(root,cardsGestao(categories,'category'),button('new-category','','Nova categoria'));
      const editCategory=c=>editor(root,c.id?'Editar categoria':'Nova categoria',input('name','Nome',c.name,'required maxlength="100"')+input('slug','Identificador',c.slug,'required pattern="[a-z0-9]+(?:-[a-z0-9]+)*" maxlength="100"')+camposFotos(c.imageUrl?[c.imageUrl]:[],false)+check('active','Categoria ativa',c.active!==false),async(data,form)=>{const urls=await enviarFotos(form,false);return save(`/admin/categories${c.id?`/${encodeURIComponent(c.id)}`:''}`,c.id?'PATCH':'POST',{name:data.name.trim(),slug:data.slug.trim(),imageUrl:urls[0]||null,active:form.elements.active.checked,currentPassword:data.currentPassword});});
      root.querySelector('[data-new-category]').addEventListener('click',()=>editCategory({}));
      root.addEventListener('click',event=>{const edit=event.target.closest('[data-edit-category]'),disable=event.target.closest('[data-disable-category]');const enable=event.target.closest('[data-activate-category]');if(enable)editor(root,'Ativar categoria?','',()=>save('/admin/categories/'+encodeURIComponent(enable.dataset.activateCategory),'PATCH',{active:true}),'Ativar');if(edit)editCategory(categories.find(c=>c.id===edit.dataset.editCategory));if(disable)editor(root,'Desativar esta categoria?','<p>A categoria fica indisponível no catálogo.</p>',()=>save('/admin/categories/'+encodeURIComponent(disable.dataset.disableCategory),'PATCH',{active:false}),'Desativar');});return;
    }
    if(section==='estoque') {
      const data=await api(caminhoLista('/admin/stock','admin-stock')),{products,movements}=data;
      const summary=data.summary;
      mount(root,`${summary?`<div class="admin-stock-overview">${metrics([["Produtos cadastrados",summary.totalProducts],["Unidades em estoque",summary.totalUnits],["Estoque baixo (1 a 5)",summary.lowStock],["Sem estoque",summary.outOfStock]])}</div>`:""}<p class="admin-section-note">Visão geral de todo o estoque. Reposição: de 1 a 5 unidades. Produtos zerados aparecem separadamente.</p><div data-stock-list class="admin-stock-list">${tabelaEquipe(['Produto','Código / SKU','Preço','Disponível','Ação'],products.map(p=>[stockProduct(p),esc(p.sku),quickValue('price',p,money(p.priceCents)),quickValue('stock',p,`<span class="admin-tag ${p.stock===0?'admin-stock-badge--out':p.stock<=5?'admin-stock-badge--low':'admin-tag--active'}">${p.stock===0?'Sem estoque · ':p.stock<=5?'Baixo · ':''}${esc(p.stock)} un.</span>`),`<input type="checkbox" data-pick="${esc(p.id)}" aria-label="Selecionar ${esc(p.name)}">`]))}</div><h2>Últimas 50 movimentações</h2>${tabelaEquipe(['Data','Produto','Quantidade','Motivo','Responsável'],movements.map(m=>[dataEquipe(m.createdAt),esc(products.find(p=>p.id===m.entityId)?.name||m.entityId),esc(m.details?.delta),esc(m.details?.reason),esc(m.actor?.name||m.actorId||'Equipe')]))}`);
      const tools=root.querySelector('.admin-actions');
      tools.innerHTML=button('stock-new','','Novo produto');
      tools.querySelector('button').onclick=async event=>{
        const btn=event.currentTarget;btn.disabled=true;
        try{const {categories}=await api('/admin/categories');editProduct(root,{},categories,save);}
        catch(error){avisar(error.message,'erro');}
        finally{btn.disabled=false;}
      };
      bindQuickValues(root,products);
      controlesLista(root.querySelector('[data-stock-list]'),'admin-stock',products,data,refresh,{search:'Buscar produto ou código'});
      const stockState=estadoLista('admin-stock'),filters=document.createElement('div');filters.className='admin-category-filters';filters.setAttribute('role','group');filters.setAttribute('aria-label','Filtrar disponibilidade do estoque');filters.innerHTML=[['all','Todos os produtos'],['low','Estoque baixo (1 a 5)'],['out','Sem estoque']].map(([value,title])=>`<button class="btn btn--pequeno btn--contorno" type="button" data-stock-status="${value}" aria-pressed="${(stockState.stockStatus||'all')===value}">${title}</button>`).join('');root.querySelector('[data-stock-list]').prepend(filters);filters.addEventListener('click',event=>{const button=event.target.closest('[data-stock-status]');if(!button)return;stockState.stockStatus=button.dataset.stockStatus;stockState.skip=0;refresh();});
      root.querySelectorAll('.admin-stock-overview article').forEach((card,index)=>{
        const key=['all','all','low','out'][index]
        card.tabIndex=0;card.setAttribute('role','button');card.style.cursor='pointer'
        card.onclick=()=>filters.querySelector('[data-stock-status="'+key+'"]').click()
        card.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();card.click()}}
      })
      inventory(root,products,caminhoLista("/admin/selection","admin-stock"),editor,refresh);return;
    }
    if(section==='pedidos'||section==='retiradas') {
      const key=`admin-${section}`,data=await api(caminhoLista(section==='retiradas'?'/admin/pickups':'/admin/orders',key)),{orders}=data;
      mount(root,`<p class="texto-2">Pagamentos e entregas de produtos são confirmados no Atendimento, com o código apresentado pelo cliente.</p>${tabelaPedidos(orders,true)}`,`<a class="btn" href="#atendimento">Abrir atendimento</a>`);
      controlesLista(root,key,orders,data,refresh,section==='pedidos'?{search:'Buscar pedido, produto ou cliente',statuses:true}:{});bindOrders(root,refresh);return;
    }
    if(section==='clientes') {
      const data=await api(caminhoLista('/admin/customers','admin-customers')),{customers}=data;
      mount(root,tabelaEquipe(['Nome','E-mail','Telefone','Cadastro','Pedidos','Última compra','Ação'],customers.map(c=>[personCell(c.name),esc(c.email),esc(c.phone||'—'),dataEquipe(c.createdAt),esc(c._count.orders),dataEquipe(c.orders?.[0]?.createdAt),button('customer',c.id,'Ver pedidos')])));
      controlesLista(root,'admin-customers',customers,data,refresh,{search:'Buscar por nome, telefone ou e-mail'});
      root.addEventListener('click',async event=>{
        const target=event.target.closest('[data-customer]');if(!target)return;
        target.disabled=true;
        try{
          const {customer,orders,points,totalOrders,spentCents}=await api('/admin/customers/'+encodeURIComponent(target.dataset.customer));
          const box=root.querySelector('[data-editor]');
          box.innerHTML=`<section class="rm-customer-modal">
            <div class="rm-modal-heading"><div>${personCell(customer.name)}<p>${esc(customer.email)}${customer.phone?' · '+esc(customer.phone):''}</p></div>
              <button class="btn btn--contorno" type="button" data-dismiss aria-label="Fechar histórico">×</button></div>
            ${metrics([['Pedidos',totalOrders,'sacola'],['Compras pagas',money(spentCents),'carteira'],['Pontos',points,'estrela']])}
            <h3>Histórico de pedidos</h3>${orderCards(orders)}
          </section>`;
          const dialog=modal(box);
          dialog.querySelector('[data-dismiss]').onclick=()=>dialog.close();
          dialog.addEventListener('close',()=>target.focus({preventScroll:true}),{once:true});
          bindOrderPrint(dialog);
          dialog.addEventListener('click',e=>{const detail=e.target.closest('[data-order]');if(!detail)return;e.stopPropagation();dialog.close();const next=document.createElement('button');next.dataset.order=detail.dataset.order;root.append(next);next.click();next.remove();});
          bindOrders(root,refresh);
        }catch(error){feedback(root,error.message,true);}
        finally{target.disabled=false;}
      });return;

    }
    if(section==='funcionarios') {
      const data=await api(caminhoLista('/admin/employees','admin-employees')),{employees,summary}=data;
      const permissions=['Atendimento','Dashboard','Pedidos','Retiradas','Clientes','Histórico'];
      mount(root,`${metrics([['Total de funcionários',summary.staff,'usuarios'],['Funcionários ativos',summary.activeStaff,'check'],['Administradores',summary.admins,'escudo'],['Dispositivos autorizados',summary.devices,'ajuste']])}
        <p class="texto-2">Libere o acesso de quem já tem uma conta na loja. Cada pessoa usa sua própria senha.</p>
        <div class="rm-team-grid">${employees.map(e=>`<article class="rm-box rm-team-card">${personCell(e.name)}<p>${esc(e.email)}</p>
          <p><strong>${e.role==='ADMIN'?'Administrador':'Funcionário'}</strong> · <span class="admin-tag ${e.role==='CUSTOMER'?'':'admin-tag--active'}">${e.role==='CUSTOMER'?'Inativo':'Ativo'}</span></p>
          <div class="rm-permissions" aria-label="Permissões">${(e.role==='ADMIN'?['Todas as áreas','Gestão de acessos']:e.role==='STAFF'?permissions:['Sem acesso ao painel']).map(label=>`<span class="admin-tag">${label}</span>`).join('')}</div>
          ${e.role==='STAFF'?button('revoke-employee',e.id,'Remover acesso da equipe'):e.role==='CUSTOMER'?button('restore-employee',e.id,'Reativar funcionário'):'<small>Conta administrativa protegida</small>'}
        </article>`).join('')}</div>`,button('grant-employee','','Liberar funcionário'));
      root.querySelector('[data-grant-employee]').addEventListener('click',()=>editor(root,'Liberar acesso de funcionário',input('email','E-mail da conta já cadastrada','','required type="email" maxlength="254"')+password(),async data=>{const {user}=await api(`/admin/employees/find?email=${encodeURIComponent(data.email.trim())}`);await save(`/admin/employees/${encodeURIComponent(user.id)}`,'PATCH',{role:'STAFF',currentPassword:data.currentPassword});},'Autorizar funcionário'));
      root.querySelector('[data-list]').before(root.querySelector('.admin-metrics'));
      controlesLista(root,'admin-employees',employees,data,refresh,{search:'Buscar funcionário por nome ou e-mail'});
      root.addEventListener('click',event=>{const restore=event.target.closest('[data-restore-employee]');if(restore)confirmChange(root,'Reativar acesso de funcionário?',data=>save('/admin/employees/'+encodeURIComponent(restore.dataset.restoreEmployee),'PATCH',{role:'STAFF',currentPassword:data.currentPassword}));const target=event.target.closest('[data-revoke-employee]');if(target)confirmChange(root,'Remover o acesso de funcionário? As sessões da equipe serão invalidadas pelo servidor.',data=>save(`/admin/employees/${encodeURIComponent(target.dataset.revokeEmployee)}`,'PATCH',{role:'CUSTOMER',currentPassword:data.currentPassword}));});await montarAcessosBalcao(root,employees);return;
    }
    if(section==='cupons') {
      const data=await api(caminhoLista('/admin/coupons','admin-coupons')),{coupons,summary}=data;
      mount(root,`${metrics([['Cupons ativos',summary.active,'etiqueta'],['Cupons utilizados',summary.used,'check'],['Cupons expirados',summary.expired,'relogio'],['Descontos concedidos',money(summary.discountCents),'carteira']])}
        <div class="rm-coupon-grid">${coupons.map(c=>`<article class="rm-voucher"><header><strong>${esc(c.code)}</strong><span class="admin-tag">${c.expiresAt&&Date.parse(c.expiresAt)<=Date.now()?'Expirado':c.startsAt&&Date.parse(c.startsAt)>Date.now()?'Agendado':c.active?'Ativo':'Inativo'}</span></header>
          <b class="rm-voucher-value">${c.type==='PERCENT'?esc(c.value)+'%':money(c.value)}</b>
          <p>${esc(c._count?.redemptions||0)} usos${c.usageLimit?' de '+esc(c.usageLimit):''} · ${c.expiresAt?'até '+esc(dataEquipe(c.expiresAt)):'Sem expiração'}</p>
          <div class="admin-actions">${button('edit-coupon',c.id,'Editar')} ${button('copy-coupon',c.code,'Copiar código')} ${c.active?button('disable-coupon',c.id,'Desativar'):button('enable-coupon',c.id,'Ativar')}</div>
        </article>`).join('')||'<p>Nenhum cupom encontrado.</p>'}</div>`,button('new-coupon','','Novo cupom'));await options(root,true,refresh);
      const dateValue=value=>value?new Date(new Date(value).getTime()-new Date(value).getTimezoneOffset()*60000).toISOString().slice(0,16):'';
      const editCoupon=c=>{
        const form=editor(root,c.id?'Editar cupom':'Novo cupom',input('code','Código',c.code,'required maxlength="40" pattern="(?:[A-Za-z0-9_]|-)+"')+select('type','Tipo',[['PERCENT','Percentual (%)'],['FIXED','Valor fixo (R$)']],c.type||'PERCENT')+moneyField('fixedValue','Desconto (R$)',c.type==='FIXED'?c.value:0)+input('percentValue','Desconto (%)',c.type==='PERCENT'?c.value:'','type="number" min="1" max="100" step="1"')+moneyField('minimum','Compra mínima (R$)',c.minimumCents)+input('usageLimit','Limite total de usos (opcional)',c.usageLimit,'type="number" min="1" step="1"')+input('startsAt','Início (opcional)',dateValue(c.startsAt),'type="datetime-local"')+input('expiresAt','Expiração (opcional)',dateValue(c.expiresAt),'type="datetime-local"')+check('active','Cupom ativo',c.active!==false),async(data,form)=>{
          const value=data.type==='FIXED'?centavosCampo(data.fixedValue):Number(data.percentValue);
          if(data.type==='PERCENT'&&(!Number.isInteger(value)||value<1||value>100))throw new Error('Informe um percentual inteiro entre 1 e 100.');
          const startsAt=data.startsAt?new Date(data.startsAt).toISOString():null,expiresAt=data.expiresAt?new Date(data.expiresAt).toISOString():null;
          if(startsAt&&expiresAt&&new Date(expiresAt)<=new Date(startsAt))throw new Error('A expiração deve ocorrer depois do início.');
          await save(`/admin/coupons${c.id?`/${encodeURIComponent(c.id)}`:''}`,c.id?'PATCH':'POST',{code:data.code.trim().toUpperCase(),type:data.type,value,minimumCents:centavosCampo(data.minimum),usageLimit:data.usageLimit?Number(data.usageLimit):null,startsAt,expiresAt,active:form.elements.active.checked,currentPassword:data.currentPassword});
        });
        const update=()=>{const percent=form.elements.type.value==='PERCENT';for(const [key,show] of [['fixedValue',!percent],['percentValue',percent]]){const field=form.elements[key];field.closest('label').hidden=!show;field.disabled=!show;field.required=show;}};form.elements.type.addEventListener('change',update);update();
      };
      root.querySelector('[data-new-coupon]').addEventListener('click',()=>editCoupon({}));
      controlesLista(root,'admin-coupons',coupons,data,refresh,{search:'Buscar código do cupom'});
      root.addEventListener('click',async event=>{
        const target=event.target.closest('[data-edit-coupon],[data-disable-coupon],[data-enable-coupon],[data-copy-coupon]');
        if(!target)return;
        try{
          if(target.dataset.editCoupon)editCoupon(coupons.find(c=>c.id===target.dataset.editCoupon));
          if(target.dataset.copyCoupon){await navigator.clipboard.writeText(target.dataset.copyCoupon);avisar('Código copiado');}
          if(target.dataset.enableCoupon||target.dataset.disableCoupon){
            const id=target.dataset.enableCoupon||target.dataset.disableCoupon;
            await save('/admin/coupons/'+encodeURIComponent(id),'PATCH',{active:!!target.dataset.enableCoupon});
          }
        }catch(error){avisar(error.message,'erro');}
      });return;
    }
    if(section==='pagamentos') {
      const data=await api(caminhoLista('/admin/payments','admin-payments')),{payments}=data;
      mount(root,`<p class="admin-section-note">Pagamentos presenciais confirmados. Esta tela não executa estornos nem cobranças online.</p>${cardsPagamentos(payments)}`);controlesLista(root,'admin-payments',payments,data,refresh);root.querySelectorAll('[data-payment-receipt]').forEach(b=>b.onclick=async()=>{try{const {order}=await api('/admin/orders/'+encodeURIComponent(b.dataset.paymentReceipt));abrirRecibo(order,'payment')}catch(error){avisar(error.message)}});return;
    }
    if(section==='relatorios') {
      const {summary,statuses,payments,topProducts,notice}=await api('/admin/reports');
      mount(root,resumoRelatorios({summary,statuses,payments,topProducts,notice}));return;
    }
    if(section==='minha-conta') {
      const {user}=await api('/profile');
      mount(root,`<div class="rm-account-grid">
        <section class="rm-box"><h2>Perfil</h2>${personCell(user.name)}<p>${esc(user.email)}</p><p><strong>Administrador</strong> · <span class="admin-tag admin-tag--active">Conta ativa</span></p>${button('change-name','','Editar nome')}</section>
        <section class="rm-box" data-account-security><h2>Segurança</h2><div class="admin-actions">${button('change-email','','Alterar e-mail')}${button('change-password','','Alterar senha')}</div></section>
        <section class="rm-box" data-account-prefs><h2>Preferências</h2></section>
        <section class="rm-box" data-install><h2>Instalar RM Motos</h2><p>Tenha acesso rápido ao painel da sua loja diretamente pelo celular ou computador.</p><button class="btn" type="button">Instalar aplicativo</button><p role="status"></p></section>
      </div>`);
      installCard(root.querySelector('[data-install]'));
      preferences(root,user).catch(error=>feedback(root,error.message,true));
      root.querySelector('[data-change-name]').onclick=()=>editor(root,'Editar nome',input('name','Nome completo',user.name,'required minlength="2" maxlength="100"'),async data=>{
        await save('/profile','PATCH',{name:data.name.trim()});
        const name=document.querySelector('.admin__usuario .forte');
        if(name)name.textContent=data.name.trim();
        const avatar=document.querySelector('.admin__usuario .avaliacao__avatar');
        if(avatar)avatar.textContent=data.name.trim().split(/\s+/).slice(0,2).map(n=>n[0]).join('').toUpperCase();
      });
      root.querySelector('[data-change-email]').addEventListener('click',()=>editor(root,'Alterar e-mail',
        input('email','Novo e-mail',user.email,'required type="email" maxlength="254" autocomplete="email"')+password(),
        data=>save('/profile','PATCH',{email:data.email.trim(),currentPassword:data.currentPassword})));
      root.querySelector('[data-change-password]').addEventListener('click',()=>editor(root,'Alterar senha',
        input('password','Nova senha','','required type="password" minlength="10" maxlength="128" autocomplete="new-password"')+
        input('confirmation','Confirmar nova senha','','required type="password" minlength="10" maxlength="128" autocomplete="new-password"')+password(),
        async data=>{
          if(data.password!==data.confirmation)throw new Error('As novas senhas precisam ser iguais.');
          await save('/profile/password','POST',{password:data.password,currentPassword:data.currentPassword});
        }));
      return;
    }
    if(section==='configuracoes') {
      const {settings}=await api('/admin/settings');
      mount(root,'');await options(root,false,refresh);const original=settings.pixKey;
      const fields=input('name','Nome fantasia',settings.name,'maxlength="200"')+input('legalName','Razão social',settings.legalName,'maxlength="200"')+input('segment','Atividade comercial',settings.segment,'maxlength="200"')+input('cnpj','CNPJ informado',settings.cnpj,'inputmode="numeric" maxlength="18"')+input('stateRegistration','Inscrição estadual informada',settings.stateRegistration,'maxlength="30"')+input('pixKey','Chave Pix para pagamentos por QR',settings.pixKey,'maxlength="77" autocomplete="off"')+input('phone','Telefone',settings.phone,'type="tel" maxlength="100"')+input('whatsapp','WhatsApp',settings.whatsapp,'type="tel" maxlength="30"')+input('email','E-mail público',settings.email,'type="email" maxlength="254"')+input('address','Endereço comercial — rua',settings.address,'maxlength="500"')+input('number','Número',settings.number,'maxlength="30"')+input('complement','Complemento',settings.complement,'maxlength="200"')+input('neighborhood','Bairro',settings.neighborhood,'maxlength="100"')+input('city','Cidade',settings.city,'maxlength="100"')+input('state','Estado (UF)',settings.state,'maxlength="2" pattern="[A-Za-z]{2}"')+input('zipCode','CEP',settings.zipCode,'inputmode="numeric" pattern="[0-9]{5}-?[0-9]{3}" maxlength="9"')+input('openingHours','Horário de atendimento',settings.openingHours,'maxlength="500"')+check('addressConfirmed','Endereço comercial confirmado para mostrar a rota',settings.addressConfirmed==='true')+password();
      const form=editor(root,'Informações da loja',fields,async(data,form)=>{
        const settings=Object.fromEntries(['name','legalName','segment','cnpj','stateRegistration','pixKey','phone','whatsapp','email','address','number','complement','openingHours','city','neighborhood'].filter(key=>data[key].trim()||['pixKey','phone','whatsapp','address','number','complement','openingHours'].includes(key)).map(key=>[key,data[key].trim()]));
        settings.addressConfirmed=form.elements.addressConfirmed.checked?'true':'false';
        settings.latitude=settings.addressConfirmed==='true'?form.elements.latitude.value:'';
        settings.longitude=settings.addressConfirmed==='true'?form.elements.longitude.value:'';
        if(data.state.trim())settings.state=data.state.trim().toUpperCase();
        if(data.zipCode.trim())settings.zipCode=data.zipCode.replace(/\D/g,'');
        if(settings.pixKey===original)delete settings.pixKey;await save('/admin/settings','PATCH',{settings,currentPassword:data.currentPassword||undefined});
      });organizarConfiguracoes(form);const pw=form.elements.currentPassword;const toggle=()=>{pw.required=form.elements.pixKey.value.trim()!==original;pw.closest('label').hidden=!pw.required};form.elements.pixKey.oninput=toggle;toggle();montarMapaConfiguracoes(form,settings);form.querySelector('[data-close-editor]').remove();return;
    }
    throw new Error('Seção não encontrada. Selecione uma opção do menu.');
  } catch(error) {
    root.innerHTML=`<div class="mensagem mensagem--erro" role="alert">${esc(error.message)}</div><button class="btn btn--contorno" type="button" data-retry>Tentar novamente</button>`;
    root.querySelector('[data-retry]').addEventListener('click',refresh);
  }
}

function orderCards(orders){
  return `<div class="rm-order-list">${orders.map(o=>`<article class="rm-order-row">
    <div><strong>${esc(o.orderNumber)}</strong><span>${esc(o.user?.name||o.guestName||'Cliente')}</span></div>
    <time>${dataEquipe(o.createdAt)}</time>
    <strong>${money(o.totalCents)}</strong>
    <div><span class="admin-tag">${esc(statusPedido(o.status))}</span><span>${({PAID:'Pago',PENDING:'Pagamento pendente',REFUNDED:'Estornado',FAILED:'Pagamento recusado'})[o.paymentStatus]||'—'}</span></div>
    <div class="admin-actions">${button('order',o.id,'Ver detalhes')}${button('print-order',o.id,'Imprimir comprovante')}${saldoPendente(o)>0?button('charge-order',o.id,'Gerar cobrança Pix'):''}</div>
  </article>`).join('')||'<p>Nenhum pedido encontrado.</p>'}</div>`;
}
function bindOrderPrint(root){
  root.addEventListener('click',async e=>{
    const btn=e.target.closest('[data-print-order],[data-charge-order]');if(!btn)return;
    const win=window.open('','_blank');
    if(!win){avisar('Permita a abertura da janela de impressão.','erro');return;}
    try{
      const {order}=await api('/admin/orders/'+encodeURIComponent(btn.dataset.printOrder||btn.dataset.chargeOrder));
      if(btn.dataset.chargeOrder&&!saldoPendente(order))throw new Error('Este pedido não possui saldo pendente.');
      abrirRecibo(order,'sale',win);
    }catch(error){win.close();avisar(error.message,'erro');}
  });
}
function bindOrders(root,refresh) {
  if(root.dataset.ordersBound==='true')return;
  root.dataset.ordersBound='true';
  root.addEventListener('click',async event=>{
    const target=event.target.closest('[data-order]');if(!target)return;event.stopPropagation();
    target.disabled=true;
    try {
      const {order}=await api(`/admin/orders/${encodeURIComponent(target.dataset.order)}`);
      let area=root.querySelector('[data-editor]');
      if(!area){area=document.createElement('div');root.prepend(area);}
      area.innerHTML=`<section class="painel admin-editor"><div class="painel__corpo"><h2>Pedido ${esc(order.orderNumber)}</h2><p>${esc(order.user?.name||'Cliente')} · ${dataEquipe(order.createdAt)}</p><p>Situação: ${esc(statusPedido(order.status))} · Pagamento: ${order.paymentStatus==='PAID'?'recebido':'pendente'}</p>${tabelaEquipe(['Produto / SKU','Quantidade','Preço unitário','Total'],order.items.map(i=>[`${esc(i.nameSnapshot)}<br>${esc(i.skuSnapshot)}`,esc(i.quantity),money(i.unitPriceCents),money(i.totalCents)]))}<p>Subtotal: ${money(order.subtotalCents)} · Desconto: ${money(order.discountCents)} · Frete: ${money(order.shippingCents)}</p><p><strong>Total: ${money(order.totalCents)}</strong></p><div class="admin-actions"><a class="btn" href="#atendimento">Atender com código do cliente</a>${order.status==='PENDING'?button('status-order',order.id,'Confirmar preparação'):order.status==='CONFIRMED'?button('status-order',order.id,'Marcar pronto para retirada'):''}<button class="btn btn--contorno" type="button" data-close-order>Fechar detalhes</button></div><div data-status-form></div>${reciboAcoes(order)}</div></section>`;
      if(order.pickupRecoveryRequired){
        const link=area.querySelector('a[href="#atendimento"]');
        link.outerHTML=`<p role="status">Retirada bloqueada até a verificação presencial do titular.</p>${button('reissue-pickup',order.id,'Reemitir código')}`;
        area.querySelector('[data-reissue-pickup]').addEventListener('click',()=>{
          const slot=area.querySelector('[data-status-form]');
          slot.innerHTML='<div data-editor></div>';
          editor(slot,'Reemitir código de retirada',
            '<p>Confira a identificação do titular e o comprovante deste pedido presencialmente. Entregue o novo código somente ao titular.</p>'+
            '<label><input type="checkbox" name="verified" required> Conferi o titular e o comprovante no balcão</label>'+
            input('reference','Referência interna da conferência','','required minlength="4" maxlength="60" pattern="[A-Za-z0-9-]+"')+password(),
            async(data,form)=>{
              const {pickupCode}=await api('/admin/orders/'+encodeURIComponent(order.id)+'/reissue-pickup',{
                method:'POST',body:{verifiedInPerson:data.verified==='on',reference:data.reference,currentPassword:data.currentPassword}
              });
              form.closest('dialog').close();
              const status=area.querySelector('[role=status]');
              status.textContent='Código reemitido: '+pickupCode+'. Entregue-o somente ao titular presente.';
              area.querySelector('[data-reissue-pickup]').remove();
            },'Registrar e reemitir');
        });
      }
      if(order.fulfillmentType==='DELIVERY'){
 const a=order.addressSnapshot||{},link=area.querySelector('a[href="#atendimento"]')
 link.outerHTML=`<p>Entrega · ${esc(a.address)} · CEP ${esc(a.zip)} · ${esc(a.contact)}</p>${!['CANCELLED','COMPLETED'].includes(order.status)?button('deliver',order.id,'Confirmar recebimento e entrega')+button('cancel-delivery',order.id,'Cancelar entrega'):''}`
 area.querySelector('[data-cancel-delivery]')?.addEventListener('click',()=>{const slot=area.querySelector('[data-status-form]');slot.innerHTML='<div data-editor></div>';editor(slot,'Cancelar e devolver unidades',input('reason','Motivo')+password(),async body=>{await api('/admin/delivery/'+encodeURIComponent(order.id)+'/cancel',{method:'POST',body});await refresh()})})
 area.querySelector('[data-deliver]')?.addEventListener('click',()=>{const slot=area.querySelector('[data-status-form]');slot.innerHTML='<div data-editor></div>';editor(slot,'Confirmar entrega',select('method','Pagamento recebido',[['CASH','Dinheiro'],['PIX','Pix'],['CARD','Cartão']],'CASH')+password(),async body=>{await api('/admin/delivery/'+encodeURIComponent(order.id),{method:'POST',body});await refresh()})})
 }
      bindRecibos(area,order);
      area.querySelector('[data-close-order]').addEventListener('click',()=>area.querySelector('dialog')?.close());
      area.querySelector('[data-status-order]')?.addEventListener('click',()=>{
        const slot=area.querySelector('[data-status-form]');slot.innerHTML='<div data-editor></div>';
        editor(slot,'Atualizar etapa de preparação','<p>Confirme o avanço deste pedido na preparação.</p>',async ()=>{await api(`/admin/orders/${encodeURIComponent(order.id)}/status`,{method:'PATCH',body:{status:order.status==='PENDING'?'CONFIRMED':'READY'}});avisar('Etapa atualizada. O pagamento não foi alterado.');await refresh();});
      });
      modal(area);
    } catch(error) { feedback(root,error.message,true); }
    finally {target.disabled=false;}
  });
}
