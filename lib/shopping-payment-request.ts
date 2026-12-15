import { estimateShoppingDelivery } from "./shopping-delivery";
import { loadShoppingState, saveShoppingState } from "./shopping-storage";
import type { ShoppingAddressSnapshot, ShoppingMode, ShoppingOrder, ShoppingShippingEvent, ShoppingState } from "./shopping-types";

export type ShoppingPaymentStatus =
  | "paid_by_user"
  | "payment_requested"
  | "paid_by_character"
  | "payment_declined"
  | "payment_canceled";

export type ShoppingPaymentRequestItem = {
  title: string;
  detail: string;
  priceLabel: string;
  quantityLabel: string;
};

type PaymentRequestOrderItem = Pick<ShoppingOrder["items"][number], "title" | "subtitle" | "detail" | "priceLabel" | "quantityLabel">;

function cleanPaymentSegment(value: unknown): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .replace(/[\]\r\n]/g, " ")
    .replace(/[;/]/g, " ")
    .trim();
}

function cleanPaymentItemsText(value: unknown): string {
  return String(value ?? "")
    .replace(/\s+/g, " ")
    .replace(/[\]\r\n]/g, " ")
    .trim();
}

function parseShoppingQuantity(label?: string): number {
  const match = String(label ?? "").match(/\d+/);
  if (!match) return 1;
  const quantity = Number(match[0]);
  return Number.isFinite(quantity) && quantity > 0 ? Math.round(quantity) : 1;
}

export function buildShoppingShippingTimeline(
  orderId: string,
  orderedAt: Date,
  settings: ShoppingState["settings"],
  options?: {
    mode?: ShoppingMode;
    mallRegionId?: string;
    address?: ShoppingAddressSnapshot;
  },
): ShoppingShippingEvent[] {
  return estimateShoppingDelivery({
    orderId,
    orderedAt,
    settings,
    mode: options?.mode,
    mallRegionId: options?.mallRegionId,
    address: options?.address,
  }).timeline;
}

export function createShoppingPaymentRequestId(): string {
  return `pay_req_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

export function buildShoppingPaymentRequestItems(items: PaymentRequestOrderItem[]): ShoppingPaymentRequestItem[] {
  return items.map(item => ({
    title: cleanPaymentSegment(item.title) || "商品",
    detail: cleanPaymentSegment(item.detail || item.subtitle || item.title) || "商品详情",
    priceLabel: cleanPaymentSegment(item.priceLabel) || "¥0",
    quantityLabel: `x${parseShoppingQuantity(item.quantityLabel)}`,
  }));
}

export function formatShoppingPaymentRequestItems(items: ShoppingPaymentRequestItem[]): string {
  return items
    .map(item => [
      cleanPaymentSegment(item.title) || "商品",
      cleanPaymentSegment(item.detail) || "商品详情",
      cleanPaymentSegment(item.priceLabel) || "¥0",
      cleanPaymentSegment(item.quantityLabel) || "x1",
    ].join("/"))
    .join("; ");
}

export function formatShoppingPaymentAmountForHistory(amount: unknown, fallback?: string): string {
  const numeric = typeof amount === "number" ? amount : Number(amount);
  if (Number.isFinite(numeric)) return numeric.toFixed(2);
  return cleanPaymentSegment(fallback) || "0.00";
}

export function formatShoppingPaymentRequestHistory(input: {
  amount?: number;
  amountLabel?: string;
  items?: ShoppingPaymentRequestItem[];
  itemsText?: string;
  note?: string;
}): string {
  const amount = formatShoppingPaymentAmountForHistory(input.amount, input.amountLabel);
  const itemsText = input.items && input.items.length > 0
    ? formatShoppingPaymentRequestItems(input.items)
    : cleanPaymentItemsText(input.itemsText) || "商品";
  const notePart = input.note?.trim() ? `（留言：${cleanPaymentItemsText(input.note)}）` : "";
  return `[代付请求:${amount}:${itemsText}]${notePart}`;
}

export function settleShoppingPaymentRequest(input: {
  orderId?: string;
  requestId?: string;
  accepted: boolean;
  payerCharacterId?: string;
  payerCharacterName?: string;
}): ShoppingOrder | null {
  if (!input.orderId && !input.requestId) return null;
  const state = loadShoppingState();
  let updatedOrder: ShoppingOrder | null = null;
  const now = new Date();
  const nextOrders = state.orders.map(order => {
    const matches = (input.orderId && order.id === input.orderId)
      || (input.requestId && order.paymentRequestId === input.requestId);
    if (!matches) return order;

    if (input.accepted) {
      const estimate = estimateShoppingDelivery({
        orderId: order.id,
        orderedAt: now,
        settings: state.settings,
        mode: order.mode,
        mallRegionId: order.regionId,
        address: order.address,
      });
      const paidOrder: ShoppingOrder = {
        ...order,
        statusLabel: order.mode === "takeout" ? "等待出餐" : "待发货",
        paymentStatus: "paid_by_character",
        payerCharacterId: input.payerCharacterId || order.payerCharacterId,
        payerCharacterName: input.payerCharacterName || order.payerCharacterName,
        paymentCardLabel: input.payerCharacterName ? `${input.payerCharacterName}代付` : "TA代付",
        paidAt: now.toISOString(),
        characterPaidAt: now.toISOString(),
        estimatedMinutes: estimate.totalMinutes,
        isCrossBorder: estimate.isCrossBorder,
        shippingTimeline: estimate.timeline,
      };
      updatedOrder = paidOrder;
      return paidOrder;
    }

    const declinedOrder: ShoppingOrder = {
      ...order,
      statusLabel: "已拒绝代付",
      paymentStatus: "payment_declined",
      paymentDeclinedAt: now.toISOString(),
    };
    updatedOrder = declinedOrder;
    return declinedOrder;
  });

  if (!updatedOrder) return null;
  saveShoppingState({ ...state, orders: nextOrders });
  return updatedOrder;
}

export function cancelShoppingPaymentRequest(orderId: string): ShoppingOrder | null {
  const state = loadShoppingState();
  let updatedOrder: ShoppingOrder | null = null;
  const nextOrders = state.orders.map(order => {
    if (order.id !== orderId) return order;
    updatedOrder = {
      ...order,
      statusLabel: "已取消代付",
      paymentStatus: "payment_canceled",
    };
    return updatedOrder;
  });
  if (!updatedOrder) return null;
  saveShoppingState({ ...state, orders: nextOrders });
  return updatedOrder;
}
