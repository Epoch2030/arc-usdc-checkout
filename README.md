# Arc USDC Checkout

![Next.js](https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![viem](https://img.shields.io/badge/viem-1E1E20)
![Circle App Kit](https://img.shields.io/badge/Circle-App%20Kit-00D395)
![Arc Testnet](https://img.shields.io/badge/network-Arc%20Testnet-6E40C9)

**A storefront that takes USDC payments on Arc Testnet, verifies every payment onchain in the backend and delivers the product automatically.**

🔗 **Live demo:** [arc-usdc-store.vercel.app](https://arc-usdc-store.vercel.app)

> Testnet project. Arc Testnet USDC has no real monetary value.

## Highlights

- **Wallet checkout**: pay with MetaMask (or any EIP-6963 wallet) through Circle App Kit, with an automatic switch to Arc Testnet
- **Onchain verification**: the backend never trusts the frontend's "success". It checks the transaction receipt and the USDC `Transfer` event: correct sender, correct merchant, exact amount
- **Replay protection**: a transaction hash can be used for only one order, stored durably in Upstash Redis
- **Server-side pricing**: product price and merchant address come from the backend, not the browser
- **Automatic delivery**: a delivery code appears as soon as the payment is verified, with a link to the transaction on Arcscan
- **Health endpoint**: `/api/health` reports network, merchant and storage configuration

## How a payment is verified

```text
Browser wallet ──send()──▶ Arc Testnet ──txHash──▶ /api/orders/verify
                                                     ├─ receipt succeeded?
                                                     ├─ USDC Transfer event present?
                                                     ├─ from == buyer, to == merchant?
                                                     ├─ amount == order price?
                                                     └─ txHash not used before?
                                                              ▼
                                                        delivery code
```

## Repository layout

The application lives in [`arc-usdc-store-github/`](arc-usdc-store-github/). Its [README](arc-usdc-store-github/README.md) covers local setup, test USDC from the Circle faucet, Vercel + Upstash deployment and a step-by-step payment test. Pre-launch checks are in [`DEPLOY_CHECKLIST.md`](arc-usdc-store-github/DEPLOY_CHECKLIST.md).

## Quick start

```bash
cd arc-usdc-store-github
npm install
echo "MERCHANT_ADDRESS=0xYOUR_ARC_TESTNET_ADDRESS" > .env.local
npm run dev   # http://localhost:3000
```

Requires Node.js 22+.
