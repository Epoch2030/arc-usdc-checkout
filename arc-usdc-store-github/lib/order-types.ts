export type OrderStatus = "pending" | "paid";

export type StoredOrder = {
  id: string;
  productId: string;
  productName: string;
  amount: string;
  currency: "USDC";
  buyerAddress: `0x${string}`;
  merchantAddress: `0x${string}`;
  status: OrderStatus;
  createdAt: string;
  paidAt?: string;
  txHash?: `0x${string}`;
  deliveryCode?: string;
};
