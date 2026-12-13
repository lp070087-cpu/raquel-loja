import { request, chromium } from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
const origin = 'http://127.0.0.1:8000',
  baseURL = 'http://127.0.0.1:3001/api/';
if ((await (await fetch(baseURL + 'local-demo', { redirect: 'error' })).json()).isolated !== true)
  throw Error('Somente banco de demonstração local');
const password = fs.readFileSync(process.env.LOCALAPPDATA + '/rm-preview/access', 'utf8');
async function client(role) {
  const ctx = await request.newContext({ baseURL, extraHTTPHeaders: { origin } });
  const { csrfToken } = await (await ctx.get('auth/csrf')).json();
  async function call(path, method = 'GET', data, status = 200) {
    const res = await ctx.fetch(path, { method, data, headers: { 'x-csrf-token': csrfToken } });
    const result = await res.json();
    if (res.status() !== status) throw Error(path + ' ' + res.status() + ' ' + result.message);
    return result;
  }
  call.ctx = ctx;
  if (role) await call('auth/login', 'POST', { email: role + '@exemplo.test', password });
  else await call('guest');
  return call;
}
const [a, s, c, g, h] = await Promise.all(['admin', 'staff', 'customer', null, null].map(client));
for (const client of [s, c, g])
  for (const path of ['admin/stock', 'admin/operations', 'admin/selection', 'admin/employees'])
    await client(path, 'GET', undefined, client === g ? 401 : 403);
await g('staff/queue', 'GET', undefined, 401);
await s('admin/inventory', 'POST', {}, 403);
console.log('permissions pass');
const selection = async () => (await a('admin/selection')).products;
const { id, stock } = (await selection()).find((p) => p.stock > 9);
const adjust = (n, expected, status) =>
  a('admin/stock/' + id, 'POST', { delta: n, expectedStock: expected, reason: 'Inventário' }, status);
await adjust(1, stock);
await adjust(1, stock, 409);
await adjust(-1, stock + 1);
const { updatedAt } = (await selection()).find((p) => p.id === id);
const bulk = { currentPassword: password, confirm: true, items: (await selection()).map(({id,stock,updatedAt})=>({id,stock,updatedAt})) };
await a('admin/inventory', 'POST', { ...bulk, currentPassword: 'invalid' }, 401);
const event = await a('admin/inventory', 'POST', bulk);
assert.equal((await selection()).find((p) => p.id === id).stock, 0);
const undo = { currentPassword: password, confirm: true, restore: event.id };
await a('admin/inventory', 'POST', undo);
await a('admin/inventory', 'POST', undo, 409);
console.log('stock pass');
const concurrent = await Promise.allSettled([adjust(1, stock), adjust(1, stock)]);
assert.equal(concurrent.filter((x) => x.status === 'fulfilled').length, 1);
await adjust(-1, stock + 1);
const product = (await a('admin/products/' + id)).product;
await a('admin/products/' + id, 'PATCH', { priceCents: product.priceCents });
await s('admin/products/' + id, 'PATCH', { priceCents: product.priceCents }, 403);
const cat = (await a('admin/categories')).categories[0];
await a('admin/categories/' + cat.id, 'PATCH', { name: cat.name });
await s('admin/categories/' + cat.id, 'PATCH', { name: cat.name }, 403);
await a('admin/settings', 'PATCH', { settings: { name: 'RM MOTOS' } });
await a('admin/settings', 'PATCH', { settings: { pixKey: 'demo@exemplo.invalid' } }, 401);
const coupon = await a('admin/coupons', 'POST', { code: 'DEMO' + Date.now(), type: 'FIXED', value: 100 }, 201);
await a('admin/coupons/' + coupon.coupon.id, 'PATCH', { active: false });
console.log('concurrency, products, settings, categories, coupons pass');
const guest = {
  name: 'Teste Visitante',
  phone: '8190000' + Math.floor(1000 + Math.random() * 9000),
  items: [{ productId: id, quantity: 1 }],
};
const body = { guest, idempotencyKey: randomUUID(), fulfillmentType: 'PICKUP' };
const create = (client, b, status = 201) => client('orders', 'POST', b, status);
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const page = await browser.newPage({ storageState: await a.ctx.storageState() });
  await page.goto(origin + '/admin/painel.html#atendimento');
  await page.waitForSelector('.rm-queue', { state: 'attached' });
  await page.waitForTimeout(550);
  const { order: o } = await create(g, body);
  const start = Date.now();
  await page.locator('.rm-queue details').filter({ hasText: o.orderNumber }).first().waitFor({ timeout: 22000 });
  console.log('queue ms', Date.now() - start);
  await page.fill('#atendimento-codigo', o.pickupCode);
  await page.waitForSelector('#atendimento-resultado [data-receipt="sale"]', { timeout: 5000 });
  assert.equal((await create(g, body, 200)).order.id, o.id);
  await h('orders/' + o.id, 'GET', undefined, 404);
  assert.equal((await g('orders/' + o.id)).order.pickupCode, o.pickupCode);
  assert.equal((await s('pix/qr?orderNumber=' + o.orderNumber)).amountCents, o.totalCents);
  await s('staff/orders/' + o.id + '/complete', 'POST', {
    code: o.pickupCode,
    method: 'CASH',
    receivedAndDelivered: true,
  });
  await s('pix/qr?orderNumber=' + o.orderNumber, 'GET', undefined, 409);
  console.log('guest, pix, counter pass');
} finally {
  await browser.close();
}
const original = (await a('options')).rules;
const set = async (r, status) =>
  a(
    'admin/operations',
    'PUT',
    { previous: (await a('options')).rules, rules: r, currentPassword: password },
    status,
  );
try {
  await set({ ...original, delivery: true }, 400);
  await set({ ...original, pickup: false });
  await create(g, { ...body, idempotencyKey: randomUUID() }, 422);
  const delivery = { ...original, delivery: true, pickup: false, zone: '53160', operational: true, fee: 500 };
  await set(delivery);
  const dest = { zip: '53160800', address: 'Rua Demo 20', contact: guest.phone };
  const { order: d } = await create(g, {
    ...body,
    idempotencyKey: randomUUID(),
    fulfillmentType: 'DELIVERY',
    destination: dest,
  });
  assert.equal(d.shippingCents, 500);
  assert.equal(d.pickupCode, null);
  await a('admin/delivery/' + d.id, 'POST', { currentPassword: password, method: 'CASH' });
  console.log('delivery pass');
  await set({ ...delivery, pickup: true, enabled: true, threshold: 1, value: 10 });
  const cart = () => c('cart/items/' + id, 'PUT', { quantity: 1 });
  await cart();
  const before = (await c('points')).balance;
  const { order: p } = await create(c, { fulfillmentType: 'PICKUP', idempotencyKey: randomUUID() });
  assert.equal((await c('points')).balance, before);
  await s('staff/orders/' + p.id + '/complete', 'POST', {
    code: p.pickupCode,
    method: 'CASH',
    receivedAndDelivered: true,
  });
  const earned = (await c('points')).balance;
  assert.equal(earned, before + Math.floor(p.totalCents / 100));
  await cart();
  const redeem = { fulfillmentType: 'PICKUP', idempotencyKey: randomUUID(), redeem: true };
  const { order: z } = await create(c, redeem);
  await create(c, redeem, 200);
  assert.equal(z.discountCents, 10);
  assert.equal((await c('points')).balance, earned - 1);
  await s('staff/orders/' + z.id + '/cancel', 'POST', { code: z.pickupCode, reason: 'Cancelamento teste' });
  assert.equal((await c('points')).balance, earned);
  console.log('points pass');
} finally {
  await set(original);
}
await a('auth/logout', 'POST');
await a('admin/stock', 'GET', undefined, 401);
console.log('logout pass');
