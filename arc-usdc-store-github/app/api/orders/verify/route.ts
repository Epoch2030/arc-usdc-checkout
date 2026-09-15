import { createHash } from "node:crypto";
import {
  createPublicClient,
  getAddress,
  http,
  isAddressEqual,
  parseAbiItem,
  parseEventLogs,
  parseUnits,
  type Address,
  type Hex,
} from "viem";
import { NextResponse } from "next/server";

import {
  ARC_CHAIN_ID,
  ARC_EXPLORER_URL,
  ARC_RPC_URL,
  USDC_ADDRESS,
  USDC_DECIMALS,
  arcTestnet,
} from "@/lib/arc";
import {
  claimTransaction,
  getOrder,
  savePaidOrder,
} from "@/lib/order-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const transferEvent = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)",
);

function deliveryCode(orderId: string, txHash: string) {
  const digest = createHash("sha256")
    .update(`${orderId}:${txHash}`)
    .digest("hex")
    .slice(0, 16)
    .toUpperCase();

  return `ARC-${digest.slice(0, 8)}-${digest.slice(8)}`;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      orderId?: string;
      txHash?: string;
    };

    if (!body.orderId || !body.txHash || !/^0x[0-9a-fA-F]{64}$/.test(body.txHash)) {
      return NextResponse.json(
        { error: "A valid orderId and txHash are required." },
        { status: 400 },
      );
    }

    const order = await getOrder(body.orderId);
    if (!order) {
      return NextResponse.json(
        { error: "The order was not found or has expired." },
        { status: 404 },
      );
    }

    if (order.status === "paid") {
      if (order.txHash?.toLowerCase() !== body.txHash.toLowerCase()) {
        return NextResponse.json(
          { error: "This order has already been paid with a different transaction." },
          { status: 409 },
        );
      }

      return NextResponse.json({
        ok: true,
        orderId: order.id,
        txHash: order.txHash,
        explorerUrl: `${ARC_EXPLORER_URL}/tx/${order.txHash}`,
        delivery: {
          title: order.productName,
          code: order.deliveryCode,
          message: "Payment verified onchain. The digital product has been delivered.",
        },
      });
    }

    const client = createPublicClient({
      chain: arcTestnet,
      transport: http(process.env.ARC_RPC_URL || ARC_RPC_URL),
    });

    const chainId = await client.getChainId();
    if (chainId !== ARC_CHAIN_ID) {
      return NextResponse.json(
        { error: `RPC is connected to the wrong network. Expected chainId: ${ARC_CHAIN_ID}.` },
        { status: 502 },
      );
    }

    let receipt;
    try {
      receipt = await client.getTransactionReceipt({ hash: body.txHash as Hex });
    } catch {
      return NextResponse.json(
        { error: "The transaction has not been found on Arc Testnet yet. Try again in a few seconds." },
        { status: 409 },
      );
    }

    if (receipt.status !== "success") {
      return NextResponse.json(
        { error: "The transaction failed onchain." },
        { status: 422 },
      );
    }

    const expectedAmount = parseUnits(order.amount, USDC_DECIMALS);
    const expectedBuyer = getAddress(order.buyerAddress) as Address;
    const expectedMerchant = getAddress(order.merchantAddress) as Address;

    const usdcLogs = receipt.logs.filter((log) =>
      isAddressEqual(log.address, USDC_ADDRESS),
    );

    const transfers = parseEventLogs({
      abi: [transferEvent],
      eventName: "Transfer",
      logs: usdcLogs,
      strict: false,
    });

    const matchedTransfer = transfers.find((log) => {
      const args = log.args as {
        from?: Address;
        to?: Address;
        value?: bigint;
      };

      return Boolean(
        args.from &&
          args.to &&
          args.value !== undefined &&
          isAddressEqual(args.from, expectedBuyer) &&
          isAddressEqual(args.to, expectedMerchant) &&
          args.value === expectedAmount,
      );
    });

    if (!matchedTransfer) {
      return NextResponse.json(
        {
          error:
            "Payment verification failed: the sender, recipient, or USDC amount does not match the order.",
        },
        { status: 422 },
      );
    }

    const claim = await claimTransaction(body.txHash, order.id);
    if (claim === "used-by-other-order") {
      return NextResponse.json(
        { error: "This transaction hash has already been used for another order." },
        { status: 409 },
      );
    }

    const paidOrder = {
      ...order,
      status: "paid" as const,
      txHash: body.txHash as Hex,
      paidAt: new Date().toISOString(),
      deliveryCode: deliveryCode(order.id, body.txHash),
    };

    await savePaidOrder(paidOrder);

    return NextResponse.json({
      ok: true,
      orderId: paidOrder.id,
      txHash: paidOrder.txHash,
      explorerUrl: `${ARC_EXPLORER_URL}/tx/${paidOrder.txHash}`,
      delivery: {
        title: paidOrder.productName,
        code: paidOrder.deliveryCode,
        message: "Payment verified onchain. The digital product has been delivered.",
      },
    });
  } catch (error) {
    console.error("verify-order", error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Payment could not be verified.",
      },
      { status: 500 },
    );
  }
}
