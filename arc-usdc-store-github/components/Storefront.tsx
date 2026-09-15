"use client";

import { useMemo, useRef, useState } from "react";
import { AppKit } from "@circle-fin/app-kit";
import type { SendParams } from "@circle-fin/app-kit";
import { createViemAdapterFromProvider } from "@circle-fin/adapter-viem-v2";
import type { EIP1193Provider } from "viem";

import {
  ARC_CHAIN_HEX,
  ARC_CHAIN_ID,
  ARC_EXPLORER_URL,
  ARC_RPC_URL,
} from "@/lib/arc";
import { PRODUCTS } from "@/lib/catalog";

const kit = new AppKit();
const product = PRODUCTS[0];

type WalletChoice = {
  info: {
    uuid: string;
    name: string;
    icon: string;
    rdns: string;
  };
  provider: EIP1193Provider;
};

type PreparedOrder = {
  orderId: string;
  productId: string;
  productName: string;
  amount: string;
  currency: "USDC";
  buyerAddress: `0x${string}`;
  merchantAddress: `0x${string}`;
  expiresInSeconds: number;
};

type Delivery = {
  title: string;
  code: string;
  message: string;
};

type VerifyResponse = {
  ok: boolean;
  orderId: string;
  txHash: string;
  explorerUrl: string;
  delivery: Delivery;
};

type Step =
  | "idle"
  | "connecting"
  | "estimating"
  | "review"
  | "sending"
  | "verifying"
  | "success"
  | "error";

function shortAddress(address?: string) {
  if (!address) return "";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

function friendlyError(error: unknown) {
  if (typeof error === "object" && error && "code" in error) {
    const code = (error as { code?: number }).code;
    if (code === 4001) return "The transaction was cancelled in the wallet.";
  }

  if (error instanceof Error) {
    if (/user rejected|rejected the request/i.test(error.message)) {
      return "The transaction was cancelled in the wallet.";
    }
    return error.message;
  }

  return "An unexpected error occurred.";
}

function extractFee(estimate: unknown) {
  const data = estimate as {
    fee?: { amount?: string; token?: string };
    fees?: Array<{ amount?: string; token?: string }>;
    estimatedFee?: { amount?: string; token?: string };
    gasFee?: { amount?: string; token?: string };
  };

  const fee =
    data?.fee ?? data?.fees?.[0] ?? data?.estimatedFee ?? data?.gasFee ?? null;

  if (!fee?.amount) return null;
  return `${fee.amount} ${fee.token ?? "USDC"}`;
}

async function discoverWallets(): Promise<WalletChoice[]> {
  const found = new Map<string, WalletChoice>();

  const listener = (event: Event) => {
    const detail = (event as CustomEvent<WalletChoice>).detail;
    if (detail?.info?.uuid && detail.provider) {
      found.set(detail.info.uuid, detail);
    }
  };

  window.addEventListener("eip6963:announceProvider", listener);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  await new Promise((resolve) => setTimeout(resolve, 300));
  window.removeEventListener("eip6963:announceProvider", listener);

  const injected = (window as Window & { ethereum?: EIP1193Provider }).ethereum;
  if (found.size === 0 && injected) {
    found.set("injected-wallet", {
      info: {
        uuid: "injected-wallet",
        name: "Browser Wallet",
        icon: "",
        rdns: "injected",
      },
      provider: injected,
    });
  }

  return [...found.values()];
}

async function ensureArcNetwork(provider: EIP1193Provider) {
  const current = await provider.request({ method: "eth_chainId" });
  if (typeof current === "string" && Number.parseInt(current, 16) === ARC_CHAIN_ID) {
    return;
  }

  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: ARC_CHAIN_HEX }],
    });
  } catch {
    // Some wallets need the network added first. Fall through to EIP-3085.
  }

  const afterSwitch = await provider.request({ method: "eth_chainId" });
  if (
    typeof afterSwitch === "string" &&
    Number.parseInt(afterSwitch, 16) === ARC_CHAIN_ID
  ) {
    return;
  }

  await provider.request({
    method: "wallet_addEthereumChain",
    params: [
      {
        chainId: ARC_CHAIN_HEX,
        chainName: "Arc Testnet",
        nativeCurrency: {
          name: "USDC",
          symbol: "USDC",
          decimals: 18,
        },
        rpcUrls: [ARC_RPC_URL],
        blockExplorerUrls: [ARC_EXPLORER_URL],
      },
    ],
  });

  const finalChain = await provider.request({ method: "eth_chainId" });
  if (
    typeof finalChain !== "string" ||
    Number.parseInt(finalChain, 16) !== ARC_CHAIN_ID
  ) {
    throw new Error("The wallet could not be switched to Arc Testnet.");
  }
}

export default function Storefront() {
  const providerRef = useRef<EIP1193Provider | null>(null);

  const [step, setStep] = useState<Step>("idle");
  const [walletName, setWalletName] = useState<string>("");
  const [address, setAddress] = useState<`0x${string}` | null>(null);
  const [order, setOrder] = useState<PreparedOrder | null>(null);
  const [estimatedFee, setEstimatedFee] = useState<string | null>(null);
  const [txHash, setTxHash] = useState<string | null>(null);
  const [delivery, setDelivery] = useState<Delivery | null>(null);
  const [error, setError] = useState<string | null>(null);

  const busy = useMemo(
    () => ["connecting", "estimating", "sending", "verifying"].includes(step),
    [step],
  );

  async function connectWallet() {
    setError(null);
    setStep("connecting");

    try {
      const wallets = await discoverWallets();
      const selected =
        wallets.find((wallet) => wallet.info.rdns === "io.metamask") ?? wallets[0];

      if (!selected) {
        throw new Error("MetaMask or a compatible EVM wallet was not found in this browser.");
      }

      const requested = await selected.provider.request({
        method: "eth_requestAccounts",
      });

      if (!Array.isArray(requested) || typeof requested[0] !== "string") {
        throw new Error("Could not get the account address from the wallet.");
      }

      await ensureArcNetwork(selected.provider);

      providerRef.current = selected.provider;
      setWalletName(selected.info.name);
      setAddress(requested[0] as `0x${string}`);
      setStep("idle");
      return {
        provider: selected.provider,
        address: requested[0] as `0x${string}`,
      };
    } catch (cause) {
      const message = friendlyError(cause);
      setError(message);
      setStep("error");
      throw cause;
    }
  }

  async function prepareCheckout() {
    setError(null);
    setDelivery(null);
    setTxHash(null);

    try {
      let provider = providerRef.current;
      let buyerAddress = address;

      if (!provider || !buyerAddress) {
        const connected = await connectWallet();
        provider = connected.provider;
        buyerAddress = connected.address;
      }

      setStep("estimating");
      await ensureArcNetwork(provider);

      const orderResponse = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          productId: product.id,
          buyerAddress,
        }),
      });

      const orderBody = (await orderResponse.json()) as PreparedOrder & {
        error?: string;
      };
      if (!orderResponse.ok) {
        throw new Error(orderBody.error || "Could not create the order.");
      }

      const adapter = await createViemAdapterFromProvider({ provider });
      const params: SendParams = {
        from: { adapter, chain: "Arc_Testnet" },
        to: orderBody.merchantAddress,
        amount: orderBody.amount,
        token: "USDC",
      };

      const estimate = await kit.estimateSend(params);

      setOrder(orderBody);
      setEstimatedFee(extractFee(estimate));
      setStep("review");
    } catch (cause) {
      setError(friendlyError(cause));
      setStep("error");
    }
  }

  async function verifyPayment(orderToVerify: PreparedOrder, hash: string) {
    setStep("verifying");

    const response = await fetch("/api/orders/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderId: orderToVerify.orderId,
        txHash: hash,
      }),
    });

    const body = (await response.json()) as VerifyResponse & { error?: string };
    if (!response.ok) {
      throw new Error(body.error || "Payment could not be verified.");
    }

    setDelivery(body.delivery);
    setTxHash(body.txHash);
    setStep("success");
  }

  async function pay() {
    if (!order || !providerRef.current) return;

    setError(null);
    setStep("sending");

    try {
      await ensureArcNetwork(providerRef.current);
      const adapter = await createViemAdapterFromProvider({
        provider: providerRef.current,
      });

      const params: SendParams = {
        from: { adapter, chain: "Arc_Testnet" },
        to: order.merchantAddress,
        amount: order.amount,
        token: "USDC",
      };

      const result = await kit.send(params);
      const hash = (result as { txHash?: string; hash?: string }).txHash ??
        (result as { hash?: string }).hash;

      if (!hash || !/^0x[0-9a-fA-F]{64}$/.test(hash)) {
        throw new Error("The payment was sent, but a valid transaction hash was not returned.");
      }

      setTxHash(hash);
      await verifyPayment(order, hash);
    } catch (cause) {
      setError(friendlyError(cause));
      setStep("error");
    }
  }

  async function retryVerification() {
    if (!order || !txHash) return;
    setError(null);
    try {
      await verifyPayment(order, txHash);
    } catch (cause) {
      setError(friendlyError(cause));
      setStep("error");
    }
  }

  function resetCheckout() {
    setOrder(null);
    setEstimatedFee(null);
    setTxHash(null);
    setDelivery(null);
    setError(null);
    setStep("idle");
  }

  return (
    <main className="shell">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Arc Store home">
          <span className="brandMark">A</span>
          <span>
            ARC <b>STORE</b>
          </span>
        </a>

        <div className="headerActions">
          <a
            className="founderBadge"
            href="https://x.com/atayumETH"
            target="_blank"
            rel="noreferrer"
          >
            <span>FOUNDER</span>
            <b>@atayumETH ↗</b>
          </a>

          <span className="networkBadge">
            <span className="statusDot" /> Arc Testnet
          </span>
          <button
            className="walletButton"
            onClick={() => void connectWallet()}
            disabled={busy}
          >
            {address ? shortAddress(address) : step === "connecting" ? "Connecting…" : "Connect wallet"}
          </button>
        </div>
      </header>

      <section className="hero" id="top">
        <div className="heroCopy">
          <span className="kicker">USDC CHECKOUT / ARC TESTNET</span>
          <h1>
            Pay with stablecoins,
            <br />
            <span>verified onchain.</span>
          </h1>
          <p>
            Make a 1 USDC test payment with MetaMask. After the backend verifies the payment on Arc, the digital product is delivered automatically.
          </p>

          <div className="trustRow">
            <span>✓ No private key</span>
            <span>✓ Backend verification</span>
            <span>✓ Tx replay protection</span>
          </div>
        </div>

        <aside className="networkCard">
          <span className="tinyLabel">NETWORK</span>
          <strong>Arc Testnet</strong>
          <dl>
            <div>
              <dt>Chain ID</dt>
              <dd>{ARC_CHAIN_ID}</dd>
            </div>
            <div>
              <dt>Gas</dt>
              <dd>USDC</dd>
            </div>
            <div>
              <dt>Settlement</dt>
              <dd>Onchain</dd>
            </div>
          </dl>
        </aside>
      </section>

      <section className="commerceGrid">
        <article className="productCard">
          <div className="productVisual" aria-hidden="true">
            <div className="orb orbOne" />
            <div className="orb orbTwo" />
            <div className="visualChip">ARC / 01</div>
            <div className="visualTitle">BUILD<br />PACK</div>
          </div>

          <div className="productInfo">
            <span className="tinyLabel">{product.eyebrow}</span>
            <h2>{product.name}</h2>
            <p>{product.description}</p>

            <ul>
              {product.features.map((feature) => (
                <li key={feature}>{feature}</li>
              ))}
            </ul>
          </div>
        </article>

        <aside className="checkoutCard">
          <div className="checkoutHeader">
            <span className="tinyLabel">CHECKOUT</span>
            <span className="secureLabel">● LIVE VERIFY</span>
          </div>

          <div className="priceBlock">
            <span>Total</span>
            <div>
              <strong>{product.price}</strong>
              <b>USDC</b>
            </div>
          </div>

          {step === "review" && order ? (
            <div className="reviewPanel">
              <div className="reviewRow">
                <span>Product</span>
                <b>{order.productName}</b>
              </div>
              <div className="reviewRow">
                <span>Amount</span>
                <b>{order.amount} USDC</b>
              </div>
              <div className="reviewRow">
                <span>Estimated network fee</span>
                <b>{estimatedFee ?? "Shown in wallet"}</b>
              </div>
              <div className="reviewRow addressRow">
                <span>Recipient</span>
                <b title={order.merchantAddress}>{shortAddress(order.merchantAddress)}</b>
              </div>

              <button className="primaryButton" onClick={() => void pay()}>
                Confirm payment in MetaMask
              </button>
              <button className="textButton" onClick={resetCheckout}>
                Cancel
              </button>
            </div>
          ) : step === "success" && delivery ? (
            <div className="successPanel">
              <div className="successIcon">✓</div>
              <span className="tinyLabel">PAYMENT VERIFIED</span>
              <h3>Product delivered.</h3>
              <p>{delivery.message}</p>
              <div className="deliveryBox">
                <span>Delivery code</span>
                <code>{delivery.code}</code>
              </div>
              {txHash ? (
                <a
                  className="explorerLink"
                  href={`${ARC_EXPLORER_URL}/tx/${txHash}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  View transaction on Arcscan ↗
                </a>
              ) : null}
              <button className="secondaryButton" onClick={resetCheckout}>
                New order
              </button>
            </div>
          ) : (
            <>
              <div className="checkoutMeta">
                <div>
                  <span>Wallet</span>
                  <b>{address ? `${walletName || "Wallet"} · ${shortAddress(address)}` : "Not connected"}</b>
                </div>
                <div>
                  <span>Network</span>
                  <b>Arc Testnet</b>
                </div>
              </div>

              <button
                className="primaryButton"
                onClick={() => void prepareCheckout()}
                disabled={busy}
              >
                {step === "connecting"
                  ? "Connecting wallet…"
                  : step === "estimating"
                    ? "Estimating fee…"
                    : step === "sending"
                      ? "Waiting for wallet approval…"
                      : step === "verifying"
                        ? "Verifying onchain…"
                        : "Buy with 1.00 USDC"}
              </button>

              <p className="finePrint">
                This demo is for Arc Testnet only. Testnet USDC has no real monetary value.
              </p>
            </>
          )}

          {error ? (
            <div className="errorBox" role="alert">
              <strong>Transaction failed</strong>
              <p>{error}</p>
              {txHash && order ? (
                <button className="retryButton" onClick={() => void retryVerification()}>
                  Verify payment again
                </button>
              ) : (
                <button className="retryButton" onClick={resetCheckout}>
                  Try again
                </button>
              )}
            </div>
          ) : null}
        </aside>
      </section>

      <section className="howItWorks">
        <div className="sectionIntro">
          <span className="tinyLabel">HOW IT WORKS</span>
          <h2>Trust the chain, not the frontend.</h2>
        </div>

        <div className="stepsGrid">
          <div className="stepCard">
            <span>01</span>
            <h3>Wallet signs</h3>
            <p>The user signs the Arc Testnet USDC transfer in their own browser wallet.</p>
          </div>
          <div className="stepCard">
            <span>02</span>
            <h3>Backend verifies</h3>
            <p>The server checks the transaction hash, sender, recipient, and exact amount through Arc RPC.</p>
          </div>
          <div className="stepCard">
            <span>03</span>
            <h3>Product is delivered</h3>
            <p>The same transaction hash cannot be reused; once verification passes, a delivery code is generated.</p>
          </div>
        </div>
      </section>

      <footer>
        <span>
          ARC STORE / TESTNET DEMO · FOUNDER{" "}
          <a
            href="https://x.com/atayumETH"
            target="_blank"
            rel="noreferrer"
          >
            @atayumETH ↗
          </a>
        </span>
        <a href="https://faucet.circle.com" target="_blank" rel="noreferrer">
          Get test USDC ↗
        </a>
      </footer>
    </main>
  );
}
