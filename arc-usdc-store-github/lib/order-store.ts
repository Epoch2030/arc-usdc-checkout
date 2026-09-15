import "server-only";

import { Redis } from "@upstash/redis";
import type { StoredOrder } from "@/lib/order-types";

const ORDER_TTL_SECONDS = 60 * 60;
const PAID_ORDER_TTL_SECONDS = 60 * 60 * 24 * 7;
const TX_TTL_SECONDS = 60 * 60 * 24 * 90;

function redisConfig() {
  const url =
    process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL ?? "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN ?? "";

  return url && token ? { url, token } : null;
}

const config = redisConfig();
const redis = config ? new Redis(config) : null;

type MemoryStore = {
  orders: Map<string, StoredOrder>;
  txOwners: Map<string, string>;
};

declare global {
  // eslint-disable-next-line no-var
  var __arcStoreMemory: MemoryStore | undefined;
}

const memory =
  globalThis.__arcStoreMemory ??
  (globalThis.__arcStoreMemory = {
    orders: new Map<string, StoredOrder>(),
    txOwners: new Map<string, string>(),
  });

function requireDurableStoreOnVercel() {
  if (process.env.VERCEL && !redis) {
    throw new Error(
      "Vercel production requires Upstash Redis. Connect an Upstash Redis store to this Vercel project and redeploy.",
    );
  }
}

export async function createOrder(order: StoredOrder) {
  requireDurableStoreOnVercel();

  if (redis) {
    await redis.set(`order:${order.id}`, order, { ex: ORDER_TTL_SECONDS });
    return;
  }

  memory.orders.set(order.id, order);
}

export async function getOrder(orderId: string): Promise<StoredOrder | null> {
  requireDurableStoreOnVercel();

  if (redis) {
    return (await redis.get<StoredOrder>(`order:${orderId}`)) ?? null;
  }

  return memory.orders.get(orderId) ?? null;
}

export async function savePaidOrder(order: StoredOrder) {
  requireDurableStoreOnVercel();

  if (redis) {
    await redis.set(`order:${order.id}`, order, { ex: PAID_ORDER_TTL_SECONDS });
    return;
  }

  memory.orders.set(order.id, order);
}

export async function claimTransaction(
  txHash: string,
  orderId: string,
): Promise<"claimed" | "same-order" | "used-by-other-order"> {
  requireDurableStoreOnVercel();
  const key = `used-tx:${txHash.toLowerCase()}`;

  if (redis) {
    const result = await redis.set(key, orderId, { nx: true, ex: TX_TTL_SECONDS });
    if (result === "OK") return "claimed";

    const owner = await redis.get<string>(key);
    return owner === orderId ? "same-order" : "used-by-other-order";
  }

  const owner = memory.txOwners.get(key);
  if (!owner) {
    memory.txOwners.set(key, orderId);
    return "claimed";
  }

  return owner === orderId ? "same-order" : "used-by-other-order";
}
