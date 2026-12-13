import { PrismaClient } from '@prisma/client';
import argon from 'argon2';
import { readFileSync } from 'node:fs';
import { PRODUTOS, CATEGORIAS } from '../assets/js/dados.js';
if (new URL(process.env.DATABASE_URL).host !== '127.0.0.1:55481') throw Error('Somente prévia local');
const db = new PrismaClient();
if (await db.user.count({ where: { NOT: { email: { endsWith: '@exemplo.test' } } } }))
  throw Error('Use banco vazio ou exclusivo da prévia');
const pass = readFileSync(process.env.LOCALAPPDATA + '/rm-preview/access', 'utf8');
const passwordHash = await argon.hash(pass);
for (const role of ['ADMIN', 'STAFF', 'CUSTOMER']) {
  const email = role.toLowerCase() + '@exemplo.test';
  await db.user.upsert({
    where: { email },
    update: { passwordHash },
    create: {
      email,
      passwordHash,
      role,
      name: { ADMIN: 'Ana Demo', STAFF: 'Leo Demo', CUSTOMER: 'Lia Demo' }[role],
      phone: '81900000000',
      emailVerifiedAt: new Date(),
    },
  });
}
for (const c of CATEGORIAS)
  await db.category.upsert({
    where: { slug: c.slug },
    update: {},
    create: { name: c.nome, slug: c.slug, id: c.slug, imageUrl: c.foto },
  });
for (const [i, p] of PRODUTOS.slice(0, 80).entries())
  await db.product.upsert({
    where: { id: p.id },
    update: {},
    create: {
      id: p.id,
      name: p.nome,
      slug: p.id,
      sku: 'TESTE-' + i,
      description: p.descricao || p.nome,
      metadata: JSON.parse(JSON.stringify(p)),
      priceCents: Math.round((p.preco || 20) * 100),
      stock: (i + 1) % 17,
      categoryId: CATEGORIAS.find((c) => c.slug === p.categoria)?.slug,
      images: p.foto ? { create: [{ position: 0, imageUrl: p.foto }] } : undefined,
    },
  });
await db.storeSetting.upsert({
  where: { key: 'pixKey' },
  update: {},
  create: { key: 'pixKey', value: 'demo@exemplo.invalid' },
});
console.log(await db.product.count());
await db.$disconnect();
