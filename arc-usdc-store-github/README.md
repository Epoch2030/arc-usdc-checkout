# Arc USDC Store

**Live demo:** https://arc-usdc-store.vercel.app  
**Founder:** [@atayumETH](https://x.com/atayumETH)


A Next.js demo that accepts USDC payments on Arc Testnet through a MetaMask / EIP-6963 browser wallet, verifies each payment onchain in the backend, and automatically delivers a digital product after verification.

> This is a testnet project. Arc Testnet USDC has no real monetary value.

## Architecture

```text
Browser Wallet
   │
   │ Circle App Kit send()
   ▼
Arc Testnet
   │
   │ txHash
   ▼
Next.js /api/orders/verify
   │
   ├─ Did the receipt succeed?
   ├─ Is there a USDC Transfer event?
   ├─ Does from == buyer wallet?
   ├─ Does to == merchant address?
   ├─ Does amount == order price?
   └─ Has this txHash already been used?
         │
         ▼
    delivery code
```

## Security decisions

- The customer's private key never enters the application.
- The backend does not trust the frontend's `success` state.
- Product price and merchant address are determined by the backend.
- Payment is verified through the Arc RPC using the transaction receipt and USDC `Transfer` event.
- The same `txHash` cannot be reused for another order.
- Redis is required in Vercel production for durable replay protection.

## Arc Testnet constants

- Chain ID: `5042002`
- Chain ID hex: `0x4cef52`
- RPC: `https://rpc.testnet.arc.network`
- Explorer: `https://testnet.arcscan.app`
- USDC ERC-20 interface: `0x3600000000000000000000000000000000000000`
- USDC ERC-20 decimals: `6`

## Run locally

Use Node.js 22+.

```bash
npm install
cp .env.example .env.local
```

At minimum, set this value in `.env.local`:

```env
MERCHANT_ADDRESS=0xYOUR_ARC_TESTNET_MERCHANT_ADDRESS
```

Then run:

```bash
npm run dev
```

Open `http://localhost:3000` in your browser.

When Redis is not configured during local development, the app uses process memory. This is only for development convenience. In Vercel production, order creation is intentionally rejected when durable Redis storage is not configured.

## Test USDC

Request Arc Testnet USDC from the Circle Faucet:

https://faucet.circle.com

Fund the MetaMask account that will make the payment, not the merchant account. Arc uses USDC for gas as well, so leave a small additional USDC balance for network fees.

## Deploy to Vercel

### 1. Connect the project to Vercel

You can push the project to GitHub and import it into Vercel, or use the Vercel CLI from the project directory:

```bash
npx vercel
```

### 2. Add the merchant address

In Vercel, go to Project → Settings → Environment Variables and add:

```text
MERCHANT_ADDRESS=0x...
```

Optional:

```text
ARC_RPC_URL=https://rpc.testnet.arc.network
```

### 3. Connect Upstash Redis

Add **Upstash for Redis** from the Vercel Marketplace and connect it to this project. The integration can add the required credentials as environment variables.

The application accepts either:

```text
UPSTASH_REDIS_REST_URL
UPSTASH_REDIS_REST_TOKEN
```

or these legacy Vercel aliases:

```text
KV_REST_API_URL
KV_REST_API_TOKEN
```

You can also add the Marketplace integration with the CLI:

```bash
vc i upstash/upstash-kv
```

### 4. Production deploy

```bash
npx vercel --prod
```

After deployment, check:

```text
https://YOUR-DOMAIN.vercel.app/api/health
```

You should see:

```json
{
  "ok": true,
  "network": "Arc Testnet",
  "chainId": 5042002,
  "merchantConfigured": true,
  "durableStorageConfigured": true
}
```

## Payment test

1. Open the site.
2. Connect MetaMask.
3. Allow the app to switch MetaMask to Arc Testnet.
4. Click `Buy with 1.00 USDC`.
5. App Kit estimates the network fee.
6. Confirm the payment on the review screen.
7. MetaMask signs the transfer.
8. The backend verifies the transaction hash through the Arc RPC.
9. If verification succeeds, the delivery code appears.
10. Open the Arcscan link to inspect the transaction.

## Project structure

```text
app/
  api/
    health/route.ts
    orders/route.ts
    orders/verify/route.ts
  globals.css
  layout.tsx
  page.tsx
components/
  Storefront.tsx
lib/
  arc.ts
  catalog.ts
  order-store.ts
  order-types.ts
.env.example
package.json
```

## Before moving to production

This repository is an Arc **Testnet** demo. Before using real money or moving to mainnet, you should separately address production-grade product delivery, user identity, rate limiting, operational monitoring, compliance, and legal obligations.
