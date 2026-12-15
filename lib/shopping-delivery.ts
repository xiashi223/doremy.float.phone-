import { bgSetInterval } from "./bg-timer";
import { loadCharacters } from "./character-storage";
import { createOrGetSession, pushChatMessage } from "./chat-storage";
import { resolveShoppingRegion } from "./shopping-engine";
import {
  DEFAULT_DELIVERY_MAX_MINUTES,
  DEFAULT_DELIVERY_MIN_MINUTES,
  DEFAULT_TAKEOUT_MAX_MINUTES,
  DEFAULT_TAKEOUT_MIN_MINUTES,
  loadShoppingState,
  saveShoppingState,
} from "./shopping-storage";
import type {
  ShoppingAddressSnapshot,
  ShoppingMode,
  ShoppingOrder,
  ShoppingShippingEvent,
  ShoppingState,
} from "./shopping-types";

const CHECK_INTERVAL_MS = 30_000;
let stopDeliveryTimer: (() => void) | null = null;

export type ShoppingDeliveryEstimate = {
  mode: ShoppingMode;
  totalMinutes: number;
  isCrossBorder: boolean;
  etaText: string;
  etaDate: Date;
  timeline: ShoppingShippingEvent[];
};

export type ResolvedShoppingShipping = {
  statusLabel: string;
  currentStage?: ShoppingShippingEvent["status"];
  timeline: ShoppingShippingEvent[];
  delivered: boolean;
  remainingMinutes: number;
  etaDate?: Date;
  etaLabel?: string;
};

function formatDateTime(date: Date): string {
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function normalizeMinutes(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(10080, Math.max(1, Math.round(value)));
}

function getStableHash(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

function addMinutes(date: Date, minutes: number): Date {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

export function formatDurationLabel(totalMinutes: number): string {
  const mins = Math.max(1, Math.round(totalMinutes));
  if (mins < 60) return `约 ${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  if (hours < 24) {
    return rem > 0 ? `约 ${hours} 小时 ${rem} 分钟` : `约 ${hours} 小时`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0 ? `约 ${days} 天 ${remHours} 小时` : `约 ${days} 天`;
}

export function estimateShoppingDelivery(input: {
  orderId: string;
  orderedAt: Date;
  settings: ShoppingState["settings"];
  mode?: ShoppingMode;
  mallRegionId?: string;
  address?: ShoppingAddressSnapshot;
}): ShoppingDeliveryEstimate {
  const mode: ShoppingMode = input.mode ?? "mall";
  const mallRegionId = input.mallRegionId || input.settings.activeRegionId || "CN";
  const addressRegionId = input.address?.regionId;
  const isCrossBorder = mode === "mall" && Boolean(addressRegionId && addressRegionId !== mallRegionId);

  const baseMin = mode === "takeout"
    ? normalizeMinutes(input.settings.takeoutMinMinutes, DEFAULT_TAKEOUT_MIN_MINUTES)
    : normalizeMinutes(input.settings.deliveryMinMinutes, DEFAULT_DELIVERY_MIN_MINUTES);
  const baseMax = mode === "takeout"
    ? normalizeMinutes(input.settings.takeoutMaxMinutes, DEFAULT_TAKEOUT_MAX_MINUTES)
    : normalizeMinutes(input.settings.deliveryMaxMinutes, DEFAULT_DELIVERY_MAX_MINUTES);

  const minMinutes = Math.min(baseMin, baseMax);
  const maxMinutes = Math.max(baseMin, baseMax);
  const range = Math.max(0, maxMinutes - minMinutes);
  let totalMinutes = range === 0
    ? minMinutes
    : minMinutes + (getStableHash(`${input.orderId}:delivery`) % (range + 1));

  if (isCrossBorder) {
    // 跨境物流在用户设置基础上增加清关与干线耗时（至少 1.8 倍，封顶 7 天）
    totalMinutes = Math.min(10080, Math.max(totalMinutes + 90, Math.round(totalMinutes * 1.8)));
  }

  const etaDate = addMinutes(input.orderedAt, totalMinutes);
  const mallRegion = resolveShoppingRegion(mallRegionId, input.settings.customRegionName, input.settings.customCurrencySymbol);
  const addrRegionName = input.address?.regionName;

  let rawEvents: Array<{ status: ShoppingShippingEvent["status"]; label: string; date: Date }>;
  if (mode === "takeout") {
    const prepOffset = Math.max(1, Math.floor(totalMinutes * 0.22));
    const riderOffset = Math.max(prepOffset + 1, Math.floor(totalMinutes * 0.56));
    rawEvents = [
      { status: "ordered", label: "商家已接单", date: input.orderedAt },
      { status: "shipped", label: "门店出餐中", date: addMinutes(input.orderedAt, Math.min(prepOffset, totalMinutes)) },
      { status: "delivering", label: "骑手配送中", date: addMinutes(input.orderedAt, Math.min(riderOffset, totalMinutes)) },
      { status: "delivered", label: "外卖已送达", date: etaDate },
    ];
  } else {
    const shippedOffset = Math.max(1, Math.floor(totalMinutes * 0.18));
    const deliveringOffset = Math.max(shippedOffset + 1, Math.floor(totalMinutes * 0.62));
    const shippedLabel = isCrossBorder
      ? `${mallRegion.name}仓已出库 · 跨境清关中`
      : "已发货";
    const deliveringLabel = addrRegionName
      ? `${addrRegionName}同城派送中`
      : "配送中";
    rawEvents = [
      { status: "ordered", label: "已下单", date: input.orderedAt },
      { status: "shipped", label: shippedLabel, date: addMinutes(input.orderedAt, Math.min(shippedOffset, totalMinutes)) },
      { status: "delivering", label: deliveringLabel, date: addMinutes(input.orderedAt, Math.min(deliveringOffset, totalMinutes)) },
      { status: "delivered", label: "已到货", date: etaDate },
    ];
  }

  return {
    mode,
    totalMinutes,
    isCrossBorder,
    etaText: `${formatDurationLabel(totalMinutes)}（预计 ${formatDateTime(etaDate)}）`,
    etaDate,
    timeline: rawEvents.map(event => ({
      status: event.status,
      label: event.label,
      timeLabel: formatDateTime(event.date),
      timestamp: event.date.toISOString(),
    })),
  };
}

export function resolveOrderShipping(order: ShoppingOrder, nowMs: number = Date.now()): ResolvedShoppingShipping {
  const timeline = Array.isArray(order.shippingTimeline) ? order.shippingTimeline : [];
  if (timeline.length === 0) {
    const isDone = /已到货|已送达|已签收|已完成/.test(order.statusLabel);
    return {
      statusLabel: order.statusLabel,
      timeline: [],
      delivered: isDone,
      remainingMinutes: 0,
    };
  }
  const deliveredEvent = timeline.find(event => event.status === "delivered") ?? timeline[timeline.length - 1];
  const etaMs = deliveredEvent ? new Date(deliveredEvent.timestamp).getTime() : NaN;
  const etaDate = !Number.isNaN(etaMs) ? new Date(etaMs) : undefined;
  const remainingMinutes = !Number.isNaN(etaMs) ? Math.max(0, Math.ceil((etaMs - nowMs) / 60000)) : 0;
  const reached = timeline
    .filter(event => !Number.isNaN(new Date(event.timestamp).getTime()) && new Date(event.timestamp).getTime() <= nowMs)
    .slice(-1)[0];

  if (!reached || reached.status === "ordered") {
    return {
      statusLabel: order.mode === "takeout" ? "等待出餐" : "待发货",
      currentStage: "ordered",
      timeline,
      delivered: false,
      remainingMinutes,
      etaDate,
      etaLabel: deliveredEvent?.timeLabel,
    };
  }
  return {
    statusLabel: reached.label,
    currentStage: reached.status,
    timeline,
    delivered: reached.status === "delivered",
    remainingMinutes,
    etaDate,
    etaLabel: deliveredEvent?.timeLabel,
  };
}

function deliverSurpriseOrderToChat(order: ShoppingOrder, nowIso: string): string | null {
  const surprise = order.surprise;
  if (!surprise?.enabled || !surprise.targetCharacterId) return null;
  const character = loadCharacters().find(c => c.id === surprise.targetCharacterId);
  if (!character) return null;

  const isTakeout = order.mode === "takeout";
  const firstItem = order.items[0];
  const session = createOrGetSession(character.id);
  const noteParts: string[] = [];
  noteParts.push(isTakeout ? "一份外卖刚送到门口" : "一份快递包裹已签收送达");
  if (surprise.anonymous) {
    noteParts.push("（寄件人匿名）");
  }
  if (surprise.giftMessage?.trim()) {
    noteParts.push(`，附言卡片写着：「${surprise.giftMessage.trim()}」`);
  }

  const msg = pushChatMessage({
    sessionId: session.id,
    role: "user",
    content: noteParts.join(""),
    mediaType: "gift",
    mediaData: {
      shoppingGiftId: `${order.id}::surprise`,
      giftOrderId: order.id,
      giftItemId: firstItem?.id ?? "surprise",
      giftName: order.summary,
      giftMerchantLabel: `${isTakeout ? "外卖惊喜 · " : "惊喜快递 · "}${order.merchantLabel}`,
      giftPriceLabel: order.totalLabel,
      giftPreviewIcon: firstItem?.previewIcon || (isTakeout ? "🛵" : "🎁"),
      giftTone: firstItem?.tone ?? "blush",
      giftDeliveredAt: nowIso,
      giftSentAt: nowIso,
      label: surprise.giftMessage?.trim() || (isTakeout ? "惊喜外卖已送达" : "惊喜包裹已送达"),
    },
  });

  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId: session.id } }));
    window.dispatchEvent(new CustomEvent("global-notice", {
      detail: `${isTakeout ? "外卖惊喜" : "惊喜快递"}已送达 ${character.name}：${order.summary}`,
    }));
  }

  return msg.id;
}

/**
 * 检查所有已到达预计送达时间的惊喜订单，触发送达通知（仅送达后触发，防剧透）。
 */
export function checkPendingSurpriseDeliveries(nowMs: number = Date.now()): number {
  if (typeof window === "undefined") return 0;
  const state = loadShoppingState();
  const nowIso = new Date(nowMs).toISOString();
  let notifiedCount = 0;
  let changed = false;

  const nextOrders = state.orders.map(order => {
    if (!order.surprise?.enabled || order.surprise.deliveredNotifiedAt) return order;
    if (order.paymentStatus === "payment_requested" || order.paymentStatus === "payment_declined" || order.paymentStatus === "payment_canceled") {
      return order;
    }
    const shipping = resolveOrderShipping(order, nowMs);
    if (!shipping.delivered) return order;

    changed = true;
    let chatMessageId = order.surprise.chatMessageId;
    if (order.surprise.autoNotifyChat !== false && state.settings.enableSurpriseAutoNotify) {
      const createdId = deliverSurpriseOrderToChat(order, nowIso);
      if (createdId) {
        chatMessageId = createdId;
        notifiedCount += 1;
      }
    }
    return {
      ...order,
      statusLabel: order.mode === "takeout" ? "外卖已送达" : "已到货",
      surprise: {
        ...order.surprise,
        deliveredNotifiedAt: nowIso,
        chatMessageId,
      },
    };
  });

  if (changed) {
    saveShoppingState({ ...state, orders: nextOrders });
  }
  return notifiedCount;
}

/**
 * 立即模拟某笔订单送达（用于快速体验物流完成或提前触发惊喜送达）。
 */
export function markShoppingOrderDeliveredNow(orderId: string): ShoppingOrder | null {
  const state = loadShoppingState();
  const now = new Date();
  const nowIso = now.toISOString();
  const nowLabel = formatDateTime(now);
  let updated: ShoppingOrder | null = null;

  const nextOrders = state.orders.map(order => {
    if (order.id !== orderId) return order;
    const isTakeout = order.mode === "takeout";
    const existingTimeline = order.shippingTimeline ?? [];
    const timeline: ShoppingShippingEvent[] = existingTimeline.length > 0
      ? existingTimeline.map((event, idx) => ({
          ...event,
          timeLabel: idx === existingTimeline.length - 1 ? nowLabel : event.timeLabel,
          timestamp: new Date(Math.min(new Date(event.timestamp).getTime(), now.getTime() - (existingTimeline.length - 1 - idx) * 1000)).toISOString(),
        }))
      : [{
          status: "delivered",
          label: isTakeout ? "外卖已送达" : "已到货",
          timeLabel: nowLabel,
          timestamp: nowIso,
        }];

    let nextSurprise = order.surprise;
    if (order.surprise?.enabled && !order.surprise.deliveredNotifiedAt) {
      let chatMessageId = order.surprise.chatMessageId;
      if (order.surprise.autoNotifyChat !== false && state.settings.enableSurpriseAutoNotify) {
        const createdId = deliverSurpriseOrderToChat(order, nowIso);
        if (createdId) chatMessageId = createdId;
      }
      nextSurprise = {
        ...order.surprise,
        deliveredNotifiedAt: nowIso,
        chatMessageId,
      };
    }

    updated = {
      ...order,
      statusLabel: isTakeout ? "外卖已送达" : "已到货",
      shippingTimeline: timeline,
      surprise: nextSurprise,
    };
    return updated;
  });

  if (!updated) return null;
  saveShoppingState({ ...state, orders: nextOrders });
  return updated;
}

/**
 * 手动把某笔已送达的惊喜订单补发到角色私聊（若之前未自动通知）。
 */
export function notifySurpriseOrderNow(orderId: string): boolean {
  const state = loadShoppingState();
  const order = state.orders.find(item => item.id === orderId);
  if (!order?.surprise?.enabled) return false;
  const nowIso = new Date().toISOString();
  const msgId = deliverSurpriseOrderToChat(order, nowIso);
  if (!msgId) return false;
  saveShoppingState({
    ...state,
    orders: state.orders.map(item => item.id === orderId
      ? {
          ...item,
          surprise: {
            ...item.surprise!,
            deliveredNotifiedAt: item.surprise!.deliveredNotifiedAt || nowIso,
            chatMessageId: msgId,
          },
        }
      : item),
  });
  return true;
}

export function startShoppingDeliveryService(): void {
  if (typeof window === "undefined" || stopDeliveryTimer) return;
  checkPendingSurpriseDeliveries();
  stopDeliveryTimer = bgSetInterval(() => {
    checkPendingSurpriseDeliveries();
  }, CHECK_INTERVAL_MS);
}

export function stopShoppingDeliveryService(): void {
  if (stopDeliveryTimer) {
    stopDeliveryTimer();
    stopDeliveryTimer = null;
  }
}

/**
 * 短期记忆投影：仅将【已送达】的惊喜快递/外卖投影给对应角色。
 * 严格防剧透：在到达预计送达时间前不会出现在角色上下文中。
 */
export function loadShoppingProjectionEntries(
  characterId: string,
  options?: { afterTimestamp?: string; userName?: string },
): Array<{ id: string; timestamp: string; authorType: "user" | "character"; content: string }> {
  if (typeof window === "undefined" || !characterId) return [];
  const state = loadShoppingState();
  const nowMs = Date.now();
  const userLabel = options?.userName?.trim() || "对方";
  const results: Array<{ id: string; timestamp: string; authorType: "user" | "character"; content: string }> = [];

  for (const order of state.orders) {
    const surprise = order.surprise;
    if (!surprise?.enabled || surprise.targetCharacterId !== characterId) continue;
    if (order.paymentStatus === "payment_requested" || order.paymentStatus === "payment_declined" || order.paymentStatus === "payment_canceled") {
      continue;
    }
    const shipping = resolveOrderShipping(order, nowMs);
    if (!shipping.delivered) continue;

    const deliveredEvent = order.shippingTimeline?.find(e => e.status === "delivered");
    const timestamp = surprise.deliveredNotifiedAt || deliveredEvent?.timestamp || order.paidAt || state.updatedAt;
    if (options?.afterTimestamp && timestamp <= options.afterTimestamp) continue;

    const senderDesc = surprise.anonymous ? "一位未署名的寄件人" : userLabel;
    const kindDesc = order.mode === "takeout" ? "外卖" : "快递包裹";
    const addrDesc = order.address?.detail ? `，送至「${order.address.detail}」` : "";
    const msgDesc = surprise.giftMessage?.trim() ? `，附言卡片写着：「${surprise.giftMessage.trim()}」` : "";
    results.push({
      id: `shopping_surprise:${order.id}`,
      timestamp,
      authorType: "user",
      content: `[惊喜送达] 收到${senderDesc}寄来的${kindDesc}（${order.summary}，来自${order.merchantLabel}）${addrDesc}${msgDesc}。`,
    });
  }

  return results;
}
