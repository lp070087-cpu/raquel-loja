import { z } from 'zod';
import { ApiError } from './domain.js';
import type { Prisma } from '@prisma/client';
const amount = z.number().int().min(0).max(10000000);
export const rules = z
  .object({
    pickup: z.boolean(),
    delivery: z.boolean(),
    zone: z.string().trim().max(8),
    fee: amount,
    operational: z.boolean(),
    enabled: z.boolean(),
    rate: z.number().min(0).max(100).multipleOf(0.01),
    minimum: amount,
    threshold: amount.min(1),
    percent: z.boolean(),
    value: amount.min(1),
    days: amount.max(3650),
    useMinimum: amount,
    cap: amount,
    combine: z.boolean(),
    earnDiscounted: z.boolean(),
  })
  .strict()
  .refine((r) => !r.delivery || (r.operational && /^\d{5,8}$/.test(r.zone)))
  .refine((r) => !r.percent || r.value <= 100);
export async function policy(db: Prisma.TransactionClient) {
  const row = await db.storeSetting.findUnique({ where: { key: 'operations' } });
  return rules.parse(
    row
      ? JSON.parse(row.value)
      : {
          pickup: true,
          delivery: false,
          zone: '',
          fee: 0,
          operational: false,
          enabled: false,
          rate: 1,
          minimum: 0,
          threshold: 500,
          percent: false,
          value: 2500,
          days: 0,
          useMinimum: 0,
          cap: 0,
          combine: false,
          earnDiscounted: false,
        },
  );
}
// Match spends against the oldest unexpired credits, preserving refund debt.
export async function balance(db: Prisma.TransactionClient, userId: string) {
  const history = await db.points.findMany({ where: { userId }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });
  const reversed = new Set(history.filter((x) => x.kind.startsWith('undo-')).map((x) => x.orderId));
  const lots: { n: number; end: number }[] = [];
  let debt = 0,
    head = 0;
  for (const x of history) {
    // Recompute as if a reversed order never contributed. A spend already made
    // against a refunded credit becomes debt even if the original lot expired.
    if (reversed.has(x.orderId)) continue;
    if (x.amount > 0) lots.push({ n: x.amount, end: x.expiresAt?.getTime() ?? Infinity });
    else debt -= x.amount;
    while (debt && head < lots.length) {
      const l = lots[head];
      if (l.end <= +x.createdAt || !l.n) {
        head++;
        continue;
      }
      const used = Math.min(l.n, debt);
      debt -= used;
      l.n -= used;
    }
  }
  return { history, balance: lots.reduce((n, x) => n + (x.end > Date.now() ? x.n : 0), -debt) };
}
export async function quote(
  tx: Prisma.TransactionClient,
  input: any,
  userId: string | null,
  subtotal: number,
  coupon: number,
) {
  const r = await policy(tx),
    delivery = input.fulfillmentType === 'DELIVERY';
  if (delivery ? !r.delivery || !input.destination?.zip.startsWith(r.zone) : !r.pickup)
    throw new ApiError(422, 'SHIPPING_UNAVAILABLE', 'Modalidade indisponível para este pedido. Confira o CEP.');
  let rewardDiscount = 0;
  if (input.redeem) {
    if (
      !r.enabled ||
      !userId ||
      subtotal < r.useMinimum ||
      (input.couponCode && !r.combine) ||
      (await balance(tx, userId)).balance < r.threshold
    )
      throw new ApiError(422, 'POINTS', 'Resgate indisponível.');
    rewardDiscount = Math.min(
      subtotal - coupon,
      r.cap || subtotal,
      r.percent ? Math.floor(((subtotal - coupon) * r.value) / 100) : r.value,
    );
    if (!rewardDiscount) throw new ApiError(422, 'POINTS', 'Não há desconto disponível.');
  }
  const net = subtotal - coupon - rewardDiscount;
  return {
    rewardDiscount,
    redeemedPoints: rewardDiscount ? r.threshold : 0,
    rewardDays: r.days,
    rewardPoints:
      userId && r.enabled && net >= r.minimum && (r.earnDiscounted || net === subtotal)
        ? Math.floor((net * Math.round(r.rate * 100)) / 10000)
        : 0,
    shippingCents: delivery ? r.fee : 0,
    addressSnapshot: delivery ? input.destination : undefined,
  };
}
