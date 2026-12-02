export const ORDER_STATUSES = ["ORDER_RECEIVED", "IN_PROGRESS", "READY_FOR_PICKUP", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const STATUS_LABELS: Record<OrderStatus, string> = {
  ORDER_RECEIVED: "Order Received",
  IN_PROGRESS: "In Progress",
  READY_FOR_PICKUP: "Ready for Pickup",
  OUT_FOR_DELIVERY: "Out for Delivery",
  DELIVERED: "Delivered",
};

export const STATUS_STYLES: Record<OrderStatus, string> = {
  ORDER_RECEIVED: "bg-gray-100 text-gray-800",
  IN_PROGRESS: "bg-amber-100 text-amber-800",
  READY_FOR_PICKUP: "bg-blue-100 text-blue-800",
  OUT_FOR_DELIVERY: "bg-purple-100 text-purple-800",
  DELIVERED: "bg-green-100 text-green-800",
};

export const isOrderStatus = (v: unknown): v is OrderStatus =>
  typeof v === "string" && (ORDER_STATUSES as readonly string[]).includes(v);

export const statusLabel = (v: string) => (isOrderStatus(v) ? STATUS_LABELS[v] : v);

/**
 * The statuses an order can be set to. "Out for Delivery" only makes sense when the customer asked for home delivery, so it is
 * left out otherwise (unless the order is already in that status, so a status never disappears from under its own bill).
 */
export function orderStatusOptions(deliveryRequested: boolean | undefined, current?: string): OrderStatus[] {
  return ORDER_STATUSES.filter((s) => s !== "OUT_FOR_DELIVERY" || !!deliveryRequested || current === "OUT_FOR_DELIVERY");
}
