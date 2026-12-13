import { test, expect } from '../backend/node_modules/@playwright/test/index.mjs';

test('abre as duas filas e exige o código do pedido selecionado no balcão', async ({ page }) => {
  const order = (id, elapsed) => ({
    id, orderNumber: 'RQ-1794959676171-BA_0DW', createdAt: new Date(Date.now()-elapsed).toISOString(),
    updatedAt: '2026-12-13', user: {name: id==='old'?'Cliente Antigo':'Cliente Atual'},
    status:'PENDING', paymentStatus:'PENDING', paymentMethod:'ON_PICKUP',
    totalCents:9000, discountCents:1000, items:[{nameSnapshot:'Peça', quantity:2, unitPriceCents:5000}]
  });
  const today=order('new',5*60000), old=order('old',25*86400000);
  const lookups=[];
  await page.route('**/api/**', async route => {
    const path=new URL(route.request().url()).pathname;
    let json={},status=200;
    if(path.endsWith('/auth/me'))json={user:{id:'test',name:'Equipe',role:'STAFF'}};
    if(path.endsWith('/auth/csrf'))json={csrfToken:'fixture'};
    if(path.endsWith('/pickup-options'))json={confirmRecipient:false};
    if(path.endsWith('/queue'))json={orders:[today],older:[old],recent:[today]};
    if(path.endsWith('/new/attendance'))json={order:today,pickupRecoveryRequired:false};
    if(path.endsWith('/old/attendance'))json={order:old,pickupRecoveryRequired:true};
    if(path.endsWith('/orders/lookup')){
      const body=route.request().postDataJSON();lookups.push(body);
      if(body.code==='56789')json={order:today};
      else {status=404;json={message:'Confira pedido, código e situação do atendimento.'};}
    }
    await route.fulfill({status,json,headers:{'access-control-allow-origin':'http://127.0.0.1:8000','access-control-allow-credentials':'true'}});
  });
  await page.setViewportSize({width:320,height:780});
  await page.goto('/admin/funcionario.html');
  const current=page.getByRole('button',{name:/Pedido \d{5} Cliente Atual/});
  const previous=page.getByRole('button',{name:/Pedido \d{5} Cliente Antigo/});
  await expect(current).toContainText(/há 5 minutos/i);
  await expect(previous).toContainText(/há 25 dias/i);
  expect((await current.innerText()).slice(0,12)).not.toBe((await previous.innerText()).slice(0,12));
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await previous.click();
  await expect(page.getByRole('alert')).toContainText('Retirada bloqueada');
  await expect(page.getByRole('button',{name:'Receber e entregar'})).toBeDisabled();
  await current.click();
  const result=page.locator('#atendimento-resultado');
  await expect(result).toContainText('Cliente Atual');
  await expect(result).toContainText('Desconto');
  await expect(result.getByRole('button',{name:'Gerar cobrança Pix / PDF'})).toBeVisible();
  const payment=page.getByLabel('Método recebido no balcão');
  await expect(payment).toBeDisabled();
  const code=page.getByLabel('Código de retirada',{exact:true});
  await code.fill('12345');
  await expect(page.getByRole('status').filter({hasText:'Confira pedido'})).toBeVisible();
  await expect(payment).toBeDisabled();
  await code.fill('56789');
  await expect(payment).toBeEnabled();
  expect(lookups).toEqual([{code:'12345',expectedOrderId:'new'},{code:'56789',expectedOrderId:'new'}]);
  await payment.selectOption('PIX');
  await expect(result.getByRole('button',{name:'Receber e entregar'})).toBeEnabled();
  await result.getByRole('button',{name:'Consultar outro pedido'}).click();
  await code.fill('56789');
  await expect(payment).toBeEnabled();
  expect(lookups.at(-1)).toEqual({code:'56789'});
});
