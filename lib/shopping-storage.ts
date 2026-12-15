import { kvGet, kvSet, registerKvMigration } from "./kv-db";
import type {
  ShoppingAddress,
  ShoppingAddressSnapshot,
  ShoppingCatalog,
  ShoppingCategory,
  ShoppingCategoryConfig,
  ShoppingMode,
  ShoppingRegionId,
  ShoppingSearchResult,
  ShoppingShippingEvent,
  ShoppingState,
  ShoppingSurpriseMeta,
} from "./shopping-types";
import {
  DEFAULT_SHOPPING_REFRESH_PROMPT,
  DEFAULT_SHOPPING_SEARCH_PROMPT,
  DEFAULT_TAKEOUT_REFRESH_PROMPT,
  DEFAULT_TAKEOUT_SEARCH_PROMPT,
  SHOPPING_RECOMMENDATION_CATEGORIES,
  SHOPPING_REGIONS,
  TAKEOUT_RECOMMENDATION_CATEGORIES,
} from "./shopping-engine";

const SHOPPING_STATE_KEY = "ai_phone_shopping_state_v1";
export const SHOPPING_STATE_UPDATED_EVENT = "shopping-state-updated";
export const DEFAULT_DELIVERY_MIN_MINUTES = 60;
export const DEFAULT_DELIVERY_MAX_MINUTES = 180;
export const DEFAULT_TAKEOUT_MIN_MINUTES = 25;
export const DEFAULT_TAKEOUT_MAX_MINUTES = 55;

registerKvMigration(SHOPPING_STATE_KEY);

function cleanText(value: unknown, maxLength: number): string {
  return String(value ?? "").replace(/\u0000/g, "").trim().slice(0, maxLength);
}

function normalizeArray<T>(value: unknown, guard: (item: unknown) => T | null): T[] {
  return Array.isArray(value) ? value.map(guard).filter((item): item is T => Boolean(item)) : [];
}

function normalizeMode(value: unknown, fallback: ShoppingMode = "mall"): ShoppingMode {
  return value === "takeout" ? "takeout" : value === "mall" ? "mall" : fallback;
}

function normalizeRegionId(value: unknown): ShoppingRegionId {
  const str = cleanText(value, 20).toUpperCase();
  const valid = SHOPPING_REGIONS.find(region => region.id === str);
  return valid ? valid.id : "CN";
}

function normalizeRefreshPrompt(value: unknown): string {
  const prompt = cleanText(value, 12000);
  if (!prompt) return DEFAULT_SHOPPING_REFRESH_PROMPT;
  if (prompt.includes("#最近浏览1") || prompt.includes("生成 8 到 12 条最近浏览")) {
    return DEFAULT_SHOPPING_REFRESH_PROMPT;
  }
  return prompt;
}

function normalizeSearchPrompt(value: unknown): string {
  return cleanText(value, 12000) || DEFAULT_SHOPPING_SEARCH_PROMPT;
}

function normalizeTakeoutRefreshPrompt(value: unknown): string {
  return cleanText(value, 12000) || DEFAULT_TAKEOUT_REFRESH_PROMPT;
}

function normalizeTakeoutSearchPrompt(value: unknown): string {
  return cleanText(value, 12000) || DEFAULT_TAKEOUT_SEARCH_PROMPT;
}

function normalizeDeliveryMinutes(value: unknown, fallback: number): number {
  const amount = Number(value);
  if (!Number.isFinite(amount)) return fallback;
  return Math.min(10080, Math.max(1, Math.round(amount)));
}

function normalizeCategoryConfig(value: unknown): ShoppingCategoryConfig | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = cleanText(record.id, 80);
  const title = cleanText(record.title, 40);
  if (!id || !title) return null;
  return {
    id,
    title,
    subtitle: cleanText(record.subtitle, 140),
    customPrompt: cleanText(record.customPrompt, 2000) || undefined,
    isCustom: Boolean(record.isCustom),
  };
}

function normalizeCategoryConfigs(value: unknown, defaults: ShoppingCategoryConfig[]): ShoppingCategoryConfig[] {
  const normalized = normalizeArray(value, normalizeCategoryConfig).slice(0, 16);
  if (normalized.length === 0) {
    return defaults.map(item => ({ ...item }));
  }
  const seen = new Set<string>();
  return normalized.filter(item => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

function normalizeProduct(value: unknown): ShoppingState["catalog"]["recommendations"][number] | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = cleanText(record.id, 180);
  const title = cleanText(record.title, 200);
  const merchantLabel = cleanText(record.merchantLabel, 120);
  const priceLabel = cleanText(record.priceLabel, 80);
  const previewIcon = cleanText(record.previewIcon, 8);
  const rawTone = record.tone;
  const tone = rawTone === "mist" || rawTone === "blush" || rawTone === "graphite" ? rawTone : "ivory";
  if (!id || !title || !merchantLabel || !priceLabel || !previewIcon) return null;
  const subtitle = cleanText(record.subtitle, 400);
  const detail = cleanText(record.detail, 1200);
  const mode = record.mode === "takeout" ? "takeout" : record.mode === "mall" ? "mall" : undefined;
  return {
    id,
    title,
    merchantLabel,
    priceLabel,
    tagLabel: cleanText(record.tagLabel, 80) || "商品",
    subtitle: subtitle || detail || title,
    detail: detail || subtitle || title,
    previewIcon,
    tone,
    mode,
    regionId: cleanText(record.regionId, 20) || undefined,
    deliveryFeeLabel: cleanText(record.deliveryFeeLabel, 40) || undefined,
    etaLabel: cleanText(record.etaLabel, 40) || undefined,
  };
}

function normalizeCategory(value: unknown, templates: ShoppingCategoryConfig[]): ShoppingCategory | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const title = cleanText(record.title, 80);
  const template = templates.find(category => category.title === title || category.id === record.id);
  const items = normalizeArray(record.items, normalizeProduct).slice(0, 16);
  if (!title || items.length === 0) return null;
  return {
    id: cleanText(record.id, 80) || template?.id || title,
    title,
    subtitle: cleanText(record.subtitle, 160) || template?.subtitle || "",
    items,
  };
}

function normalizeCatalog(raw: unknown, templates: ShoppingCategoryConfig[]): ShoppingCatalog {
  const catalogRaw = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const categories = normalizeArray(catalogRaw.categories, item => normalizeCategory(item, templates));
  const legacyRecommendations = normalizeArray(catalogRaw.recommendations, normalizeProduct).slice(0, 80);
  const recommendations = categories.length > 0
    ? categories.flatMap(category => category.items)
    : legacyRecommendations;
  return {
    categories: categories.length > 0
      ? categories
      : legacyRecommendations.length > 0
        ? [{
            id: "featured",
            title: "精选推荐",
            subtitle: "历史首页推荐",
            items: legacyRecommendations,
          }]
        : [],
    recommendations,
  };
}

function normalizeCartItem(value: unknown): ShoppingState["cartItems"][number] | null {
  const product = normalizeProduct(value);
  if (!product || !value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  return {
    ...product,
    tagLabel: product.tagLabel || "购物车",
    quantityLabel: cleanText(record.quantityLabel, 40) || "x 1",
  };
}

function normalizeShippingEvent(value: unknown): ShoppingShippingEvent | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const status = cleanText(record.status, 40);
  if (status !== "ordered" && status !== "shipped" && status !== "delivering" && status !== "delivered") return null;
  const timestamp = cleanText(record.timestamp, 80);
  const time = new Date(timestamp);
  if (!timestamp || Number.isNaN(time.getTime())) return null;
  return {
    status,
    label: cleanText(record.label, 80) || "物流更新",
    timeLabel: cleanText(record.timeLabel, 80) || time.toLocaleString("zh-CN", {
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }),
    timestamp,
  };
}

function normalizeAddressSnapshot(value: unknown): ShoppingAddressSnapshot | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const recipientName = cleanText(record.recipientName, 80);
  const detail = cleanText(record.detail, 260);
  if (!recipientName || !detail) return undefined;
  return {
    id: cleanText(record.id, 120) || undefined,
    label: cleanText(record.label, 40) || "收货地址",
    recipientName,
    phone: cleanText(record.phone, 40) || undefined,
    regionId: cleanText(record.regionId, 20) || undefined,
    regionName: cleanText(record.regionName, 60) || undefined,
    detail,
    ownerType: record.ownerType === "character" ? "character" : "user",
    characterId: cleanText(record.characterId, 120) || undefined,
  };
}

function normalizeAddress(value: unknown): ShoppingAddress | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = cleanText(record.id, 120);
  const recipientName = cleanText(record.recipientName, 80);
  const detail = cleanText(record.detail, 260);
  if (!id || !recipientName || !detail) return null;
  const regionId = normalizeRegionId(record.regionId);
  return {
    id,
    label: cleanText(record.label, 40) || (record.ownerType === "character" ? "TA的地址" : "家"),
    recipientName,
    phone: cleanText(record.phone, 40),
    regionId,
    regionName: cleanText(record.regionName, 60) || SHOPPING_REGIONS.find(r => r.id === regionId)?.name || "中国大陆",
    detail,
    ownerType: record.ownerType === "character" ? "character" : "user",
    characterId: cleanText(record.characterId, 120) || undefined,
    isDefault: Boolean(record.isDefault),
    createdAt: typeof record.createdAt === "string" ? record.createdAt : new Date().toISOString(),
  };
}

function normalizeSurpriseMeta(value: unknown): ShoppingSurpriseMeta | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const targetCharacterId = cleanText(record.targetCharacterId, 120);
  const targetCharacterName = cleanText(record.targetCharacterName, 120);
  if (!record.enabled || !targetCharacterId) return undefined;
  return {
    enabled: true,
    targetCharacterId,
    targetCharacterName: targetCharacterName || "TA",
    anonymous: Boolean(record.anonymous),
    giftMessage: cleanText(record.giftMessage, 400) || undefined,
    autoNotifyChat: record.autoNotifyChat !== false,
    deliveredNotifiedAt: cleanText(record.deliveredNotifiedAt, 80) || undefined,
    chatMessageId: cleanText(record.chatMessageId, 120) || undefined,
  };
}

function normalizeOrder(value: unknown): ShoppingState["orders"][number] | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = cleanText(record.id, 180);
  const statusLabel = cleanText(record.statusLabel, 80);
  const timeLabel = cleanText(record.timeLabel, 80);
  const totalLabel = cleanText(record.totalLabel, 80);
  const merchantLabel = cleanText(record.merchantLabel, 120);
  const summary = cleanText(record.summary, 400);
  const items = normalizeArray(record.items, normalizeCartItem);
  const rawPaymentStatus = cleanText(record.paymentStatus, 80);
  const paymentStatus = rawPaymentStatus === "paid_by_user"
    || rawPaymentStatus === "payment_requested"
    || rawPaymentStatus === "paid_by_character"
    || rawPaymentStatus === "payment_declined"
    || rawPaymentStatus === "payment_canceled"
    ? rawPaymentStatus
    : undefined;
  if (!id || !statusLabel || !timeLabel || !totalLabel || !merchantLabel || !summary || items.length === 0) {
    return null;
  }
  const estimatedMinutes = Number(record.estimatedMinutes);
  return {
    id,
    statusLabel,
    timeLabel,
    totalLabel,
    merchantLabel,
    summary,
    note: cleanText(record.note, 800) || summary,
    items,
    shippingTimeline: normalizeArray(record.shippingTimeline, normalizeShippingEvent).slice(0, 8),
    mode: record.mode === "takeout" ? "takeout" : record.mode === "mall" ? "mall" : undefined,
    regionId: cleanText(record.regionId, 20) || undefined,
    regionName: cleanText(record.regionName, 60) || undefined,
    currencySymbol: cleanText(record.currencySymbol, 8) || undefined,
    estimatedMinutes: Number.isFinite(estimatedMinutes) && estimatedMinutes > 0 ? Math.round(estimatedMinutes) : undefined,
    isCrossBorder: Boolean(record.isCrossBorder),
    address: normalizeAddressSnapshot(record.address),
    surprise: normalizeSurpriseMeta(record.surprise),
    paymentCardId: cleanText(record.paymentCardId, 120) || undefined,
    paymentCardLabel: cleanText(record.paymentCardLabel, 120) || undefined,
    paymentTransactionId: cleanText(record.paymentTransactionId, 120) || undefined,
    paidAt: cleanText(record.paidAt, 80) || undefined,
    paymentStatus,
    paymentRequestId: cleanText(record.paymentRequestId, 120) || undefined,
    paymentRequestNote: cleanText(record.paymentRequestNote, 300) || undefined,
    payerCharacterId: cleanText(record.payerCharacterId, 120) || undefined,
    payerCharacterName: cleanText(record.payerCharacterName, 120) || undefined,
    paymentRequestedAt: cleanText(record.paymentRequestedAt, 80) || undefined,
    paymentDeclinedAt: cleanText(record.paymentDeclinedAt, 80) || undefined,
    characterPaidAt: cleanText(record.characterPaidAt, 80) || undefined,
  };
}

function normalizeSearchResult(value: unknown, fallbackMode: ShoppingMode): ShoppingSearchResult | undefined {
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  const query = cleanText(record.query, 80);
  const items = normalizeArray(record.items, normalizeProduct).slice(0, 30);
  if (!query || items.length === 0) return undefined;
  return {
    query,
    items,
    generatedAt: typeof record.generatedAt === "string" ? record.generatedAt : new Date().toISOString(),
    mode: normalizeMode(record.mode, fallbackMode),
    regionId: record.regionId ? normalizeRegionId(record.regionId) : undefined,
  };
}

export function createDefaultShoppingState(): ShoppingState {
  return {
    catalog: {
      categories: [],
      recommendations: [],
    },
    takeoutCatalog: {
      categories: [],
      recommendations: [],
    },
    savedItems: [],
    cartItems: [],
    orders: [],
    addresses: [],
    settings: {
      refreshPrompt: DEFAULT_SHOPPING_REFRESH_PROMPT,
      searchPrompt: DEFAULT_SHOPPING_SEARCH_PROMPT,
      takeoutRefreshPrompt: DEFAULT_TAKEOUT_REFRESH_PROMPT,
      takeoutSearchPrompt: DEFAULT_TAKEOUT_SEARCH_PROMPT,
      deliveryMinMinutes: DEFAULT_DELIVERY_MIN_MINUTES,
      deliveryMaxMinutes: DEFAULT_DELIVERY_MAX_MINUTES,
      takeoutMinMinutes: DEFAULT_TAKEOUT_MIN_MINUTES,
      takeoutMaxMinutes: DEFAULT_TAKEOUT_MAX_MINUTES,
      activeMode: "mall",
      activeRegionId: "CN",
      customRegionName: "",
      customCurrencySymbol: "¥",
      mallCategories: SHOPPING_RECOMMENDATION_CATEGORIES.map(item => ({ ...item })),
      takeoutCategories: TAKEOUT_RECOMMENDATION_CATEGORIES.map(item => ({ ...item })),
      enableSurpriseAutoNotify: true,
    },
    updatedAt: new Date().toISOString(),
  };
}

export function loadShoppingState(): ShoppingState {
  if (typeof window === "undefined") return createDefaultShoppingState();
  try {
    const raw = kvGet(SHOPPING_STATE_KEY);
    if (!raw) return createDefaultShoppingState();
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const settingsRaw = parsed.settings && typeof parsed.settings === "object"
      ? parsed.settings as Record<string, unknown>
      : {};
    const mallCategories = normalizeCategoryConfigs(settingsRaw.mallCategories, SHOPPING_RECOMMENDATION_CATEGORIES);
    const takeoutCategories = normalizeCategoryConfigs(settingsRaw.takeoutCategories, TAKEOUT_RECOMMENDATION_CATEGORIES);
    const deliveryMinMinutes = normalizeDeliveryMinutes(settingsRaw.deliveryMinMinutes, DEFAULT_DELIVERY_MIN_MINUTES);
    const deliveryMaxMinutes = normalizeDeliveryMinutes(settingsRaw.deliveryMaxMinutes, DEFAULT_DELIVERY_MAX_MINUTES);
    const takeoutMinMinutes = normalizeDeliveryMinutes(settingsRaw.takeoutMinMinutes, DEFAULT_TAKEOUT_MIN_MINUTES);
    const takeoutMaxMinutes = normalizeDeliveryMinutes(settingsRaw.takeoutMaxMinutes, DEFAULT_TAKEOUT_MAX_MINUTES);
    return {
      catalog: normalizeCatalog(parsed.catalog, mallCategories),
      takeoutCatalog: normalizeCatalog(parsed.takeoutCatalog, takeoutCategories),
      searchResult: normalizeSearchResult(parsed.searchResult, "mall"),
      takeoutSearchResult: normalizeSearchResult(parsed.takeoutSearchResult, "takeout"),
      savedItems: normalizeArray(parsed.savedItems, normalizeProduct).slice(0, 120),
      cartItems: normalizeArray(parsed.cartItems, normalizeCartItem).slice(0, 100),
      orders: normalizeArray(parsed.orders, normalizeOrder).slice(0, 120),
      addresses: normalizeArray(parsed.addresses, normalizeAddress).slice(0, 40),
      settings: {
        refreshPrompt: normalizeRefreshPrompt(settingsRaw.refreshPrompt),
        searchPrompt: normalizeSearchPrompt(settingsRaw.searchPrompt),
        takeoutRefreshPrompt: normalizeTakeoutRefreshPrompt(settingsRaw.takeoutRefreshPrompt),
        takeoutSearchPrompt: normalizeTakeoutSearchPrompt(settingsRaw.takeoutSearchPrompt),
        deliveryMinMinutes: Math.min(deliveryMinMinutes, deliveryMaxMinutes),
        deliveryMaxMinutes: Math.max(deliveryMinMinutes, deliveryMaxMinutes),
        takeoutMinMinutes: Math.min(takeoutMinMinutes, takeoutMaxMinutes),
        takeoutMaxMinutes: Math.max(takeoutMinMinutes, takeoutMaxMinutes),
        activeMode: normalizeMode(settingsRaw.activeMode, "mall"),
        activeRegionId: normalizeRegionId(settingsRaw.activeRegionId),
        customRegionName: cleanText(settingsRaw.customRegionName, 40),
        customCurrencySymbol: cleanText(settingsRaw.customCurrencySymbol, 6) || "¥",
        mallCategories,
        takeoutCategories,
        enableSurpriseAutoNotify: settingsRaw.enableSurpriseAutoNotify !== false,
      },
      generatedAt: typeof parsed.generatedAt === "string" ? parsed.generatedAt : undefined,
      takeoutGeneratedAt: typeof parsed.takeoutGeneratedAt === "string" ? parsed.takeoutGeneratedAt : undefined,
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return createDefaultShoppingState();
  }
}

export function saveShoppingState(state: ShoppingState): ShoppingState {
  const next = { ...state, updatedAt: new Date().toISOString() };
  kvSet(SHOPPING_STATE_KEY, JSON.stringify(next));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(SHOPPING_STATE_UPDATED_EVENT));
  }
  return next;
}
