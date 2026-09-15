import { randomUUID } from "node:crypto";
import { getAddress, isAddress } from "viem";
import { NextResponse } from "next/server";

import { getProduct } from "@/lib/catalog";
import { createOrder } from "@/lib/order-store";
import type { StoredOrder } from "@/lib/order-types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      productId?: string;
      buyerAddress?: string;
    };

    const product = body.productId ? getProduct(body.productId) : undefined;
    if (!product) {
      return NextResponse.json({ error: "Invalid product." }, { status: 400 });
    }

    if (!body.buyerAddress || !isAddress(body.buyerAddress)) {
      return NextResponse.json(
        { error: "A valid wallet address is required." },
        { status: 400 },
      );
    }

    const merchantAddress = process.env.MERCHANT_ADDRESS;
    if (!merchantAddress || !isAddress(merchantAddress)) {
      return NextResponse.json(
        { error: "MERCHANT_ADDRESS is not configured on the server." },
        { status: 500 },
      );
    }

    const order: StoredOrder = {
      id: randomUUID(),
      productId: product.id,
      productName: product.name,
      amount: product.price,
      currency: product.currency,
      buyerAddress: getAddress(body.buyerAddress),
      merchantAddress: getAddress(merchantAddress),
      status: "pending",
      createdAt: new Date().toISOString(),
    };

    await createOrder(order);

    return NextResponse.json({
      orderId: order.id,
      productId: order.productId,
      productName: order.productName,
      amount: order.amount,
      currency: order.currency,
      buyerAddress: order.buyerAddress,
      merchantAddress: order.merchantAddress,
      expiresInSeconds: 3600,
    });
  } catch (error) {
    console.error("create-order", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Could not create the order.",
      },
      { status: 500 },
    );
  }
}
