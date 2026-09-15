export const PRODUCTS = [
  {
    id: "arc-builder-pack",
    name: "Arc Builder Pack",
    eyebrow: "DIGITAL PRODUCT",
    price: "1.00",
    currency: "USDC" as const,
    description:
      "A compact developer pack for testing payment flows on Arc.",
    features: [
      "Arc Testnet payment receipt",
      "Single-use delivery code",
      "Onchain backend verification",
    ],
  },
] as const;

export type ProductId = (typeof PRODUCTS)[number]["id"];

export function getProduct(productId: string) {
  return PRODUCTS.find((product) => product.id === productId);
}
