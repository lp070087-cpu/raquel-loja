import { readFile } from 'node:fs/promises';
import { Prisma, PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { pickupHash, reservePickupCode } from '../src/pickup.js';
import { boundedDatabaseUrl } from '../src/database.js';
import { decrypt, equal } from '../src/domain.js';

const target = 'br-lucky-art-b6u83tc8';
const fixtureTarget = 'br-misty-dust-b6f3vhbd';
const evidence = z.object({
  adminId: z.string().min(1),
  tickets: z.array(z.object({
    orderId: z.string().min(1),
    userId: z.string().min(1),
    verifiedAt: z.iso.datetime(),
    method: z.enum(['verified_existing_contact', 'in_person']),
    reference: z.string().regex(/^[A-Za-z0-9-]{4,60}$/),
  }).strict()).min(1),
}).strict();

async function run() {
  const [mode, manifest] = process.argv.slice(2);
  const rehearsal = mode === '--apply-qa';
  if (!rehearsal && mode !== '--apply-production') throw new Error('EXPLICIT_MODE_REQUIRED');
  const url = process.env.DATABASE_URL;
  const secret = process.env.RM_RECOVERY_NEW_SECRET;
  if (!url || !secret || secret.length < 32 || !manifest) throw new Error('RECOVERY_INPUT_REQUIRED');
  const input = evidence.parse(JSON.parse(await readFile(manifest, 'utf8')));
  const db = new PrismaClient({ datasourceUrl: boundedDatabaseUrl(url), errorFormat: 'minimal' });
  try {
    const [branch] = await db.$queryRaw<{ id: string }[]>`SELECT current_setting('neon.branch_id', true) id`;
    if (branch?.id !== (rehearsal ? fixtureTarget : target)) throw new Error('WRONG_NEON_BRANCH');
    if (!rehearsal && input.tickets.length !== 4) throw new Error('FOUR_VERIFIED_ORDERS_REQUIRED');
    const verified = new Map(input.tickets.map(ticket => [ticket.orderId, ticket]));
    if (verified.size !== input.tickets.length) throw new Error('DUPLICATE_ORDER');
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(730111)::text`;
      const operator = await tx.user.findFirst({ where: { id: input.adminId, role: 'ADMIN' } });
      if (!operator) throw new Error('ADMIN_REQUIRED');
      const qaScope = rehearsal ? Prisma.sql`AND id IN (${Prisma.join([...verified.keys()])})` : Prisma.empty;
      const rows = await tx.$queryRaw<{id:string;userId:string|null;pickupCodeHash:string;pickupCodeEncrypted:string}[]>`
        SELECT id, "userId", "pickupCodeHash", "pickupCodeEncrypted" FROM "Order"
        WHERE "fulfillmentType"='PICKUP' AND "pickedUpAt" IS NULL AND "pickupCodeEncrypted" IS NOT NULL
          AND status IN ('PENDING','READY','CONFIRMED') ${qaScope}
        ORDER BY id FOR UPDATE`;
      if (rows.length !== verified.size) throw new Error('ACTIVE_ORDER_SET_CHANGED');
      for (const row of rows) {
        const ticket = verified.get(row.id);
        if (!ticket || row.userId !== ticket.userId || Date.parse(ticket.verifiedAt) > Date.now() ||
            Date.now() - Date.parse(ticket.verifiedAt) > 7 * 86400000) throw new Error('OWNERSHIP_CONFIRMATION_REQUIRED');
        if (rehearsal && !await tx.user.findFirst({
          where: { id: ticket.userId, email: { endsWith: '@example.test' } },
        })) throw new Error('SYNTHETIC_QA_OWNER_REQUIRED');
        if (await tx.orderEvent.findFirst({ where: { orderId: row.id, type: 'PICKUP_CODE_REISSUED_AFTER_SECRET_LOSS' } }))
          throw new Error('ORDER_ALREADY_REISSUED');
        const prior = await tx.pickupCodeReservation.updateMany({
          where: { codeHash: row.pickupCodeHash, orderId: row.id, consumedAt: null },
          data: { orderId: null, consumedAt: new Date() },
        });
        if (prior.count !== 1) throw new Error('ORIGINAL_RESERVATION_MISSING');
        const replacement = await reservePickupCode(tx, secret);
        await tx.pickupCodeReservation.update({ where: { codeHash: replacement.codeHash }, data: { orderId: row.id } });
        await tx.order.update({ where: { id: row.id }, data: {
          pickupCodeHash: replacement.codeHash, pickupCodeEncrypted: replacement.encrypted,
          pickupAttempts: 0, pickupLockedUntil: null,
        }});
        const decoded = decrypt(replacement.encrypted, secret);
        if (!/^\d{5}$/.test(decoded) || !equal(pickupHash(decoded, secret), replacement.codeHash))
          throw new Error('REPLACEMENT_VERIFICATION_FAILED');
        await tx.orderEvent.create({ data: {
          orderId: row.id, actorId: operator.id, type: 'PICKUP_CODE_REISSUED_AFTER_SECRET_LOSS',
          details: { verification: ticket.method, reference: ticket.reference },
        }});
      }
      await tx.session.updateMany({
        where: { revokedAt: null, ...(rehearsal ? { userId: { in: input.tickets.map(ticket => ticket.userId) } } : {}) },
        data: { revokedAt: new Date() },
      });
    }, { isolationLevel: 'Serializable', timeout: 30000 });
    console.log(JSON.stringify({ changed: verified.size, rehearsal }));
  } finally {
    await db.$disconnect();
  }
}

run().catch(error => {
  const code = String(error?.message);
  console.error(/^[A-Z_]{3,60}$/.test(code) ? code : 'RECOVERY_ABORTED');
  process.exitCode = 1;
});
