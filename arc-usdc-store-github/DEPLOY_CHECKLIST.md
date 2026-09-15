# Vercel Launch Checklist

- [ ] `MERCHANT_ADDRESS` is set to the Arc Testnet merchant wallet
- [ ] Upstash Redis is connected to the Vercel project
- [ ] `/api/health` shows `merchantConfigured: true`
- [ ] `/api/health` shows `durableStorageConfigured: true`
- [ ] The MetaMask account used for payment has testnet USDC
- [ ] MetaMask is connected to Arc Testnet chain ID `5042002`
- [ ] A 1 USDC test payment completes successfully
- [ ] Arcscan shows the correct amount sent to the merchant address
- [ ] The same txHash is rejected for a second order
