import { NextResponse } from "next/server";
import { ARC_CHAIN_ID } from "@/lib/arc";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json({
    ok: true,
    network: "Arc Testnet",
    chainId: ARC_CHAIN_ID,
    merchantConfigured: Boolean(process.env.MERCHANT_ADDRESS),
    durableStorageConfigured: Boolean(
      (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) ||
        (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN),
    ),
  });
}
