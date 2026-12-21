"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Check,
  ChevronLeft,
  Clock,
  CreditCard,
  Gift,
  Globe,
  Heart,
  HeartHandshake,
  Home,
  MapPin,
  Minus,
  MoreHorizontal,
  Package,
  Plus,
  RefreshCw,
  Search,
  ShoppingCart,
  Sparkles,
  Star,
  Trash2,
  Truck,
  UtensilsCrossed,
  WalletCards,
  Zap,
  type LucideIcon,
} from "lucide-react";

import { CheckPhoneBilingualText, normalizeCheckPhoneText } from "@/components/checkphone/checkphone-bilingual-text";
import { CheckPhoneDebugErrorCard } from "@/components/checkphone/checkphone-debug-error-card";
import { BlackMarketApp } from "@/components/shopping/black-market-app";
import { ShoppingAddressModal } from "@/components/shopping/shopping-address-modal";
import { ShoppingSettingsModal } from "@/components/shopping/shopping-settings-modal";
import { ConfirmDialog } from "@/components/ui";
import { splitBilingualText } from "@/lib/bilingual-text";
import { loadCharacters } from "@/lib/character-storage";
import type { Character } from "@/lib/character-types";
import { createOrGetSession, pushChatMessage } from "@/lib/chat-storage";
import {
  checkPendingSurpriseDeliveries,
  estimateShoppingDelivery,
  formatDurationLabel,
  markShoppingOrderDeliveredNow,
  notifySurpriseOrderNow,
  resolveOrderShipping,
} from "@/lib/shopping-delivery";
import {
  generateShoppingCatalog,
  generateShoppingCategoryItems,
  generateShoppingSearchResults,
  resolveShoppingRegion,
  SHOPPING_REGIONS,
} from "@/lib/shopping-engine";
import {
  buildShoppingPaymentRequestItems,
  cancelShoppingPaymentRequest,
  createShoppingPaymentRequestId,
  formatShoppingPaymentAmountForHistory,
  formatShoppingPaymentRequestItems,
  type ShoppingPaymentStatus,
} from "@/lib/shopping-payment-request";
import { createDefaultShoppingState, loadShoppingState, saveShoppingState, SHOPPING_STATE_UPDATED_EVENT } from "@/lib/shopping-storage";
import type {
  ShoppingAddress,
  ShoppingAddressSnapshot,
  ShoppingCartItem,
  ShoppingCategory,
  ShoppingCategoryConfig,
  ShoppingMode,
  ShoppingOrder,
  ShoppingProduct,
  ShoppingRegionConfig,
  ShoppingRegionId,
  ShoppingSettings,
  ShoppingState,
  ShoppingSurpriseMeta,
} from "@/lib/shopping-types";
import {
  formatWalletAmount,
  getWalletBalance,
  loadWalletState,
  payWithWalletAccount,
  WALLET_BALANCE_ACCOUNT_ID,
  WALLET_UPDATED_EVENT,
} from "@/lib/wallet-storage";
import type { WalletState } from "@/lib/wallet-types";
import { FAMILY_CARD_UPDATED_EVENT, loadFamilyCards, spendWithFamilyCard, type FamilyCard } from "@/lib/economy/family-card";

type ShoppingAppProps = {
  onClose: (isBusy?: boolean) => void;
  visible?: boolean;
  onIdle?: () => void;
  onBusyChange?: (isBusy: boolean) => void;
};

type ShoppingTabId = "home" | "orders" | "cart" | "account";
type ShoppingSectionSearchTabId = Exclude<ShoppingTabId, "home">;

type ShoppingProductDetail = ShoppingProduct & {
  quantityLabel?: string;
  detailLabel?: string;
};

type ShoppingTranslationPreview = {
  original: string;
  translated: string;
};

type ShoppingCartFeedback = {
  id: number;
};

const SHOPPING_TABS: Array<{ id: ShoppingTabId; label: string; icon: LucideIcon }> = [
  { id: "home", label: "Home", icon: Home },
  { id: "orders", label: "Orders", icon: Truck },
  { id: "cart", label: "Cart", icon: ShoppingCart },
  { id: "account", label: "Favorites", icon: Heart },
];

const SHOPPING_SECTION_SEARCH_PLACEHOLDERS: Record<ShoppingSectionSearchTabId, string> = {
  orders: "搜索订单",
  cart: "搜索购物车",
  account: "搜索收藏",
};

function isShoppingSectionSearchTab(tab: ShoppingTabId): tab is ShoppingSectionSearchTabId {
  return tab !== "home";
}

function parseShoppingAmount(label: string): number {
  const match = label.replace(/[¥￥$£€₩元,\s]/g, "").match(/-?\d+(?:\.\d+)?/);
  const amount = match ? Number(match[0]) : 0;
  return Number.isFinite(amount) ? amount : 0;
}

function parseShoppingQuantity(label?: string): number {
  const match = label?.match(/\d+/);
  if (!match) return 1;
  const quantity = Number(match[0]);
  return Number.isFinite(quantity) && quantity >= 0 ? Math.round(quantity) : 1;
}

function formatShoppingAmount(amount: number, currencySymbol = "¥"): string {
  const safeAmount = Number.isFinite(amount) ? Math.max(0, amount) : 0;
  return `${currencySymbol}${Number.isInteger(safeAmount) ? safeAmount : safeAmount.toFixed(2).replace(/\.00$/, "")}`;
}

function addressToSnapshot(addr?: ShoppingAddress | null): ShoppingAddressSnapshot | undefined {
  if (!addr) return undefined;
  return {
    id: addr.id,
    label: addr.label,
    recipientName: addr.recipientName,
    phone: addr.phone || undefined,
    regionId: addr.regionId,
    regionName: addr.regionName,
    detail: addr.detail,
    ownerType: addr.ownerType,
    characterId: addr.characterId,
  };
}

function formatShoppingDateTime(date: Date): string {
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getWalletCardDisplayNumber(value: string): string {
  const tail = value.replace(/\D/g, "").slice(-4);
  return tail ? `尾号 ${tail}` : value;
}

function getStableShoppingHash(value: string): number {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash;
}

// 物流与送达计算已统一迁移至 lib/shopping-delivery.ts

function normalizeShoppingSearchValue(value: string): string {
  return normalizeCheckPhoneText(value).trim().toLowerCase();
}

function isBlackMarketSearchTrigger(value: string): boolean {
  return normalizeShoppingSearchValue(value).replace(/\s+/g, " ") === "black market";
}

function shoppingFieldsMatchSearch(fields: Array<string | undefined>, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  return fields
    .map(field => normalizeShoppingSearchValue(field ?? ""))
    .join(" ")
    .includes(normalizedQuery);
}

function productMatchesSearch(
  item: ShoppingProduct | ShoppingCartItem | ShoppingOrder["items"][number],
  normalizedQuery: string,
): boolean {
  return shoppingFieldsMatchSearch([
    item.title,
    item.merchantLabel,
    item.priceLabel,
    item.subtitle,
    item.detail,
    item.previewIcon,
    "tagLabel" in item ? item.tagLabel : undefined,
    "quantityLabel" in item ? item.quantityLabel : undefined,
  ], normalizedQuery);
}

function orderMatchesSearch(order: ShoppingOrder, normalizedQuery: string, nowMs: number): boolean {
  const shipping = resolveOrderShipping(order, nowMs);
  return shoppingFieldsMatchSearch([
    order.id,
    order.statusLabel,
    shipping.statusLabel,
    order.timeLabel,
    order.totalLabel,
    order.merchantLabel,
    order.summary,
    order.note,
    order.paymentCardLabel,
    order.paidAt,
    ...shipping.timeline.flatMap(event => [event.label, event.timeLabel]),
    ...order.items.flatMap(item => [
      item.title,
      item.merchantLabel,
      item.priceLabel,
      item.quantityLabel,
      item.subtitle,
      item.detail,
      item.previewIcon,
    ]),
  ], normalizedQuery);
}

// 统一使用 lib/shopping-delivery.ts 中的 estimateShoppingDelivery / resolveOrderShipping

function getShoppingRating(product: ShoppingProductDetail): string {
  const seed = `${product.title}:${product.merchantLabel}:${product.priceLabel}`;
  return (4.5 + (getStableShoppingHash(seed) % 6) / 10).toFixed(1);
}

function cartQuantityLabel(quantity: number): string {
  return `× ${Math.max(0, Math.round(quantity))}`;
}

function toProductDetail(
  item: ShoppingProduct | ShoppingCartItem | ShoppingOrder["items"][number],
  defaults?: { tagLabel?: string; quantityLabel?: string; detailLabel?: string },
): ShoppingProductDetail {
  return {
    id: item.id,
    title: item.title,
    merchantLabel: item.merchantLabel,
    priceLabel: item.priceLabel,
    tagLabel: "tagLabel" in item ? item.tagLabel : defaults?.tagLabel ?? "商品",
    subtitle: item.subtitle,
    detail: item.detail,
    previewIcon: item.previewIcon,
    tone: item.tone,
    mode: "mode" in item ? item.mode : undefined,
    regionId: "regionId" in item ? item.regionId : undefined,
    deliveryFeeLabel: "deliveryFeeLabel" in item ? item.deliveryFeeLabel : undefined,
    etaLabel: "etaLabel" in item ? item.etaLabel : undefined,
    quantityLabel: "quantityLabel" in item ? item.quantityLabel : defaults?.quantityLabel,
    detailLabel: defaults?.detailLabel ?? "Description",
  };
}

function baseProduct(product: ShoppingProductDetail | ShoppingProduct): ShoppingProduct {
  return {
    id: product.id,
    title: product.title,
    merchantLabel: product.merchantLabel,
    priceLabel: product.priceLabel,
    tagLabel: product.tagLabel,
    subtitle: product.subtitle,
    detail: product.detail,
    previewIcon: product.previewIcon,
    tone: product.tone,
    mode: product.mode,
    regionId: product.regionId,
    deliveryFeeLabel: product.deliveryFeeLabel,
    etaLabel: product.etaLabel,
  };
}

function mergeShoppingProducts(...groups: ShoppingProduct[][]): ShoppingProduct[] {
  const seen = new Set<string>();
  const merged: ShoppingProduct[] = [];

  for (const product of groups.flat()) {
    const key = product.id || `${product.title}|${product.merchantLabel}|${product.priceLabel}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(product);
  }

  return merged;
}

function productAsCartItem(product: ShoppingProductDetail | ShoppingProduct, quantity = 1): ShoppingCartItem {
  return {
    ...baseProduct(product),
    tagLabel: "购物车",
    quantityLabel: cartQuantityLabel(quantity),
  };
}

function buildOrderFromCart(
  cartItems: ShoppingCartItem[],
  totalLabel: string,
  settings: ShoppingState["settings"],
  options: {
    mode?: ShoppingMode;
    region?: ShoppingRegionConfig;
    address?: ShoppingAddressSnapshot;
    surprise?: ShoppingSurpriseMeta;
    statusLabel?: string;
    note?: string;
    skipShipping?: boolean;
    paymentStatus?: ShoppingPaymentStatus;
    paymentRequestId?: string;
    paymentRequestNote?: string;
    payerCharacterId?: string;
    payerCharacterName?: string;
    paymentRequestedAt?: string;
  } = {},
): ShoppingOrder {
  const now = new Date();
  const id = `shop_order_${now.getTime()}_${Math.random().toString(36).slice(2, 7)}`;
  const mode: ShoppingMode = options.mode ?? (cartItems.every(item => item.mode === "takeout") ? "takeout" : "mall");
  const region = options.region ?? resolveShoppingRegion(settings.activeRegionId, settings.customRegionName, settings.customCurrencySymbol);
  const summaryTitles = cartItems.slice(0, 3).map(item => normalizeCheckPhoneText(item.title));
  const summary = summaryTitles.join("、") + (cartItems.length > 3 ? ` 等 ${cartItems.length} 件商品` : "");
  const merchantLabel = cartItems.length === 1 ? cartItems[0]?.merchantLabel ?? (mode === "takeout" ? "外卖门店" : "SHOP") : `${cartItems.length} 件商品`;
  const estimate = options.skipShipping
    ? null
    : estimateShoppingDelivery({
        orderId: id,
        orderedAt: now,
        settings,
        mode,
        mallRegionId: region.id,
        address: options.address,
      });
  return {
    id,
    statusLabel: options.statusLabel ?? (mode === "takeout" ? "等待出餐" : "待发货"),
    timeLabel: formatShoppingDateTime(now),
    totalLabel,
    merchantLabel,
    summary,
    note: options.note ?? `已结算购物车中的 ${cartItems.length} 件${mode === "takeout" ? "外卖餐品" : "商品"}。`,
    shippingTimeline: estimate ? estimate.timeline : [],
    mode,
    regionId: region.id,
    regionName: region.name,
    currencySymbol: region.currencySymbol,
    estimatedMinutes: estimate?.totalMinutes,
    isCrossBorder: estimate?.isCrossBorder,
    address: options.address,
    surprise: options.surprise,
    paymentStatus: options.paymentStatus,
    paymentRequestId: options.paymentRequestId,
    paymentRequestNote: options.paymentRequestNote,
    payerCharacterId: options.payerCharacterId,
    payerCharacterName: options.payerCharacterName,
    paymentRequestedAt: options.paymentRequestedAt,
    items: cartItems.map((item, index) => ({
      id: `${id}_item_${index + 1}`,
      title: item.title,
      merchantLabel: item.merchantLabel,
      priceLabel: item.priceLabel,
      quantityLabel: item.quantityLabel,
      subtitle: item.subtitle,
      detail: item.detail,
      previewIcon: item.previewIcon,
      tone: item.tone,
    })),
  };
}

export function ShoppingApp({ onClose, visible = true, onIdle, onBusyChange }: ShoppingAppProps) {
  const [state, setState] = useState<ShoppingState>(() => createDefaultShoppingState());
  const [loaded, setLoaded] = useState(false);
  const [loadingTask, setLoadingTask] = useState<"refresh" | "search" | "category" | null>(null);
  const [refreshingCategoryId, setRefreshingCategoryId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [debugRawOutput, setDebugRawOutput] = useState<string | null>(null);
  const [selectedTab, setSelectedTab] = useState<ShoppingTabId>("home");
  const [selectedProduct, setSelectedProduct] = useState<ShoppingProductDetail | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [translationPreview, setTranslationPreview] = useState<ShoppingTranslationPreview | null>(null);
  const [promptOpen, setPromptOpen] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [addressBookOpen, setAddressBookOpen] = useState(false);
  const [regionPickerOpen, setRegionPickerOpen] = useState(false);
  const [selectedAddressId, setSelectedAddressId] = useState<string>("");
  const [surpriseEnabled, setSurpriseEnabled] = useState(false);
  const [surpriseAnonymous, setSurpriseAnonymous] = useState(false);
  const [surpriseMessage, setSurpriseMessage] = useState("");
  const [surpriseAutoNotify, setSurpriseAutoNotify] = useState(true);
  const [paymentRequestNote, setPaymentRequestNote] = useState("");
  const [pendingOrderForCheckout, setPendingOrderForCheckout] = useState<ShoppingOrder | null>(null);
  const [pendingOrderForPaymentReq, setPendingOrderForPaymentReq] = useState<ShoppingOrder | null>(null);
  const [characters, setCharacters] = useState<Character[]>(() => (typeof window !== "undefined" ? loadCharacters() : []));
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [searchInput, setSearchInput] = useState("");
  const [sectionSearchInputs, setSectionSearchInputs] = useState<Record<ShoppingSectionSearchTabId, string>>({
    orders: "",
    cart: "",
    account: "",
  });
  const [selectedCategoryId, setSelectedCategoryId] = useState("all");
  const [recentlyAddedProductId, setRecentlyAddedProductId] = useState<string | null>(null);
  const [cartFeedback, setCartFeedback] = useState<ShoppingCartFeedback | null>(null);
  const [confirmRefreshOpen, setConfirmRefreshOpen] = useState(false);
  const [confirmCheckoutOpen, setConfirmCheckoutOpen] = useState(false);
  const [paymentRequestOpen, setPaymentRequestOpen] = useState(false);
  const [paymentRequestTargets, setPaymentRequestTargets] = useState<Character[]>([]);
  const [selectedPaymentRequestTargetId, setSelectedPaymentRequestTargetId] = useState("");
  const [paymentRequestError, setPaymentRequestError] = useState<string | null>(null);
  const [confirmCartDeleteItemId, setConfirmCartDeleteItemId] = useState<string | null>(null);
  const [walletState, setWalletState] = useState<WalletState>(() => loadWalletState());
  const [familyCards, setFamilyCards] = useState<FamilyCard[]>(() => loadFamilyCards());
  const [selectedPaymentSourceId, setSelectedPaymentSourceId] = useState<string>(WALLET_BALANCE_ACCOUNT_ID);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [blackMarketOpen, setBlackMarketOpen] = useState(false);
  const [blackMarketTransition, setBlackMarketTransition] = useState(false);
  const cartFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cartPulseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const blackMarketTransitionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shoppingScrollRef = useRef<HTMLDivElement | null>(null);
  const scrollRestoreFrameRef = useRef<number | null>(null);
  const wasVisibleRef = useRef(visible);

  useEffect(() => {
    checkPendingSurpriseDeliveries();
    const loadedState = loadShoppingState();
    setState(loadedState);
    const defaultAddr = loadedState.addresses.find(a => a.isDefault) ?? loadedState.addresses[0];
    setSelectedAddressId(defaultAddr?.id ?? "");
    setSurpriseAutoNotify(loadedState.settings.enableSurpriseAutoNotify);
    setCharacters(loadCharacters());
    setSearchInput("");
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (visible && !wasVisibleRef.current) {
      setSearchInput("");
      setCharacters(loadCharacters());
      checkPendingSurpriseDeliveries();
    }
    wasVisibleRef.current = visible;
  }, [visible]);

  useEffect(() => {
    const handleShoppingStateUpdated = () => {
      setState(loadShoppingState());
    };
    window.addEventListener(SHOPPING_STATE_UPDATED_EVENT, handleShoppingStateUpdated);
    return () => window.removeEventListener(SHOPPING_STATE_UPDATED_EVENT, handleShoppingStateUpdated);
  }, []);

  useEffect(() => () => {
    if (cartFeedbackTimerRef.current) {
      clearTimeout(cartFeedbackTimerRef.current);
    }
    if (cartPulseTimerRef.current) {
      clearTimeout(cartPulseTimerRef.current);
    }
    if (blackMarketTransitionTimerRef.current) {
      clearTimeout(blackMarketTransitionTimerRef.current);
    }
    if (scrollRestoreFrameRef.current !== null) {
      window.cancelAnimationFrame(scrollRestoreFrameRef.current);
    }
  }, []);

  useEffect(() => {
    const syncWallet = () => {
      const next = loadWalletState();
      const cards = loadFamilyCards();
      setWalletState(next);
      setFamilyCards(cards);
      setSelectedPaymentSourceId(current => current === WALLET_BALANCE_ACCOUNT_ID
        || next.cards.some(card => card.id === current)
        || cards.some(card => card.id === current)
        ? current
        : WALLET_BALANCE_ACCOUNT_ID);
    };
    syncWallet();
    window.addEventListener(WALLET_UPDATED_EVENT, syncWallet);
    window.addEventListener(FAMILY_CARD_UPDATED_EVENT, syncWallet);
    return () => {
      window.removeEventListener(WALLET_UPDATED_EVENT, syncWallet);
      window.removeEventListener(FAMILY_CARD_UPDATED_EVENT, syncWallet);
    };
  }, []);

  useEffect(() => {
    if (state.orders.length === 0) return;
    const tick = () => {
      const now = Date.now();
      setNowTick(now);
      checkPendingSurpriseDeliveries(now);
    };
    tick();
    const timer = window.setInterval(tick, 30000);
    return () => window.clearInterval(timer);
  }, [state.orders.length]);

  function persist(updater: (current: ShoppingState) => ShoppingState) {
    setState(current => saveShoppingState(updater(current)));
  }

  const activeOrder = useMemo(
    () => state.orders.find(order => order.id === selectedOrderId) ?? null,
    [selectedOrderId, state.orders],
  );

  const cartTotals = useMemo(() => {
    const orderAmount = state.cartItems.reduce(
      (sum, item) => sum + parseShoppingAmount(item.priceLabel) * parseShoppingQuantity(item.quantityLabel),
      0,
    );
    return { orderAmount, totalPayment: orderAmount };
  }, [state.cartItems]);
  const usableFamilyCards = useMemo(
    () => familyCards.filter(card => card.beneficiaryType === "user" && card.status === "active"),
    [familyCards],
  );
  const familyCardIssuerNames = useMemo(
    () => new Map(loadCharacters().map(character => [character.id, character.name])),
    [familyCards],
  );
  const selectedPaymentSource = useMemo(
    () => selectedPaymentSourceId === WALLET_BALANCE_ACCOUNT_ID
      ? {
          kind: "wallet" as const,
          id: WALLET_BALANCE_ACCOUNT_ID,
          title: "余额支付",
          balance: getWalletBalance(walletState),
          description: "红包、转账也默认使用余额",
        }
      : (() => {
          const familyCard = usableFamilyCards.find(item => item.id === selectedPaymentSourceId);
          if (familyCard) {
            const issuerName = familyCard.issuerType === "character"
              ? familyCardIssuerNames.get(familyCard.issuerId) || "TA"
              : "自己";
            return {
              kind: "family" as const,
              card: familyCard,
              id: familyCard.id,
              title: familyCard.label,
              balance: Math.max(0, familyCard.monthlyLimit - familyCard.usedThisPeriod),
              description: `${issuerName}的亲属卡 · 本月剩余额度`,
            };
          }
          const card = walletState.cards.find(item => item.id === selectedPaymentSourceId) ?? walletState.cards[0];
          return card
            ? {
                kind: "wallet" as const,
                id: card.id,
                title: card.title,
                balance: card.balance,
                description: `${getWalletCardDisplayNumber(card.maskedNumber)} · 银行卡`,
              }
            : null;
        })(),
    [selectedPaymentSourceId, walletState, usableFamilyCards, familyCardIssuerNames],
  );
  const activeMode: ShoppingMode = state.settings.activeMode;
  const activeRegion = useMemo(
    () => resolveShoppingRegion(state.settings.activeRegionId, state.settings.customRegionName, state.settings.customCurrencySymbol),
    [state.settings.activeRegionId, state.settings.customRegionName, state.settings.customCurrencySymbol],
  );
  const activeCategoryConfigs: ShoppingCategoryConfig[] = activeMode === "takeout"
    ? state.settings.takeoutCategories
    : state.settings.mallCategories;
  const activeCatalog = activeMode === "takeout" ? state.takeoutCatalog : state.catalog;
  const activeSearchResult = activeMode === "takeout" ? state.takeoutSearchResult : state.searchResult;

  const selectedAddress = useMemo(() => {
    if (state.addresses.length === 0) return null;
    return state.addresses.find(addr => addr.id === selectedAddressId)
      ?? state.addresses.find(addr => addr.isDefault)
      ?? state.addresses[0]
      ?? null;
  }, [selectedAddressId, state.addresses]);

  const cartOrderMode: ShoppingMode = useMemo(() => {
    if (state.cartItems.length === 0) return activeMode;
    const takeoutCount = state.cartItems.filter(item => item.mode === "takeout").length;
    return takeoutCount > state.cartItems.length / 2 ? "takeout" : "mall";
  }, [activeMode, state.cartItems]);

  const cartDeliveryPreview = useMemo(() => {
    return estimateShoppingDelivery({
      orderId: `preview_${cartOrderMode}_${activeRegion.id}_${selectedAddress?.id ?? "none"}`,
      orderedAt: new Date(nowTick),
      settings: state.settings,
      mode: cartOrderMode,
      mallRegionId: activeRegion.id,
      address: addressToSnapshot(selectedAddress),
    });
  }, [activeRegion.id, cartOrderMode, nowTick, selectedAddress, state.settings]);

  const checkoutPayableAmount = pendingOrderForCheckout
    ? parseShoppingAmount(pendingOrderForCheckout.totalLabel)
    : cartTotals.totalPayment;
  const checkoutCurrencySymbol = pendingOrderForCheckout?.currencySymbol || activeRegion.currencySymbol;
  const selectedPaymentSourceCanPay = Boolean(selectedPaymentSource && selectedPaymentSource.balance >= checkoutPayableAmount);

  const savedIds = useMemo(() => new Set(state.savedItems.map(item => item.id)), [state.savedItems]);
  const cartIds = useMemo(() => new Set(state.cartItems.map(item => item.id)), [state.cartItems]);
  const loading = loadingTask !== null;
  const loadingLabel = loadingTask === "search"
    ? (activeMode === "takeout" ? "正在搜索附近外卖" : "正在搜索新物品")
    : loadingTask === "category"
      ? "正在局部刷新分类"
      : (activeMode === "takeout" ? "正在刷新外卖频道" : "正在刷新商城推荐");
  const catalogCategories: ShoppingCategory[] = activeCatalog.categories.length > 0
    ? activeCatalog.categories
    : activeCatalog.recommendations.length > 0
      ? [{ id: "featured", title: "精选推荐", subtitle: "为你推荐", items: activeCatalog.recommendations }]
      : [];
  const visibleCatalogCategories = selectedCategoryId === "all"
    ? catalogCategories
    : catalogCategories.filter(category => category.id === selectedCategoryId || category.title === selectedCategoryId);
  const selectedCategoryConfig = useMemo(
    () => activeCategoryConfigs.find(category => category.id === selectedCategoryId || category.title === selectedCategoryId) ?? null,
    [activeCategoryConfigs, selectedCategoryId],
  );
  const searchResultProducts = activeSearchResult?.items ?? [];
  const allCatalogProducts = mergeShoppingProducts(searchResultProducts, catalogCategories.flatMap(category => category.items));
  const normalizedHomeSearchQuery = normalizeShoppingSearchValue(searchInput);
  const filteredAllCatalogProducts = normalizedHomeSearchQuery
    ? allCatalogProducts.filter(item => productMatchesSearch(item, normalizedHomeSearchQuery))
    : allCatalogProducts;
  const hasSearchResults = Boolean(activeSearchResult?.items.length);
  const hasVisibleSearchResults = selectedCategoryId === "search" && hasSearchResults;
  const hasVisibleHomeProducts = selectedCategoryId === "all"
    ? filteredAllCatalogProducts.length > 0
    : visibleCatalogCategories.some(category => category.items.length > 0);
  const hasVisibleHomeContent = hasVisibleSearchResults || hasVisibleHomeProducts;
  const selectedCategoryLabel = selectedCategoryId === "all"
    ? "全部"
    : selectedCategoryId === "search"
      ? `搜索：${activeSearchResult?.query ?? ""}`
      : selectedCategoryConfig?.title ?? "该分类";
  const emptyHomeTitle = selectedCategoryId === "all"
    ? normalizedHomeSearchQuery
      ? `暂无“${searchInput.trim()}”相关已有${activeMode === "takeout" ? "外卖" : "商品"}`
      : activeMode === "takeout" ? "暂无外卖餐品" : "暂无商品内容"
    : selectedCategoryId === "search"
      ? `暂无“${activeSearchResult?.query ?? searchInput.trim()}”相关结果`
      : `暂无「${selectedCategoryLabel}」商品`;
  const emptyHomeHint = selectedCategoryId === "search"
    ? "可换个关键词搜索，或点刷新生成分类推荐"
    : selectedCategoryId === "all"
      ? normalizedHomeSearchQuery
        ? "可点击搜索生成相关商品，或换个关键词"
        : activeMode === "takeout" ? "可搜奶茶、烧烤，或点右下角刷新外卖频道" : "可搜索商品，或点右下角刷新分类推荐"
      : "可直接点击上方「仅刷新本分类」局部生成该分类商品";
  const activeOrderShipping = activeOrder ? resolveOrderShipping(activeOrder, nowTick) : null;
  const normalizedCartSearchQuery = normalizeShoppingSearchValue(sectionSearchInputs.cart);
  const normalizedOrderSearchQuery = normalizeShoppingSearchValue(sectionSearchInputs.orders);
  const normalizedSavedSearchQuery = normalizeShoppingSearchValue(sectionSearchInputs.account);
  const filteredCartItems = useMemo(
    () => state.cartItems.filter(item => productMatchesSearch(item, normalizedCartSearchQuery)),
    [normalizedCartSearchQuery, state.cartItems],
  );
  const filteredOrders = useMemo(
    () => state.orders.filter(order => orderMatchesSearch(order, normalizedOrderSearchQuery, nowTick)),
    [normalizedOrderSearchQuery, nowTick, state.orders],
  );
  const filteredSavedItems = useMemo(
    () => state.savedItems.filter(item => productMatchesSearch(item, normalizedSavedSearchQuery)),
    [normalizedSavedSearchQuery, state.savedItems],
  );

  useEffect(() => {
    onBusyChange?.(loading);
    if (!visible && !loading) {
      onIdle?.();
    }
  }, [loading, visible, onBusyChange, onIdle]);

  function resetShoppingScroll() {
    const scrollEl = shoppingScrollRef.current;
    if (!scrollEl) return;
    if (scrollRestoreFrameRef.current !== null) {
      window.cancelAnimationFrame(scrollRestoreFrameRef.current);
      scrollRestoreFrameRef.current = null;
    }
    scrollEl.style.overflowY = "hidden";
    scrollEl.scrollTop = 0;
    scrollRestoreFrameRef.current = window.requestAnimationFrame(() => {
      scrollRestoreFrameRef.current = null;
      scrollEl.style.removeProperty("overflow-y");
    });
  }

  useLayoutEffect(() => {
    resetShoppingScroll();
  }, [selectedTab]);

  function selectShoppingTab(tabId: ShoppingTabId) {
    resetShoppingScroll();
    setTranslationPreview(null);
    setSelectedTab(tabId);
  }

  function switchMode(nextMode: ShoppingMode) {
    if (nextMode === activeMode) return;
    persist(current => ({
      ...current,
      settings: { ...current.settings, activeMode: nextMode },
    }));
    setSelectedCategoryId("all");
    setSearchInput("");
    setError(null);
  }

  function switchRegion(nextRegionId: ShoppingRegionId) {
    persist(current => ({
      ...current,
      settings: { ...current.settings, activeRegionId: nextRegionId },
    }));
    setRegionPickerOpen(false);
  }

  async function handleRefresh() {
    if (loading) return;
    setLoadingTask("refresh");
    setError(null);
    setDebugRawOutput(null);
    const prompt = activeMode === "takeout" ? state.settings.takeoutRefreshPrompt : state.settings.refreshPrompt;
    const result = await generateShoppingCatalog(prompt, {
      mode: activeMode,
      region: activeRegion,
      categories: activeCategoryConfigs,
    });
    if (result.catalog) {
      const nowIso = new Date().toISOString();
      persist(current => activeMode === "takeout"
        ? { ...current, takeoutCatalog: result.catalog!, takeoutGeneratedAt: nowIso }
        : { ...current, catalog: result.catalog!, generatedAt: nowIso });
      setSelectedProduct(null);
      setSelectedOrderId(null);
      setTranslationPreview(null);
    }
    setError(result.error ?? null);
    setDebugRawOutput(result.rawOutput ?? null);
    setLoadingTask(null);
    setLoaded(true);
  }

  async function handleRefreshSingleCategory(categoryConfig: ShoppingCategoryConfig) {
    if (loading) return;
    setLoadingTask("category");
    setRefreshingCategoryId(categoryConfig.id);
    setError(null);
    setDebugRawOutput(null);
    const result = await generateShoppingCategoryItems(categoryConfig, {
      mode: activeMode,
      region: activeRegion,
    });
    if (result.category) {
      const updatedCat = result.category;
      persist(current => {
        const targetCatalog = activeMode === "takeout" ? current.takeoutCatalog : current.catalog;
        const exists = targetCatalog.categories.some(c => c.id === updatedCat.id || c.title === updatedCat.title);
        const nextCategories = exists
          ? targetCatalog.categories.map(c => (c.id === updatedCat.id || c.title === updatedCat.title ? updatedCat : c))
          : [...targetCatalog.categories, updatedCat];
        const nextCatalog = {
          categories: nextCategories,
          recommendations: nextCategories.flatMap(c => c.items),
        };
        return activeMode === "takeout"
          ? { ...current, takeoutCatalog: nextCatalog }
          : { ...current, catalog: nextCatalog };
      });
    }
    setError(result.error ?? null);
    setDebugRawOutput(result.rawOutput ?? null);
    setLoadingTask(null);
    setRefreshingCategoryId(null);
    setLoaded(true);
  }

  function enterBlackMarketFromSearch() {
    if (blackMarketTransition) return;
    if (blackMarketTransitionTimerRef.current) {
      clearTimeout(blackMarketTransitionTimerRef.current);
    }
    setBlackMarketTransition(true);
    setSelectedCategoryId("all");
    setSelectedProduct(null);
    setSelectedOrderId(null);
    setTranslationPreview(null);
    setError(null);
    setDebugRawOutput(null);
    blackMarketTransitionTimerRef.current = setTimeout(() => {
      setSearchInput("");
      setBlackMarketTransition(false);
      setBlackMarketOpen(true);
      blackMarketTransitionTimerRef.current = null;
    }, 920);
  }

  async function handleSearch(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const query = searchInput.trim();
    if (!query || loading || blackMarketTransition) return;
    if (activeMode === "mall" && isBlackMarketSearchTrigger(query)) {
      enterBlackMarketFromSearch();
      return;
    }
    setLoadingTask("search");
    setError(null);
    setDebugRawOutput(null);
    const prompt = activeMode === "takeout" ? state.settings.takeoutSearchPrompt : state.settings.searchPrompt;
    const result = await generateShoppingSearchResults(query, prompt, {
      mode: activeMode,
      region: activeRegion,
      categories: activeCategoryConfigs,
    });
    if (result.result) {
      persist(current => activeMode === "takeout"
        ? { ...current, takeoutSearchResult: result.result! }
        : { ...current, searchResult: result.result! });
      setSelectedCategoryId("search");
      setSelectedProduct(null);
      setSelectedOrderId(null);
      setTranslationPreview(null);
    }
    setError(result.error ?? null);
    setDebugRawOutput(result.rawOutput ?? null);
    setLoadingTask(null);
    setLoaded(true);
  }

  function handleSaveSettings(nextSettings: ShoppingSettings) {
    persist(current => ({
      ...current,
      settings: nextSettings,
    }));
    setSurpriseAutoNotify(nextSettings.enableSurpriseAutoNotify);
  }

  function handleSaveAddresses(nextAddresses: ShoppingAddress[]) {
    persist(current => ({
      ...current,
      addresses: nextAddresses,
    }));
    if (nextAddresses.length > 0 && !nextAddresses.some(a => a.id === selectedAddressId)) {
      const def = nextAddresses.find(a => a.isDefault) ?? nextAddresses[0];
      setSelectedAddressId(def?.id ?? "");
    }
  }

  function clearAllShoppingTraces() {
    // 保留设置与地址簿，其余全部重置：商城/外卖目录、搜索结果、收藏与喜欢、购物车、订单
    persist(current => ({
      ...createDefaultShoppingState(),
      settings: current.settings,
      addresses: current.addresses,
    }));
    setSelectedProduct(null);
    setSelectedOrderId(null);
    setSelectedTab("home");
    setSelectedCategoryId("all");
    setSectionSearchInputs({ orders: "", cart: "", account: "" });
    setClearConfirmOpen(false);
  }

  function openPromptSettings() {
    setPromptOpen(true);
  }

  function toggleSave(product: ShoppingProductDetail | ShoppingProduct) {
    const item = baseProduct(product);
    persist(current => {
      const exists = current.savedItems.some(saved => saved.id === item.id);
      return {
        ...current,
        savedItems: exists
          ? current.savedItems.filter(saved => saved.id !== item.id)
          : [{ ...item, tagLabel: "收藏" }, ...current.savedItems],
      };
    });
  }

  function addToCart(product: ShoppingProductDetail | ShoppingProduct) {
    const item = baseProduct(product);
    persist(current => {
      const exists = current.cartItems.find(cartItem => cartItem.id === item.id);
      return {
        ...current,
        cartItems: exists
          ? current.cartItems.map(cartItem => cartItem.id === item.id
            ? { ...cartItem, quantityLabel: cartQuantityLabel(parseShoppingQuantity(cartItem.quantityLabel) + 1) }
            : cartItem)
          : [productAsCartItem(item), ...current.cartItems],
      };
    });
    if (cartFeedbackTimerRef.current) {
      clearTimeout(cartFeedbackTimerRef.current);
    }
    if (cartPulseTimerRef.current) {
      clearTimeout(cartPulseTimerRef.current);
    }
    setRecentlyAddedProductId(item.id);
    setCartFeedback({
      id: Date.now(),
    });
    cartPulseTimerRef.current = setTimeout(() => {
      setRecentlyAddedProductId(current => current === item.id ? null : current);
    }, 650);
    cartFeedbackTimerRef.current = setTimeout(() => {
      setCartFeedback(null);
    }, 1700);
  }

  function changeCartQuantity(itemId: string, delta: number) {
    persist(current => ({
      ...current,
      cartItems: current.cartItems
        .map(item => {
          if (item.id !== itemId) return item;
          const quantity = parseShoppingQuantity(item.quantityLabel) + delta;
          return { ...item, quantityLabel: cartQuantityLabel(quantity) };
        })
        .filter(item => parseShoppingQuantity(item.quantityLabel) > 0),
    }));
  }

  function removeCartItem(itemId: string) {
    persist(current => ({
      ...current,
      cartItems: current.cartItems.filter(item => item.id !== itemId),
    }));
  }

  function confirmRemoveCartItem() {
    if (!confirmCartDeleteItemId) return;
    removeCartItem(confirmCartDeleteItemId);
    setConfirmCartDeleteItemId(null);
  }

  function syncSurpriseDefaultsForAddress(addr?: ShoppingAddress | null) {
    if (addr?.ownerType === "character" && addr.characterId) {
      setSurpriseEnabled(true);
    } else {
      setSurpriseEnabled(false);
    }
    setSurpriseAnonymous(false);
    setSurpriseMessage("");
    setSurpriseAutoNotify(state.settings.enableSurpriseAutoNotify);
  }

  function openCheckoutSheet(existingOrder?: ShoppingOrder) {
    if (!existingOrder && state.cartItems.length === 0) return;
    const nextWalletState = loadWalletState();
    setWalletState(nextWalletState);
    setSelectedPaymentSourceId(WALLET_BALANCE_ACCOUNT_ID);
    setPendingOrderForCheckout(existingOrder ?? null);
    if (!existingOrder) {
      syncSurpriseDefaultsForAddress(selectedAddress);
    }
    setPaymentError(null);
    setConfirmCheckoutOpen(true);
  }

  function openPaymentRequestSheet(existingOrder?: ShoppingOrder) {
    if (!existingOrder && state.cartItems.length === 0) return;
    const targets = loadCharacters();
    setCharacters(targets);
    setPaymentRequestTargets(targets);
    setSelectedPaymentRequestTargetId(targets[0]?.id ?? "");
    setPendingOrderForPaymentReq(existingOrder ?? null);
    setPaymentRequestNote(existingOrder?.paymentRequestNote ?? "");
    setPaymentRequestError(null);
    setPaymentRequestOpen(true);
  }

  function sendPaymentRequest() {
    const reRequestOrder = pendingOrderForPaymentReq;
    if (!reRequestOrder && state.cartItems.length === 0) return;
    const target = paymentRequestTargets.find(item => item.id === selectedPaymentRequestTargetId);
    if (!target) {
      setPaymentRequestError("请选择代付对象。");
      return;
    }
    const paymentRequestedAt = new Date().toISOString();
    const paymentRequestId = createShoppingPaymentRequestId();
    const trimmedNote = paymentRequestNote.trim();
    const addressSnapshot = reRequestOrder?.address ?? addressToSnapshot(selectedAddress);
    const orderAmount = reRequestOrder ? parseShoppingAmount(reRequestOrder.totalLabel) : cartTotals.totalPayment;
    const order: ShoppingOrder = reRequestOrder
      ? {
          ...reRequestOrder,
          statusLabel: "待代付",
          note: trimmedNote ? `已向 ${target.name} 发起代付请求：${trimmedNote}` : `已向 ${target.name} 发起代付请求。`,
          paymentStatus: "payment_requested",
          paymentRequestId,
          paymentRequestNote: trimmedNote || undefined,
          payerCharacterId: target.id,
          payerCharacterName: target.name,
          paymentRequestedAt,
          paymentDeclinedAt: undefined,
        }
      : buildOrderFromCart(
          state.cartItems,
          formatShoppingAmount(cartTotals.totalPayment, activeRegion.currencySymbol),
          state.settings,
          {
            mode: cartOrderMode,
            region: activeRegion,
            address: addressSnapshot,
            statusLabel: "待代付",
            note: trimmedNote ? `已向 ${target.name} 发起代付请求：${trimmedNote}` : `已向 ${target.name} 发起代付请求。`,
            skipShipping: true,
            paymentStatus: "payment_requested",
            paymentRequestId,
            paymentRequestNote: trimmedNote || undefined,
            payerCharacterId: target.id,
            payerCharacterName: target.name,
            paymentRequestedAt,
          },
        );
    const requestItems = buildShoppingPaymentRequestItems(order.items);
    const requestItemsText = formatShoppingPaymentRequestItems(requestItems);
    const amountLabel = formatShoppingPaymentAmountForHistory(orderAmount);
    const chatSession = createOrGetSession(target.id);
    const modeTag = order.mode === "takeout" ? "外卖代付" : "代付请求";
    pushChatMessage({
      sessionId: chatSession.id,
      role: "user",
      content: trimmedNote,
      mediaType: "payment_request",
      mediaData: {
        amount: orderAmount,
        paymentRequestAmountLabel: amountLabel,
        paymentRequestId,
        shoppingOrderId: order.id,
        paymentRequestItems: requestItems,
        paymentRequestItemsText: requestItemsText,
        paymentRequestSummary: `${order.mode === "takeout" ? "[外卖] " : ""}${order.summary}`,
        paymentPayerId: target.id,
        paymentPayerName: target.name,
        paymentRequestedAt,
        label: trimmedNote || modeTag,
        status: "pending",
      },
    });
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId: chatSession.id } }));
    }
    persist(current => ({
      ...current,
      orders: reRequestOrder
        ? current.orders.map(item => (item.id === order.id ? order : item))
        : [order, ...current.orders],
      cartItems: reRequestOrder ? current.cartItems : [],
    }));
    setSelectedTab("orders");
    setSelectedOrderId(order.id);
    setPendingOrderForPaymentReq(null);
    setPaymentRequestOpen(false);
    setPaymentRequestError(null);
  }

  function handleCheckout() {
    const existingOrder = pendingOrderForCheckout;
    if (!existingOrder && state.cartItems.length === 0) return;
    const paymentSource = selectedPaymentSource;
    if (!paymentSource) {
      setPaymentError("请选择付款方式。");
      return;
    }
    const now = new Date();
    const addressSnapshot = existingOrder?.address ?? addressToSnapshot(selectedAddress);
    const targetCharacter = !existingOrder && selectedAddress?.ownerType === "character" && selectedAddress.characterId
      ? characters.find(c => c.id === selectedAddress.characterId)
      : null;
    const surpriseMeta: ShoppingSurpriseMeta | undefined = !existingOrder && surpriseEnabled && targetCharacter
      ? {
          enabled: true,
          targetCharacterId: targetCharacter.id,
          targetCharacterName: targetCharacter.name,
          anonymous: surpriseAnonymous,
          giftMessage: surpriseMessage.trim() || undefined,
          autoNotifyChat: surpriseAutoNotify,
        }
      : undefined;

    const baseOrder: ShoppingOrder = existingOrder
      ? (() => {
          const estimate = estimateShoppingDelivery({
            orderId: existingOrder.id,
            orderedAt: now,
            settings: state.settings,
            mode: existingOrder.mode,
            mallRegionId: existingOrder.regionId,
            address: existingOrder.address,
          });
          return {
            ...existingOrder,
            statusLabel: existingOrder.mode === "takeout" ? "等待出餐" : "待发货",
            shippingTimeline: estimate.timeline,
            estimatedMinutes: estimate.totalMinutes,
            isCrossBorder: estimate.isCrossBorder,
            paymentStatus: "paid_by_user",
          };
        })()
      : buildOrderFromCart(
          state.cartItems,
          formatShoppingAmount(cartTotals.totalPayment, activeRegion.currencySymbol),
          state.settings,
          {
            mode: cartOrderMode,
            region: activeRegion,
            address: addressSnapshot,
            surprise: surpriseMeta,
            paymentStatus: "paid_by_user",
          },
        );

    const payable = existingOrder ? parseShoppingAmount(existingOrder.totalLabel) : cartTotals.totalPayment;
    const payTitle = baseOrder.mode === "takeout" ? "外卖付款" : "购物付款";
    let paymentCardLabel = "";
    let paymentTransactionId = "";
    if (paymentSource.kind === "family") {
      const familyCard = paymentSource.card;
      const result = spendWithFamilyCard(
        familyCard.id,
        payable,
        payTitle,
        `${baseOrder.mode === "takeout" ? "外卖" : "购物"}订单：${baseOrder.summary}`,
        baseOrder.mode === "takeout" ? "外卖" : "购物",
      );
      if (!result.ok) {
        setWalletState(loadWalletState());
        setFamilyCards(loadFamilyCards());
        setPaymentError(result.error ?? "亲属卡扣款失败。");
        return;
      }
      setWalletState(loadWalletState());
      setFamilyCards(loadFamilyCards());
      paymentCardLabel = `${familyCard.label}（亲属卡）`;
      paymentTransactionId = result.transactionId ?? "";
    } else {
      const paymentResult = payWithWalletAccount({
        accountId: paymentSource.id,
        amount: payable,
        title: payTitle,
        detail: `${baseOrder.mode === "takeout" ? "外卖" : "购物"}订单：${baseOrder.summary}`,
        category: baseOrder.mode === "takeout" ? "外卖" : "购物",
        relatedOrderId: baseOrder.id,
      });
      if (!paymentResult.ok || !paymentResult.transaction) {
        setWalletState(paymentResult.state);
        setPaymentError(paymentResult.error ?? "付款失败。");
        return;
      }
      setWalletState(paymentResult.state);
      paymentCardLabel = paymentSource.id === WALLET_BALANCE_ACCOUNT_ID
        ? "余额支付"
        : `${paymentSource.title}（${paymentSource.description.replace(" · 银行卡", "")}）`;
      paymentTransactionId = paymentResult.transaction.id;
    }
    const paidOrder: ShoppingOrder = {
      ...baseOrder,
      paymentCardId: paymentSource.id,
      paymentCardLabel,
      paymentTransactionId,
      paidAt: now.toISOString(),
    };
    persist(current => ({
      ...current,
      orders: existingOrder
        ? current.orders.map(item => (item.id === paidOrder.id ? paidOrder : item))
        : [paidOrder, ...current.orders],
      cartItems: existingOrder ? current.cartItems : [],
    }));
    setSelectedTab("orders");
    setSelectedOrderId(paidOrder.id);
    setPendingOrderForCheckout(null);
    setPaymentError(null);
    setConfirmCheckoutOpen(false);
  }

  function openProduct(product: ShoppingProduct | ShoppingCartItem | ShoppingOrder["items"][number], defaults?: { tagLabel?: string; detailLabel?: string }) {
    setTranslationPreview(null);
    setSelectedProduct(toProductDetail(product, defaults));
  }

  function renderShoppingCardText(text: string) {
    const normalized = normalizeCheckPhoneText(text);
    const bilingual = splitBilingualText(normalized);
    if (!bilingual) return <span className="cp-shopping-card-title-original">{normalized}</span>;
    const openTranslation = () => setTranslationPreview(bilingual);
    return (
      <span className="cp-shopping-card-title-line">
        <span className="cp-shopping-card-title-original">{bilingual.original}</span>
        <span
          className="cp-shopping-card-title-translate"
          role="button"
          tabIndex={0}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            openTranslation();
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            event.stopPropagation();
            openTranslation();
          }}
        >
          中文
        </span>
      </span>
    );
  }

  const topSubtitle = selectedProduct
    ? selectedProduct.tagLabel
    : activeOrder
      ? activeOrderShipping?.statusLabel ?? activeOrder.statusLabel
      : "分类推荐与心动清单";

  const backAction = selectedProduct
    ? () => {
      setTranslationPreview(null);
      setSelectedProduct(null);
    }
    : activeOrder
      ? () => {
        setTranslationPreview(null);
        setSelectedOrderId(null);
      }
      : () => onClose(loading);

  const selectedProductRecentlyAdded = Boolean(selectedProduct && recentlyAddedProductId === selectedProduct.id);

  function ProductCard({ item, compact = false }: { item: ShoppingProduct; compact?: boolean }) {
    const isSaved = savedIds.has(item.id);
    const inCart = cartIds.has(item.id);
    const recentlyAdded = recentlyAddedProductId === item.id;
    const handleOpen = () => openProduct(item);
    return (
      <div
        role="button"
        tabIndex={0}
        onClick={handleOpen}
        onKeyDown={(event) => {
          if (event.key !== "Enter" && event.key !== " ") return;
          event.preventDefault();
          handleOpen();
        }}
        style={{
          minWidth: 0,
          maxWidth: "100%",
          boxSizing: "border-box",
          background: "#fff",
          borderRadius: "16px",
          padding: "12px",
          display: "flex",
          flexDirection: "column",
          textAlign: "left",
          border: "none",
          boxShadow: "0 4px 20px rgba(0,0,0,0.03)",
          position: "relative",
          cursor: "pointer",
        }}
      >
        <button
          type="button"
          aria-label={isSaved ? "取消收藏" : "收藏"}
          onClick={(event) => {
            event.stopPropagation();
            toggleSave(item);
          }}
          style={{
            position: "absolute",
            top: "12px",
            right: "12px",
            zIndex: 2,
            background: isSaved ? "#1c1c1e" : "#fff",
            border: isSaved ? "1px solid #1c1c1e" : "1px solid #e8e8eb",
            borderRadius: "50%",
            width: "30px",
            height: "30px",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            color: isSaved ? "#fff" : "#71717a",
            boxShadow: "0 2px 8px rgba(0,0,0,0.05)",
          }}
        >
          <Heart size={15} fill={isSaved ? "white" : "none"} />
        </button>
        <div style={{ width: "100%", height: compact ? "92px" : "120px", background: "#f5f5f5", borderRadius: "12px", marginBottom: "12px", display: "flex", alignItems: "center", justifyContent: "center", fontSize: compact ? "30px" : "34px" }}>
          {item.previewIcon}
        </div>
        <strong style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "#222", fontWeight: 600, marginBottom: "4px", display: "block", width: "100%", minWidth: 0 }}>
          {renderShoppingCardText(item.title)}
        </strong>
        <div style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#888", marginBottom: item.etaLabel || item.deliveryFeeLabel ? "4px" : "8px" }}>{item.merchantLabel}</div>
        {(item.etaLabel || item.deliveryFeeLabel) && (
          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap", fontSize: "calc(10px*var(--app-text-scale,1))", color: "#3f3f46", marginBottom: "8px" }}>
            {item.etaLabel && <span style={{ background: "#f2f2f4", padding: "1px 6px", borderRadius: "6px" }}>🛵 {item.etaLabel}</span>}
            {item.deliveryFeeLabel && <span style={{ color: "#71717a" }}>{item.deliveryFeeLabel}</span>}
          </div>
        )}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: "auto" }}>
          <span style={{ fontSize: "calc(14px*var(--app-text-scale,1))", color: "#222", fontWeight: "bold" }}>{item.priceLabel}</span>
          <button
            type="button"
            aria-label={recentlyAdded ? "已加入购物车" : inCart ? "再次加入购物车" : "加入购物车"}
            onClick={(event) => {
              event.stopPropagation();
              addToCart(item);
            }}
            style={{
              background: recentlyAdded ? "#18181b" : inCart ? "#3f3f46" : "#1c1c1e",
              color: "#fff",
              width: "26px",
              height: "26px",
              borderRadius: "50%",
              border: "none",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              transform: recentlyAdded ? "scale(1.14)" : "scale(1)",
              transition: "background 160ms ease, transform 180ms ease",
            }}
          >
            {recentlyAdded ? <Check size={16} strokeWidth={3} /> : <Plus size={16} />}
          </button>
        </div>
      </div>
    );
  }

  if (blackMarketOpen) {
    return <BlackMarketApp onClose={() => setBlackMarketOpen(false)} />;
  }

  return (
    <div className="cp-shopping-module" style={{ background: "#f4f5f6", fontFamily: "sans-serif" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", height: "var(--page-header-content-height, 42px)", marginTop: "var(--page-header-safe-top, 48px)", padding: "1px 24px" }}>
        {!selectedProduct && !activeOrder && selectedTab === "home" ? (
          <>
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <button type="button" aria-label="返回" onClick={backAction} style={{ width: "40px", height: "40px", borderRadius: "50%", border: "1px solid #eaeaea", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", color: "#333" }}>
                <ChevronLeft size={22} strokeWidth={2.5} />
              </button>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#888" }}>{activeRegion.flag} {activeRegion.name} · {activeRegion.currencySymbol}</span>
                <strong style={{ fontSize: "calc(17px*var(--app-text-scale,1))", color: "#222", lineHeight: 1.15 }}>{activeMode === "takeout" ? "Takeout" : "Shopping"}</strong>
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
              <button type="button" aria-label="收货地址簿" onClick={() => setAddressBookOpen(true)} style={{ width: "38px", height: "38px", borderRadius: "50%", border: "1px solid #eaeaea", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", color: "#333" }}>
                <MapPin size={17} strokeWidth={2.2} />
              </button>
              <button type="button" aria-label="清空购物痕迹" onClick={() => setClearConfirmOpen(true)} style={{ width: "38px", height: "38px", borderRadius: "50%", border: "1px solid #eaeaea", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", color: "#333" }}>
                <Trash2 size={17} strokeWidth={2.2} />
              </button>
              <button type="button" aria-label="购物设置" onClick={() => openPromptSettings()} style={{ width: "38px", height: "38px", borderRadius: "50%", border: "1px solid #eaeaea", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", color: "#333" }}>
                <MoreHorizontal size={20} strokeWidth={2.35} />
              </button>
            </div>
          </>
        ) : (
          <>
            <button type="button" aria-label="返回" onClick={backAction} style={{ width: "40px", height: "40px", borderRadius: "50%", border: "1px solid #eaeaea", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", color: "#333" }}>
              <ChevronLeft size={22} strokeWidth={2.5} />
            </button>
            <div style={{ flex: 1, minWidth: 0, marginLeft: "12px", display: "flex", alignItems: "center", background: "#fff", borderRadius: "20px", padding: "0 14px", height: "40px", color: "#999", fontSize: "calc(13px*var(--app-text-scale,1))", gap: "10px", boxShadow: "0 3px 12px rgba(0,0,0,0.018)" }}>
              <Search size={17} />
              {!selectedProduct && !activeOrder && isShoppingSectionSearchTab(selectedTab) ? (
                <input
                  aria-label={SHOPPING_SECTION_SEARCH_PLACEHOLDERS[selectedTab]}
                  value={sectionSearchInputs[selectedTab]}
                  onChange={event => setSectionSearchInputs(current => ({
                    ...current,
                    [selectedTab]: event.target.value,
                  }))}
                  placeholder={SHOPPING_SECTION_SEARCH_PLACEHOLDERS[selectedTab]}
                  style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", color: "#222", fontSize: "calc(13px*var(--app-text-scale,1))", height: "38px" }}
                />
              ) : (
                <span style={{ flex: 1 }}>{topSubtitle}</span>
              )}
            </div>
          </>
        )}
      </header>

      {loading && (
        <div className="cp-refresh-indicator cp-refresh-indicator--floating" aria-live="polite">
          <span className="cp-refresh-indicator-text">{loadingLabel}</span>
          <span className="cp-refresh-indicator-dots" aria-hidden="true"><i></i><i></i><i></i></span>
        </div>
      )}

      {cartFeedback ? (
        <div key={cartFeedback.id} className="cp-shopping-cart-toast" role="status" aria-live="polite">
          <ShoppingCart size={16} />
          <span>已加入购物车</span>
        </div>
      ) : null}

      {blackMarketTransition ? (
        <div className="cp-shopping-black-market-gate" role="status" aria-live="polite">
          <div className="cp-shopping-black-market-gate-noise" />
          <div className="cp-shopping-black-market-gate-panel">
            <span>SEARCH QUERY ACCEPTED</span>
            <strong data-text="BLACK MARKET">BLACK MARKET</strong>
            <em>&gt; routing through night channel...</em>
          </div>
        </div>
      ) : null}

      <div className="cp-shopping-body">
        {!loaded && <div className="cp-shopping-status">Syncing storefront...</div>}

        {error ? <CheckPhoneDebugErrorCard error={error} debugRawOutput={debugRawOutput} /> : null}

        {!selectedProduct && !activeOrder && (
          <>
            {selectedTab === "home" ? (
              <div style={{ padding: "0 24px", marginTop: "-4px", marginBottom: "14px", display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                  <div style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr", background: "#fff", borderRadius: "18px", padding: "3px", border: "1px solid #ececec" }}>
                    <button
                      type="button"
                      onClick={() => switchMode("mall")}
                      style={{
                        border: "none",
                        borderRadius: "14px",
                        height: "32px",
                        background: activeMode === "mall" ? "#1c1c1e" : "transparent",
                        color: activeMode === "mall" ? "#fff" : "#52525b",
                        fontSize: "calc(12px*var(--app-text-scale,1))",
                        fontWeight: 700,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "5px",
                      }}
                    >
                      <Package size={14} />
                      <span>网购商城</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => switchMode("takeout")}
                      style={{
                        border: "none",
                        borderRadius: "14px",
                        height: "32px",
                        background: activeMode === "takeout" ? "#1c1c1e" : "transparent",
                        color: activeMode === "takeout" ? "#fff" : "#52525b",
                        fontSize: "calc(12px*var(--app-text-scale,1))",
                        fontWeight: 700,
                        display: "inline-flex",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: "5px",
                      }}
                    >
                      <UtensilsCrossed size={14} />
                      <span>外卖频道</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setRegionPickerOpen(true)}
                    style={{
                      flexShrink: 0,
                      height: "38px",
                      padding: "0 12px",
                      borderRadius: "18px",
                      border: "1px solid #ececec",
                      background: "#fff",
                      color: "#333",
                      fontSize: "calc(11.5px*var(--app-text-scale,1))",
                      fontWeight: 600,
                      display: "inline-flex",
                      alignItems: "center",
                      gap: "5px",
                    }}
                  >
                    <Globe size={13} color="#18181b" />
                    <span>{activeRegion.flag} {activeRegion.shortLabel}</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setAddressBookOpen(true)}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "8px",
                    padding: "8px 12px",
                    borderRadius: "14px",
                    border: "1px solid #e8e8eb",
                    background: "#fff",
                    color: "#3f3f46",
                    fontSize: "calc(11.5px*var(--app-text-scale,1))",
                    textAlign: "left",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", minWidth: 0, overflow: "hidden" }}>
                    <MapPin size={14} color="#18181b" style={{ flexShrink: 0 }} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {selectedAddress
                        ? `送至：${selectedAddress.ownerType === "character" ? "🎁 " : ""}${selectedAddress.recipientName} · ${selectedAddress.detail}`
                        : "点击设置收货地址（可添加角色地址发惊喜）"}
                    </span>
                  </span>
                  <span style={{ flexShrink: 0, fontSize: "calc(11px*var(--app-text-scale,1))", color: "#18181b", fontWeight: 600 }}>切换</span>
                </button>

                <form onSubmit={handleSearch} style={{ display: "flex", alignItems: "center", background: "#fff", borderRadius: "22px", padding: "0 8px 0 14px", minHeight: "40px", color: "#999", fontSize: "calc(13px*var(--app-text-scale,1))", gap: "8px", boxShadow: "0 3px 12px rgba(0,0,0,0.018)" }}>
                  <Search size={17} />
                  <input
                    aria-label={activeMode === "takeout" ? "搜索外卖餐品或门店" : "搜索商品"}
                    value={searchInput}
                    onChange={event => {
                      const nextValue = event.target.value;
                      setSearchInput(nextValue);
                      if (selectedCategoryId !== "all") {
                        setSelectedCategoryId("all");
                      }
                    }}
                    placeholder={activeMode === "takeout" ? "搜奶茶、烧烤、附近门店…" : "搜索商品"}
                    disabled={loading || blackMarketTransition}
                    style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", color: "#222", fontSize: "calc(13px*var(--app-text-scale,1))", height: "38px" }}
                  />
                  <button type="submit" disabled={!searchInput.trim() || loading || blackMarketTransition} style={{ border: "none", background: searchInput.trim() && !loading && !blackMarketTransition ? "#1c1c1e" : "#e4e4e7", color: searchInput.trim() && !loading && !blackMarketTransition ? "#fff" : "#71717a", borderRadius: "16px", height: "30px", padding: "0 12px", minWidth: "84px", fontSize: "calc(12px*var(--app-text-scale,1))", fontWeight: 600, whiteSpace: "nowrap" }}>
                    {activeMode === "takeout" ? "搜外卖" : "搜索新物品"}
                  </button>
                </form>
                <div
                  role="tablist"
                  aria-label="商品分类"
                  style={{
                    display: "flex",
                    gap: "8px",
                    overflowX: "auto",
                    margin: "2px -24px 0",
                    padding: "0 24px 2px",
                    scrollbarWidth: "none",
                  }}
                >
                  {[
                    { id: "all", title: "全部" },
                    ...(activeSearchResult?.items.length ? [{ id: "search", title: `搜索：${activeSearchResult.query}` }] : []),
                    ...activeCategoryConfigs,
                  ].map(category => {
                    const active = selectedCategoryId === category.id;
                    return (
                      <button
                        key={category.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setSelectedCategoryId(category.id)}
                        style={{
                          flex: "0 0 auto",
                          minHeight: "34px",
                          border: active ? "1px solid #1c1c1e" : "1px solid #e8e8eb",
                          borderRadius: "17px",
                          background: active ? "#1c1c1e" : "#fff",
                          color: active ? "#fff" : "#3f3f46",
                          padding: "0 14px",
                          fontSize: "calc(12px*var(--app-text-scale,1))",
                          fontWeight: active ? 700 : 600,
                          whiteSpace: "nowrap",
                          maxWidth: category.id === "search" ? "136px" : undefined,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          boxShadow: active ? "0 8px 18px rgba(0,0,0,0.12)" : "0 3px 10px rgba(0,0,0,0.018)",
                          cursor: "pointer",
                        }}
                      >
                        {category.title}
                      </button>
                    );
                  })}
                </div>
                {selectedCategoryConfig && (
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", padding: "8px 12px", borderRadius: "14px", background: "#fff", border: "1px solid #e8e8eb" }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                        <strong style={{ fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#18181b" }}>{selectedCategoryConfig.title}</strong>
                        {selectedCategoryConfig.customPrompt?.trim() && (
                          <span style={{ fontSize: "calc(10px*var(--app-text-scale,1))", background: "#f2f2f4", color: "#27272a", padding: "1px 6px", borderRadius: "8px", fontWeight: 600 }}>自定义提示词</span>
                        )}
                      </div>
                      <div style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#71717a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {selectedCategoryConfig.subtitle || "支持局部刷新本分类，不覆盖其他分类"}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => void handleRefreshSingleCategory(selectedCategoryConfig)}
                      style={{
                        flexShrink: 0,
                        border: "1px solid #e4e4e7",
                        background: "#f2f2f4",
                        color: "#18181b",
                        borderRadius: "14px",
                        padding: "6px 10px",
                        fontSize: "calc(11.5px*var(--app-text-scale,1))",
                        fontWeight: 600,
                        display: "inline-flex",
                        alignItems: "center",
                        gap: "5px",
                        cursor: loading ? "default" : "pointer",
                      }}
                    >
                      <RefreshCw size={12} className={refreshingCategoryId === selectedCategoryConfig.id ? "cp-spin" : ""} />
                      <span>仅刷新本分类</span>
                    </button>
                  </div>
                )}
              </div>
            ) : null}

            {loaded && selectedTab === "home" && !hasVisibleHomeContent && !loading && !error ? (
              <div className="cp-shopping-status cp-empty-copy">
                <p>{emptyHomeTitle}</p>
                <span className="cp-shopping-hint">{emptyHomeHint}</span>
              </div>
            ) : null}

            <div
              key={selectedTab}
              ref={shoppingScrollRef}
              className="cp-shopping-scroll"
              style={{ padding: "0 24px 120px", display: "flex", flexDirection: "column", gap: "32px", marginTop: selectedTab === "home" ? 0 : "8px" }}
            >
              {selectedTab === "home" && hasVisibleHomeContent ? (
                <>
                  {hasVisibleSearchResults && activeSearchResult?.items.length ? (
                    <section>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "16px" }}>
                        {activeSearchResult.items.map(item => <ProductCard key={item.id} item={item} />)}
                      </div>
                    </section>
                  ) : null}

                  {selectedCategoryId === "all" && filteredAllCatalogProducts.length > 0 ? (
                    <section>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "16px" }}>
                        {filteredAllCatalogProducts.map(item => <ProductCard key={item.id} item={item} />)}
                      </div>
                    </section>
                  ) : null}

                  {selectedCategoryId !== "all" && selectedCategoryId !== "search" ? visibleCatalogCategories.filter(category => category.items.length > 0).map(category => (
                    <section key={category.id}>
                      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", marginBottom: "16px", gap: "12px" }}>
                        <div style={{ minWidth: 0 }}>
                          <h2 style={{ fontSize: "calc(19px*var(--app-text-scale,1))", fontWeight: "bold", color: "#222", margin: "0 0 4px 4px" }}>{category.title}</h2>
                          <p style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#999", margin: "0 0 0 4px", lineHeight: 1.35 }}>{category.subtitle}</p>
                        </div>
                        <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#71717a", fontWeight: 500, whiteSpace: "nowrap", paddingTop: "3px" }}>{category.items.length}</span>
                      </div>
                      <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "16px" }}>
                        {category.items.map(item => <ProductCard key={item.id} item={item} />)}
                      </div>
                    </section>
                  )) : null}
                </>
              ) : null}

              {selectedTab === "cart" && (
                <section style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  <h2 style={{ fontSize: "calc(19px*var(--app-text-scale,1))", fontWeight: "bold", color: "#222", margin: "0 0 8px 4px" }}>Cart</h2>
                  {state.cartItems.length === 0 ? (
                    <div className="cp-shopping-status cp-empty-copy" style={{ minHeight: "220px" }}>
                      <p>购物车是空的</p>
                    </div>
                  ) : null}
                  {state.cartItems.length > 0 && filteredCartItems.length === 0 ? (
                    <div className="cp-shopping-status cp-empty-copy" style={{ minHeight: "220px" }}>
                      <p>没有找到相关购物车商品</p>
                    </div>
                  ) : null}
                  {filteredCartItems.map(item => (
                    (() => {
                      const quantity = parseShoppingQuantity(item.quantityLabel);
                      return (
                        <div
                          key={item.id}
                          onClick={() => openProduct(item, { detailLabel: "Description" })}
                          onKeyDown={(event) => {
                            if (event.key !== "Enter" && event.key !== " ") return;
                            event.preventDefault();
                            openProduct(item, { detailLabel: "Description" });
                          }}
                          role="button"
                          tabIndex={0}
                          style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", background: "#fff", borderRadius: "16px", padding: "16px", display: "flex", alignItems: "center", border: "none", boxShadow: "0 4px 20px rgba(0,0,0,0.03)", gap: "16px", textAlign: "left", cursor: "pointer" }}
                        >
                          <div style={{ width: "80px", height: "80px", background: "#f5f5f5", borderRadius: "12px", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "calc(36px*var(--app-text-scale,1))", flexShrink: 0 }}>
                            {item.previewIcon}
                          </div>
                          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "center" }}>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", minWidth: 0, gap: "8px" }}>
                              <strong style={{ flex: "1 1 0", fontSize: "calc(13px*var(--app-text-scale,1))", color: "#222", fontWeight: 600, display: "block", minWidth: 0 }}>{renderShoppingCardText(item.title)}</strong>
                              <button type="button" aria-label="移出购物车" onClick={(event) => {
                                event.stopPropagation();
                                setConfirmCartDeleteItemId(item.id);
                              }} style={{ border: "none", background: "transparent", color: "#71717a", padding: 0 }}>
                                <Trash2 size={16} />
                              </button>
                            </div>
                            <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#888", marginTop: "4px" }}>{item.merchantLabel}</span>
                            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "12px" }}>
                              <span style={{ fontSize: "calc(14px*var(--app-text-scale,1))", color: "#222", fontWeight: "bold" }}>{item.priceLabel}</span>
                              <div style={{ display: "flex", alignItems: "center", gap: "8px", background: "#f9f9f9", borderRadius: "14px", padding: "4px 8px" }}>
                                <button type="button" aria-label={quantity > 1 ? "减少数量" : "删除商品"} onClick={(event) => {
                                  event.stopPropagation();
                                  if (quantity > 1) {
                                    changeCartQuantity(item.id, -1);
                                  } else {
                                    setConfirmCartDeleteItemId(item.id);
                                  }
                                }} style={{ border: "none", background: "transparent", color: "#666", padding: 0, display: "flex" }}>
                                  <Minus size={12} />
                                </button>
                                <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", fontWeight: 500 }}>{quantity}</span>
                                <button type="button" aria-label="增加数量" onClick={(event) => {
                                  event.stopPropagation();
                                  changeCartQuantity(item.id, 1);
                                }} style={{ border: "none", background: "transparent", color: "#333", padding: 0, display: "flex" }}>
                                  <Plus size={12} />
                                </button>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })()
                  ))}
                  {state.cartItems.length > 0 && !normalizedCartSearchQuery ? (
                    <div style={{ marginTop: "12px", display: "flex", flexDirection: "column", gap: "12px" }}>
                      <button
                        type="button"
                        onClick={() => setAddressBookOpen(true)}
                        style={{ width: "100%", background: "#fff", borderRadius: "16px", padding: "14px 16px", border: selectedAddress?.ownerType === "character" ? "1.5px solid #1c1c1e" : "1px solid #e8e8eb", textAlign: "left", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: "10px", boxShadow: "0 4px 16px rgba(0,0,0,0.025)" }}
                      >
                        <div style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "4px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" }}>
                            <MapPin size={14} color="#18181b" />
                            <strong style={{ fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#18181b" }}>
                              {selectedAddress ? `${selectedAddress.recipientName}（${selectedAddress.label}）` : "选择收货地址"}
                            </strong>
                            {selectedAddress?.ownerType === "character" && (
                              <span style={{ fontSize: "calc(10px*var(--app-text-scale,1))", background: "#1c1c1e", color: "#fff", padding: "1px 6px", borderRadius: "8px", fontWeight: 600 }}>🎁 支持惊喜送达</span>
                            )}
                          </div>
                          <span style={{ fontSize: "calc(11.5px*var(--app-text-scale,1))", color: "#71717a", lineHeight: 1.4 }}>
                            {selectedAddress ? `${selectedAddress.regionName} · ${selectedAddress.detail}` : "添加或选择地址，便于精准估算物流时间与惊喜投递"}
                          </span>
                        </div>
                        <span style={{ flexShrink: 0, fontSize: "calc(11.5px*var(--app-text-scale,1))", color: "#18181b", fontWeight: 600 }}>更换 ›</span>
                      </button>

                      <div style={{ background: "#fff", borderRadius: "16px", padding: "20px", boxShadow: "0 4px 20px rgba(0,0,0,0.03)" }}>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "calc(12px*var(--app-text-scale,1))", color: "#666", marginBottom: "8px" }}>
                          <span>配送方式</span>
                          <span style={{ color: "#222", fontWeight: 600 }}>
                            {cartOrderMode === "takeout" ? "🛵 外卖即时配送" : cartDeliveryPreview.isCrossBorder ? "✈️ 跨境快递" : "📦 常规快递"}
                          </span>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "calc(12px*var(--app-text-scale,1))", color: "#666", marginBottom: "10px" }}>
                          <span>预计送达</span>
                          <span style={{ color: "#18181b", fontWeight: 600 }}>{cartDeliveryPreview.etaText}</span>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "calc(12px*var(--app-text-scale,1))", color: "#666", marginBottom: "12px" }}>
                          <span>Order Amount</span>
                          <span style={{ color: "#222", fontWeight: 500 }}>{formatShoppingAmount(cartTotals.orderAmount, activeRegion.currencySymbol)}</span>
                        </div>
                        <div style={{ display: "flex", justifyContent: "space-between", fontSize: "calc(14px*var(--app-text-scale,1))", color: "#222", fontWeight: "bold", borderTop: "1px dashed #eee", paddingTop: "14px", marginBottom: "20px" }}>
                          <span>Total Payment</span>
                          <span>{formatShoppingAmount(cartTotals.totalPayment, activeRegion.currencySymbol)}</span>
                        </div>
                        <div style={{ display: "grid", gap: "10px" }}>
                          <button type="button" onClick={() => openCheckoutSheet()} style={{ width: "100%", background: "#1c1c1e", color: "#fff", borderRadius: "24px", padding: "14px 0", fontSize: "calc(14px*var(--app-text-scale,1))", fontWeight: "bold", border: "none" }}>Checkout</button>
                          <button
                            type="button"
                            onClick={() => openPaymentRequestSheet()}
                            style={{ width: "100%", background: "#f2f2f4", color: "#18181b", borderRadius: "24px", padding: "13px 0", fontSize: "calc(13px*var(--app-text-scale,1))", fontWeight: 700, border: "1px solid #e4e4e7", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "8px" }}
                          >
                            <HeartHandshake size={16} strokeWidth={2.4} />
                            请TA代付
                          </button>
                        </div>
                      </div>
                    </div>
                  ) : null}
                </section>
              )}

              {selectedTab === "orders" && (
                <section style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  <h2 style={{ fontSize: "calc(19px*var(--app-text-scale,1))", fontWeight: "bold", color: "#222", margin: "0 0 8px 4px" }}>Orders</h2>
                  {state.orders.length === 0 ? (
                    <div className="cp-shopping-status cp-empty-copy" style={{ minHeight: "220px" }}>
                      <p>暂无订单</p>
                    </div>
                  ) : null}
                  {state.orders.length > 0 && filteredOrders.length === 0 ? (
                    <div className="cp-shopping-status cp-empty-copy" style={{ minHeight: "220px" }}>
                      <p>没有找到相关订单</p>
                    </div>
                  ) : null}
                  {filteredOrders.map(order => {
                    const shipping = resolveOrderShipping(order, nowTick);
                    return (
                      <button
                        key={order.id}
                        type="button"
                        onClick={() => {
                          setTranslationPreview(null);
                          setSelectedOrderId(order.id);
                        }}
                        style={{ width: "100%", minWidth: 0, maxWidth: "100%", boxSizing: "border-box", background: "#fff", borderRadius: "16px", padding: "16px 20px", display: "flex", flexDirection: "column", border: "none", boxShadow: "0 4px 20px rgba(0,0,0,0.03)", textAlign: "left", gap: "8px", lineHeight: 1.25 }}
                      >
                        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", gap: "8px" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0, flexWrap: "wrap" }}>
                            <span style={{ fontSize: "calc(10px*var(--app-text-scale,1))", padding: "2px 6px", borderRadius: "8px", background: "#f2f2f4", color: "#27272a", fontWeight: 600 }}>
                              {order.mode === "takeout" ? "🛵 外卖" : "📦 网购"}
                            </span>
                            {order.surprise?.enabled && (
                              <span style={{ fontSize: "calc(10px*var(--app-text-scale,1))", padding: "2px 6px", borderRadius: "8px", background: "#1c1c1e", color: "#fff", fontWeight: 600 }}>
                                🎁 惊喜·{order.surprise.targetCharacterName}
                              </span>
                            )}
                            {order.isCrossBorder && (
                              <span style={{ fontSize: "calc(10px*var(--app-text-scale,1))", padding: "2px 6px", borderRadius: "8px", background: "#f2f2f4", color: "#3f3f46", fontWeight: 600 }}>
                                跨境
                              </span>
                            )}
                            <strong style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "#18181b", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{order.merchantLabel}</strong>
                          </div>
                          <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: shipping.delivered ? "#71717a" : "#18181b", fontWeight: 600, flexShrink: 0 }}>{shipping.statusLabel}</span>
                        </div>
                        <div style={{ display: "flex", gap: "10px", width: "100%", alignItems: "stretch" }}>
                          <div style={{ width: "56px", height: "56px", background: "#f5f5f5", borderRadius: "12px", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "calc(24px*var(--app-text-scale,1))", flexShrink: 0 }}>
                            {order.items[0]?.previewIcon || "□"}
                          </div>
                          <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", justifyContent: "space-between", minHeight: "56px" }}>
                            <div style={{ display: "flex", flexDirection: "column" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
                                <span style={{ flex: 1, minWidth: 0, fontSize: "calc(13px*var(--app-text-scale,1))", color: "#333" }}>{renderShoppingCardText(order.summary)}</span>
                                <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#999", whiteSpace: "nowrap" }}>{order.items.length} items</span>
                              </div>
                              <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#888", marginTop: "4px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                                {order.timeLabel}{!shipping.delivered && shipping.remainingMinutes > 0 ? ` · 预计 ${formatDurationLabel(shipping.remainingMinutes)}后送达` : ""}
                              </span>
                            </div>
                            <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "baseline", lineHeight: 1 }}>
                              <strong style={{ fontSize: "calc(14px*var(--app-text-scale,1))", color: "#222", lineHeight: 1 }}>{order.totalLabel}</strong>
                            </div>
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </section>
              )}

              {selectedTab === "account" && (
                <section style={{ display: "flex", flexDirection: "column", gap: "16px" }}>
                  <h2 style={{ fontSize: "calc(19px*var(--app-text-scale,1))", fontWeight: "bold", color: "#222", margin: "0 0 8px 4px" }}>Favorites</h2>
                  {state.savedItems.length === 0 ? (
                    <div className="cp-shopping-status cp-empty-copy" style={{ minHeight: "220px" }}>
                      <p>暂无收藏</p>
                    </div>
                  ) : null}
                  {state.savedItems.length > 0 && filteredSavedItems.length === 0 ? (
                    <div className="cp-shopping-status cp-empty-copy" style={{ minHeight: "220px" }}>
                      <p>没有找到相关收藏</p>
                    </div>
                  ) : null}
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "16px" }}>
                    {filteredSavedItems.map(item => <ProductCard key={item.id} item={item} />)}
                  </div>
                </section>
              )}
            </div>

            <nav style={{ position: "absolute", bottom: "calc(12px + env(safe-area-inset-bottom, 0px))", left: "18px", right: "18px", background: "rgba(255,255,255,0.92)", backdropFilter: "blur(18px)", WebkitBackdropFilter: "blur(18px)", display: "flex", justifyContent: "space-around", padding: "8px 10px", borderRadius: "999px", border: "1px solid rgba(0,0,0,0.05)", boxShadow: "0 10px 30px rgba(0,0,0,0.08)", zIndex: 10 }}>
              {SHOPPING_TABS.map(tab => {
                const Icon = tab.icon;
                const active = selectedTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onPointerDown={resetShoppingScroll}
                    onClick={() => {
                      selectShoppingTab(tab.id);
                    }}
                    style={{ background: "transparent", border: "none", display: "flex", flexDirection: "column", alignItems: "center", gap: "2px", color: active ? "#18181b" : "#71717a", minWidth: "56px" }}
                  >
                    <div style={{ background: active ? "#f1f1f3" : "transparent", color: active ? "#18181b" : "inherit", padding: "6px 12px", borderRadius: "999px", display: "flex", alignItems: "center", justifyContent: "center" }}>
                      <Icon size={20} strokeWidth={active ? 2.2 : 1.9} />
                    </div>
                    <span style={{ fontSize: "calc(10.5px*var(--app-text-scale,1))", fontWeight: active ? 700 : 500 }}>{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {selectedTab === "home" ? (
              <button
                type="button"
                aria-label="刷新首页推荐"
                onClick={() => setConfirmRefreshOpen(true)}
                disabled={loading}
                style={{
                  position: "absolute",
                  right: "24px",
                  bottom: "calc(96px + env(safe-area-inset-bottom, 0px))",
                  zIndex: 12,
                  width: "50px",
                  height: "50px",
                  borderRadius: "50%",
                  border: "1px solid rgba(0,0,0,0.06)",
                  background: loading ? "#f1f1f3" : "#fff",
                  color: loading ? "#71717a" : "#18181b",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  boxShadow: "0 10px 26px rgba(0,0,0,0.1)",
                  cursor: loading ? "default" : "pointer",
                }}
              >
                <RefreshCw size={22} strokeWidth={2.6} className={loadingTask === "refresh" ? "cp-spin" : ""} />
              </button>
            ) : null}
          </>
        )}

        {selectedProduct && (
          <div style={{ position: "absolute", inset: 0, zIndex: 20, background: "#fff", display: "flex", flexDirection: "column", overflowY: "auto" }}>
            <header style={{ position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between", height: "var(--page-header-content-height, 42px)", marginTop: "var(--page-header-safe-top, 48px)", padding: "1px 24px", background: "#fff" }}>
              <button type="button" aria-label="返回" onClick={backAction} style={{ background: "#fff", width: "34px", height: "34px", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", color: "#333", border: "1px solid #eee", boxShadow: "0 2px 10px rgba(0,0,0,0.05)" }}>
                <ChevronLeft size={20} />
              </button>
              <strong style={{ position: "absolute", left: "50%", bottom: "20px", transform: "translateX(-50%)", fontSize: "calc(16px*var(--app-text-scale,1))", color: "#222", fontWeight: 600 }}>Product Details</strong>
              <button type="button" aria-label={savedIds.has(selectedProduct.id) ? "取消收藏" : "收藏"} onClick={() => toggleSave(selectedProduct)} style={{ background: savedIds.has(selectedProduct.id) ? "#1c1c1e" : "#fff", width: "34px", height: "34px", borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center", color: savedIds.has(selectedProduct.id) ? "#fff" : "#18181b", border: savedIds.has(selectedProduct.id) ? "1px solid #1c1c1e" : "1px solid #e8e8eb", boxShadow: "0 2px 10px rgba(0,0,0,0.05)" }}>
                <Heart size={17} fill={savedIds.has(selectedProduct.id) ? "white" : "none"} />
              </button>
            </header>
            <div style={{ position: "relative", width: "100%", height: "220px", background: "#f8f9fa", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "calc(72px*var(--app-text-scale,1))" }}>
              {selectedProduct.previewIcon}
            </div>

            <div style={{ padding: "22px 24px 34px", flex: 1, display: "flex", flexDirection: "column" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: "6px" }}>
                <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#52525b", fontWeight: 600 }}>{selectedProduct.tagLabel}</span>
                <div style={{ display: "flex", alignItems: "center", gap: "4px", fontSize: "calc(12px*var(--app-text-scale,1))", color: "#222", fontWeight: 500 }}>
                  <Star size={12} fill="#ffb800" color="#ffb800" />
                  <span>{getShoppingRating(selectedProduct)}</span>
                </div>
              </div>

              <h1 style={{ fontSize: "calc(20px*var(--app-text-scale,1))", fontWeight: "bold", color: "#222", margin: "0 0 8px 0", lineHeight: 1.22 }}><CheckPhoneBilingualText text={selectedProduct.title} tone="shopping" /></h1>
              <div style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "#666", marginBottom: "16px" }}>{selectedProduct.merchantLabel}</div>

              <div style={{ borderTop: "1px solid #f0f0f0", paddingTop: "16px", marginBottom: "20px" }}>
                <h3 style={{ fontSize: "calc(14px*var(--app-text-scale,1))", fontWeight: "bold", color: "#222", marginBottom: "8px" }}>{selectedProduct.detailLabel || "Description"}</h3>
                <p style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "#666", lineHeight: 1.5, margin: 0 }}>
                  <CheckPhoneBilingualText text={selectedProduct.detail || selectedProduct.subtitle} tone="shopping" />
                </p>
              </div>

              <div style={{ marginTop: "auto", display: "flex", alignItems: "center", justifyContent: "space-between", paddingTop: "14px" }}>
                <div style={{ display: "flex", flexDirection: "column" }}>
                  <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#999" }}>Price</span>
                  <strong style={{ fontSize: "calc(18px*var(--app-text-scale,1))", color: "#222" }}>{selectedProduct.priceLabel}</strong>
                </div>
                <button
                  type="button"
                  onClick={() => addToCart(selectedProduct)}
                  style={{
                    background: selectedProductRecentlyAdded ? "#3f3f46" : "#1c1c1e",
                    color: "#fff",
                    border: "none",
                    borderRadius: "24px",
                    padding: "12px 24px",
                    fontSize: "calc(13px*var(--app-text-scale,1))",
                    fontWeight: "bold",
                    display: "flex",
                    alignItems: "center",
                    gap: "8px",
                    minWidth: "128px",
                    justifyContent: "center",
                    transform: selectedProductRecentlyAdded ? "scale(1.03)" : "scale(1)",
                    transition: "background 160ms ease, transform 180ms ease",
                  }}
                >
                  {selectedProductRecentlyAdded ? <Check size={16} strokeWidth={3} /> : <ShoppingCart size={16} />}
                  {selectedProductRecentlyAdded ? "Added" : cartIds.has(selectedProduct.id) ? "Add Again" : "Add to Cart"}
                </button>
              </div>
            </div>
          </div>
        )}

        {activeOrder && (
          <div style={{ position: "absolute", inset: 0, zIndex: 20, background: "#f8f9fa", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <header style={{ flex: "0 0 auto", display: "flex", alignItems: "center", justifyContent: "space-between", padding: "var(--page-header-safe-top, 48px) 24px 16px", background: "#fff", borderBottom: "1px solid #f0f0f0", zIndex: 1 }}>
              <button type="button" aria-label="返回" onClick={backAction} style={{ width: "40px", height: "40px", borderRadius: "50%", border: "1px solid #eaeaea", background: "#fff", display: "flex", alignItems: "center", justifyContent: "center", color: "#333" }}>
                <ChevronLeft size={20} strokeWidth={2.5} />
              </button>
              <strong style={{ fontSize: "calc(16px*var(--app-text-scale,1))", color: "#222" }}>Order Details</strong>
              <div style={{ width: "40px" }} />
            </header>

            <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "24px", display: "flex", flexDirection: "column", gap: "16px" }}>
              <div style={{ background: "#fff", borderRadius: "20px", padding: "20px", boxShadow: "0 4px 20px rgba(0,0,0,0.02)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "14px" }}>
                  <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#999" }}>Order Status</span>
                  <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: activeOrderShipping?.delivered ? "#71717a" : "#18181b", fontWeight: 600 }}>{activeOrderShipping?.statusLabel ?? activeOrder.statusLabel}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
                  <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#999" }}>频道与地区</span>
                  <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#222", fontWeight: 500 }}>
                    {activeOrder.mode === "takeout" ? "🛵 外卖频道" : "📦 网购商城"}{activeOrder.regionName ? ` · ${activeOrder.regionName}` : ""}{activeOrder.isCrossBorder ? "（跨境）" : ""}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "8px" }}>
                  <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#999" }}>Merchant</span>
                  <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#222", fontWeight: 500 }}>{activeOrder.merchantLabel}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#999" }}>Order Date</span>
                  <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#222", fontWeight: 500 }}>{activeOrder.timeLabel}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", marginTop: "8px" }}>
                  <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#999" }}>Payment</span>
                  <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#222", fontWeight: 500, textAlign: "right" }}>
                    {activeOrder.paymentStatus === "payment_requested"
                      ? `等待${activeOrder.payerCharacterName || "TA"}代付`
                      : activeOrder.paymentStatus === "payment_declined"
                        ? `${activeOrder.payerCharacterName || "TA"}已拒绝代付`
                        : activeOrder.paymentStatus === "payment_canceled"
                          ? "已取消代付"
                          : activeOrder.paymentCardLabel ?? "未记录付款方式"}
                  </span>
                </div>
                {(activeOrder.paymentStatus === "payment_requested" || activeOrder.paymentStatus === "payment_declined") && (
                  <div style={{ display: "flex", gap: "8px", marginTop: "14px", paddingTop: "12px", borderTop: "1px dashed #eee", flexWrap: "wrap" }}>
                    <button
                      type="button"
                      onClick={() => openCheckoutSheet(activeOrder)}
                      style={{ flex: 1, minWidth: "110px", border: "none", background: "#1c1c1e", color: "#fff", borderRadius: "14px", padding: "9px 10px", fontSize: "calc(12px*var(--app-text-scale,1))", fontWeight: 600 }}
                    >
                      改由自己付款
                    </button>
                    <button
                      type="button"
                      onClick={() => openPaymentRequestSheet(activeOrder)}
                      style={{ flex: 1, minWidth: "110px", border: "1px solid #e4e4e7", background: "#f2f2f4", color: "#18181b", borderRadius: "14px", padding: "9px 10px", fontSize: "calc(12px*var(--app-text-scale,1))", fontWeight: 600 }}
                    >
                      换人/重新代付
                    </button>
                    {activeOrder.paymentStatus === "payment_requested" && (
                      <button
                        type="button"
                        onClick={() => {
                          cancelShoppingPaymentRequest(activeOrder.id);
                          setState(loadShoppingState());
                        }}
                        style={{ border: "1px solid #eee", background: "#fff", color: "#666", borderRadius: "14px", padding: "9px 12px", fontSize: "calc(12px*var(--app-text-scale,1))" }}
                      >
                        取消代付
                      </button>
                    )}
                  </div>
                )}
              </div>

              {activeOrder.address && (
                <div style={{ background: "#fff", borderRadius: "20px", padding: "16px 20px", boxShadow: "0 4px 20px rgba(0,0,0,0.02)", display: "flex", flexDirection: "column", gap: "6px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                    <MapPin size={15} color="#18181b" />
                    <strong style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "#222" }}>
                      {activeOrder.address.recipientName}（{activeOrder.address.label}）
                    </strong>
                    {activeOrder.address.phone && <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#888" }}>{activeOrder.address.phone}</span>}
                  </div>
                  <div style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#555", lineHeight: 1.45 }}>
                    {activeOrder.address.regionName ? `${activeOrder.address.regionName} · ` : ""}{activeOrder.address.detail}
                  </div>
                </div>
              )}

              {activeOrder.surprise?.enabled && (
                <div style={{ background: "#fff", border: "1px solid #e4e4e7", borderRadius: "20px", padding: "16px 20px", display: "flex", flexDirection: "column", gap: "8px" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                    <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "calc(13px*var(--app-text-scale,1))", fontWeight: 700, color: "#18181b" }}>
                      <Gift size={15} />
                      <span>惊喜送达 · {activeOrder.surprise.targetCharacterName}</span>
                    </span>
                    <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", padding: "2px 8px", borderRadius: "10px", background: activeOrder.surprise.deliveredNotifiedAt ? "#f2f2f4" : "#1c1c1e", color: activeOrder.surprise.deliveredNotifiedAt ? "#3f3f46" : "#fff", fontWeight: 600 }}>
                      {activeOrder.surprise.deliveredNotifiedAt ? "已送达并触发惊喜" : "防剧透隐藏中"}
                    </span>
                  </div>
                  {activeOrder.surprise.anonymous && (
                    <div style={{ fontSize: "calc(11.5px*var(--app-text-scale,1))", color: "#52525b" }}>匿名寄出：送达前与送达卡片均不暴露你的署名</div>
                  )}
                  {activeOrder.surprise.giftMessage && (
                    <div style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#27272a", background: "#f4f4f5", borderRadius: "12px", padding: "8px 10px", lineHeight: 1.45 }}>
                      附言卡片：「{activeOrder.surprise.giftMessage}」
                    </div>
                  )}
                  {!activeOrderShipping?.delivered ? (
                    <div style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#71717a" }}>
                      包裹/外卖送达前不会向角色泄露任何信息，到达后自动推送到私聊并写入角色记忆。
                    </div>
                  ) : !activeOrder.surprise.chatMessageId ? (
                    <button
                      type="button"
                      onClick={() => {
                        notifySurpriseOrderNow(activeOrder.id);
                        setState(loadShoppingState());
                      }}
                      style={{ alignSelf: "flex-start", border: "none", background: "#1c1c1e", color: "#fff", borderRadius: "12px", padding: "7px 12px", fontSize: "calc(11.5px*var(--app-text-scale,1))", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "5px" }}
                    >
                      <Sparkles size={13} />
                      <span>发送惊喜礼物卡到私聊</span>
                    </button>
                  ) : null}
                </div>
              )}

              {activeOrderShipping?.timeline.length ? (
                <div style={{ background: "#fff", borderRadius: "20px", padding: "20px", boxShadow: "0 4px 20px rgba(0,0,0,0.02)" }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", marginBottom: "16px" }}>
                    <div>
                      <h4 style={{ fontSize: "calc(13px*var(--app-text-scale,1))", fontWeight: "bold", color: "#222", margin: 0 }}>
                        {activeOrder.mode === "takeout" ? "外卖配送进度" : "物流进度"}
                      </h4>
                      {!activeOrderShipping.delivered && activeOrderShipping.remainingMinutes > 0 && (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "calc(11px*var(--app-text-scale,1))", color: "#52525b", marginTop: "3px" }}>
                          <Clock size={11} />
                          <span>预计 {formatDurationLabel(activeOrderShipping.remainingMinutes)} 后送达</span>
                        </span>
                      )}
                    </div>
                    {!activeOrderShipping.delivered && (
                      <button
                        type="button"
                        onClick={() => {
                          markShoppingOrderDeliveredNow(activeOrder.id);
                          setNowTick(Date.now());
                          setState(loadShoppingState());
                        }}
                        style={{ border: "1px solid #e4e4e7", background: "#f2f2f4", color: "#18181b", borderRadius: "12px", padding: "6px 10px", fontSize: "calc(11px*var(--app-text-scale,1))", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "4px" }}
                      >
                        <Zap size={12} />
                        <span>立即模拟送达</span>
                      </button>
                    )}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
                    {activeOrderShipping.timeline.map((event, index) => {
                      const eventTime = new Date(event.timestamp).getTime();
                      const completed = !Number.isNaN(eventTime) && eventTime <= nowTick;
                      const current = event.status === activeOrderShipping.currentStage;
                      return (
                        <div key={`${event.status}-${event.timestamp}`} style={{ display: "grid", gridTemplateColumns: "18px 1fr", gap: "10px", position: "relative" }}>
                          <div style={{ position: "relative", display: "flex", justifyContent: "center" }}>
                            {index < activeOrderShipping.timeline.length - 1 ? (
                              <span style={{ position: "absolute", top: "18px", width: "2px", height: "28px", background: completed ? "rgba(24,24,27,0.24)" : "#e4e4e7" }} />
                            ) : null}
                            <span style={{ width: "10px", height: "10px", marginTop: "3px", borderRadius: "50%", background: completed ? current ? "#18181b" : "#52525b" : "#d4d4d8", boxShadow: current ? "0 0 0 5px rgba(24,24,27,0.1)" : "none", zIndex: 1 }} />
                          </div>
                          <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", minWidth: 0 }}>
                            <span style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: completed ? "#222" : "#999", fontWeight: current ? 700 : 500 }}>{event.label}</span>
                            <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: completed ? "#666" : "#aaa", whiteSpace: "nowrap" }}>{completed ? event.timeLabel : `预计 ${event.timeLabel}`}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <h3 style={{ fontSize: "calc(14px*var(--app-text-scale,1))", fontWeight: "bold", color: "#222", margin: "8px 0 0 0" }}>Items</h3>
              <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
                {activeOrder.items.map(item => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openProduct(item, { tagLabel: activeOrderShipping?.statusLabel ?? activeOrder.statusLabel })}
                    style={{ background: "#fff", borderRadius: "16px", padding: "12px", display: "flex", alignItems: "flex-start", border: "none", boxShadow: "0 2px 10px rgba(0,0,0,0.02)", gap: "12px", textAlign: "left" }}
                  >
                    <div style={{ width: "60px", height: "60px", background: "#f5f5f5", borderRadius: "10px", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "calc(28px*var(--app-text-scale,1))", flexShrink: 0 }}>
                      {item.previewIcon}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "#222", fontWeight: 600, display: "block", lineHeight: 1.32, overflow: "visible", whiteSpace: "normal" }}><CheckPhoneBilingualText text={item.title} tone="shopping" /></strong>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: "4px" }}>
                        <span style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "#222", fontWeight: "bold" }}>{item.priceLabel}</span>
                        <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#999" }}>x {parseShoppingQuantity(item.quantityLabel)}</span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>

              <div style={{ background: "#fff", borderRadius: "20px", padding: "20px", boxShadow: "0 4px 20px rgba(0,0,0,0.02)" }}>
                <h4 style={{ fontSize: "calc(13px*var(--app-text-scale,1))", fontWeight: "bold", color: "#222", marginBottom: "8px" }}>Order Note</h4>
                <p style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#666", margin: 0 }}><CheckPhoneBilingualText text={activeOrder.note} tone="shopping" /></p>
              </div>

              <div style={{ background: "#fff", borderRadius: "20px", padding: "20px", boxShadow: "0 4px 20px rgba(0,0,0,0.02)", marginTop: "auto" }}>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "calc(12px*var(--app-text-scale,1))", color: "#666", marginBottom: "12px" }}>
                  <span>Total Items</span>
                  <span style={{ color: "#222", fontWeight: 500 }}>{activeOrder.items.length}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: "calc(16px*var(--app-text-scale,1))", color: "#222", fontWeight: "bold", borderTop: "1px dashed #eee", paddingTop: "16px" }}>
                  <span>Amount Paid</span>
                  <span style={{ color: "#18181b" }}>{activeOrder.totalLabel}</span>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {translationPreview && (
        <div className="cp-shopping-translation-overlay" role="presentation" onClick={() => setTranslationPreview(null)}>
          <div className="cp-shopping-translation-sheet" role="dialog" aria-modal="true" aria-label="中文翻译" onClick={event => event.stopPropagation()}>
            <div className="cp-shopping-translation-head">
              <span>中文翻译</span>
              <button type="button" onClick={() => setTranslationPreview(null)}>Close</button>
            </div>
            <p className="cp-shopping-translation-original">{translationPreview.original}</p>
            <div className="cp-shopping-translation-divider" />
            <p className="cp-shopping-translation-text">{translationPreview.translated}</p>
          </div>
        </div>
      )}

      {clearConfirmOpen && (
        <div className="cp-shopping-translation-overlay" role="presentation" onClick={() => setClearConfirmOpen(false)}>
          <div className="cp-shopping-translation-sheet" role="dialog" aria-modal="true" aria-label="清空购物痕迹" onClick={event => event.stopPropagation()} style={{ maxWidth: "320px" }}>
            <div className="cp-shopping-translation-head">
              <span>清空购物痕迹</span>
            </div>
            <p style={{ margin: "4px 0 16px", fontSize: "calc(13.5px*var(--app-text-scale,1))", lineHeight: 1.8, color: "#555" }}>
              是否确定清除所有购物页面痕迹？将清空商城、订单、收藏与喜欢，且无法恢复。
            </p>
            <div style={{ display: "flex", gap: "10px" }}>
              <button type="button" onClick={() => setClearConfirmOpen(false)} style={{ flex: 1, height: "40px", borderRadius: "12px", border: "1px solid #e5e5e5", background: "#fff", color: "#555", fontSize: "calc(14px*var(--app-text-scale,1))" }}>
                取消
              </button>
              <button type="button" onClick={clearAllShoppingTraces} style={{ flex: 1, height: "40px", borderRadius: "12px", border: "none", background: "#e5484d", color: "#fff", fontWeight: 600, fontSize: "calc(14px*var(--app-text-scale,1))" }}>
                确认清空
              </button>
            </div>
          </div>
        </div>
      )}

      <ShoppingSettingsModal
        open={promptOpen}
        settings={state.settings}
        addressCount={state.addresses.length}
        onOpenAddressBook={() => setAddressBookOpen(true)}
        onSave={handleSaveSettings}
        onClose={() => setPromptOpen(false)}
      />

      <ShoppingAddressModal
        open={addressBookOpen}
        addresses={state.addresses}
        characters={characters}
        defaultRegionId={state.settings.activeRegionId}
        customRegionName={state.settings.customRegionName}
        customCurrencySymbol={state.settings.customCurrencySymbol}
        selectedAddressId={selectedAddress?.id}
        onSelect={addr => {
          setSelectedAddressId(addr.id);
          syncSurpriseDefaultsForAddress(addr);
        }}
        onSaveAddresses={handleSaveAddresses}
        onClose={() => setAddressBookOpen(false)}
      />

      {regionPickerOpen && (
        <div className="cp-shopping-translation-overlay" role="presentation" onClick={() => setRegionPickerOpen(false)}>
          <div className="cp-shopping-translation-sheet" role="dialog" aria-modal="true" aria-label="切换地区商城" onClick={event => event.stopPropagation()} style={{ maxWidth: "360px" }}>
            <div className="cp-shopping-translation-head">
              <span>切换商城地区站点</span>
              <button type="button" onClick={() => setRegionPickerOpen(false)}>Close</button>
            </div>
            <p style={{ margin: "0 0 12px", fontSize: "calc(11.5px*var(--app-text-scale,1))", color: "#777", lineHeight: 1.5 }}>
              切换地区后，刷新或搜索的商品、门店风味、标价货币与跨境物流估算都会按新地区生成。
            </p>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
              {SHOPPING_REGIONS.map(region => {
                const active = state.settings.activeRegionId === region.id;
                const displayName = region.id === "CUSTOM" && state.settings.customRegionName
                  ? state.settings.customRegionName
                  : region.name;
                const displayCurrency = region.id === "CUSTOM"
                  ? (state.settings.customCurrencySymbol || "¥")
                  : region.currencySymbol;
                return (
                  <button
                    key={region.id}
                    type="button"
                    onClick={() => switchRegion(region.id)}
                    style={{
                      border: active ? "1.5px solid #1c1c1e" : "1px solid #e8e8eb",
                      background: active ? "#f2f2f4" : "#fff",
                      borderRadius: "14px",
                      padding: "10px 12px",
                      textAlign: "left",
                      display: "flex",
                      flexDirection: "column",
                      gap: "2px",
                    }}
                  >
                    <strong style={{ fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#18181b" }}>
                      {region.flag} {displayName}
                    </strong>
                    <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#888" }}>
                      货币 {displayCurrency}
                    </span>
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              onClick={() => {
                setRegionPickerOpen(false);
                setPromptOpen(true);
              }}
              style={{ width: "100%", marginTop: "12px", border: "1px solid #eee", background: "#fafafa", color: "#555", borderRadius: "14px", padding: "9px", fontSize: "calc(12px*var(--app-text-scale,1))", fontWeight: 600 }}
            >
              自定义地区名称与货币 → 打开设置
            </button>
          </div>
        </div>
      )}

      {confirmCheckoutOpen && (
        <div className="cp-shopping-translation-overlay" role="presentation" onClick={() => {
          setConfirmCheckoutOpen(false);
          setPendingOrderForCheckout(null);
          setPaymentError(null);
        }}>
          <div className="cp-shopping-translation-sheet" role="dialog" aria-modal="true" aria-label="选择付款方式" onClick={event => event.stopPropagation()} style={{ maxHeight: "84vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div className="cp-shopping-translation-head" style={{ flexShrink: 0 }}>
              <span>{pendingOrderForCheckout ? "改由自己付款" : "确认下单与付款"}</span>
              <button type="button" onClick={() => {
                setConfirmCheckoutOpen(false);
                setPendingOrderForCheckout(null);
                setPaymentError(null);
              }}>Close</button>
            </div>

            <div style={{ background: "#f4f4f5", border: "1px solid #e4e4e7", borderRadius: "18px", padding: "14px 16px", marginBottom: "12px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexShrink: 0 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "3px" }}>
                <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#52525b", fontWeight: 600 }}>
                  应付金额 · {!pendingOrderForCheckout ? cartDeliveryPreview.etaText : (pendingOrderForCheckout.mode === "takeout" ? "外卖订单" : "网购订单")}
                </span>
                <strong style={{ fontSize: "calc(22px*var(--app-text-scale,1))", color: "#18181b", lineHeight: 1 }}>{formatShoppingAmount(checkoutPayableAmount, checkoutCurrencySymbol)}</strong>
              </div>
              <CreditCard size={24} color="#18181b" />
            </div>

            {!pendingOrderForCheckout && selectedAddress?.ownerType === "character" && selectedAddress.characterId && (
              <div style={{ background: "#fff", border: "1px solid #e4e4e7", borderRadius: "16px", padding: "12px", marginBottom: "12px", display: "flex", flexDirection: "column", gap: "8px", flexShrink: 0 }}>
                <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px", cursor: "pointer" }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: "6px", fontSize: "calc(12.5px*var(--app-text-scale,1))", fontWeight: 700, color: "#18181b" }}>
                    <Gift size={15} />
                    <span>开启「惊喜送达」给 {selectedAddress.recipientName}</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={surpriseEnabled}
                    onChange={e => setSurpriseEnabled(e.target.checked)}
                    style={{ accentColor: "#18181b" }}
                  />
                </label>
                {surpriseEnabled && (
                  <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                    <input
                      value={surpriseMessage}
                      onChange={e => setSurpriseMessage(e.target.value)}
                      placeholder="写一张随包裹/外卖送达的附言卡片（选填）"
                      style={{ height: "34px", border: "1px solid #e4e4e7", borderRadius: "10px", padding: "0 10px", fontSize: "calc(12px*var(--app-text-scale,1))", background: "#fff" }}
                    />
                    <div style={{ display: "flex", gap: "12px", flexWrap: "wrap", fontSize: "calc(11.5px*var(--app-text-scale,1))", color: "#52525b" }}>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", cursor: "pointer" }}>
                        <input type="checkbox" checked={surpriseAnonymous} onChange={e => setSurpriseAnonymous(e.target.checked)} style={{ accentColor: "#18181b" }} />
                        <span>匿名寄出</span>
                      </label>
                      <label style={{ display: "inline-flex", alignItems: "center", gap: "5px", cursor: "pointer" }}>
                        <input type="checkbox" checked={surpriseAutoNotify} onChange={e => setSurpriseAutoNotify(e.target.checked)} style={{ accentColor: "#18181b" }} />
                        <span>送达后自动发私聊礼物卡（防剧透）</span>
                      </label>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div style={{ display: "flex", flexDirection: "column", gap: "10px", flex: "1 1 auto", minHeight: 0, overflowY: "auto", paddingRight: "2px" }}>
              {[
                {
                  id: WALLET_BALANCE_ACCOUNT_ID,
                  title: "余额支付",
                  description: "红包、转账默认使用余额",
                  balance: getWalletBalance(walletState),
                  icon: <CreditCard size={20} />,
                },
                ...walletState.cards.map(card => ({
                  id: card.id,
                  title: card.title,
                  description: `${getWalletCardDisplayNumber(card.maskedNumber)} · 银行卡`,
                  balance: card.balance,
                  icon: <WalletCards size={20} />,
                })),
                ...usableFamilyCards.map(card => ({
                  id: card.id,
                  title: `${card.label} · 亲属卡`,
                  description: `${card.issuerType === "character" ? familyCardIssuerNames.get(card.issuerId) || "TA" : "自己"}给的亲属卡 · 本月剩余额度`,
                  balance: Math.max(0, card.monthlyLimit - card.usedThisPeriod),
                  icon: <HeartHandshake size={20} />,
                })),
              ].map(source => {
                const active = selectedPaymentSource?.id === source.id;
                const insufficient = source.balance < checkoutPayableAmount;
                return (
                  <button
                    key={source.id}
                    type="button"
                    onClick={() => {
                      setSelectedPaymentSourceId(source.id);
                      setPaymentError(null);
                    }}
                    style={{
                      width: "100%",
                      border: active ? "1.5px solid #1c1c1e" : "1px solid #e8e8eb",
                      background: "#fff",
                      borderRadius: "18px",
                      padding: "14px",
                      display: "flex",
                      alignItems: "center",
                      gap: "12px",
                      textAlign: "left",
                      boxShadow: active ? "0 8px 20px rgba(0,0,0,0.08)" : "0 4px 14px rgba(0,0,0,0.025)",
                    }}
                  >
                    <div style={{ width: "42px", height: "42px", borderRadius: "16px", background: active ? "#1c1c1e" : "#f4f4f5", color: active ? "#fff" : "#52525b", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      {source.icon}
                    </div>
                    <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "3px" }}>
                      <strong style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "#222" }}>{source.title}</strong>
                      <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#888" }}>{source.description} · 可用 {formatWalletAmount(source.balance)}</span>
                    </div>
                    {insufficient ? (
                      <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#ef4444", fontWeight: 700, whiteSpace: "nowrap" }}>余额不足</span>
                    ) : active ? (
                      <Check size={18} color="#18181b" strokeWidth={2.6} />
                    ) : null}
                  </button>
                );
              })}
            </div>

            {paymentError || (selectedPaymentSource && !selectedPaymentSourceCanPay) ? (
              <div style={{ marginTop: "12px", borderRadius: "14px", background: "#fef2f2", color: "#b91c1c", padding: "10px 12px", display: "flex", gap: "8px", alignItems: "flex-start", fontSize: "calc(12px*var(--app-text-scale,1))", lineHeight: 1.4 }}>
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: "1px" }} />
                <span>{paymentError ?? "该付款方式余额不足，无法完成付款。"}</span>
              </div>
            ) : null}

            <div style={{ display: "flex", gap: "10px", justifyContent: "space-between", marginTop: "14px" }}>
              <button type="button" onClick={() => {
                setConfirmCheckoutOpen(false);
                setPendingOrderForCheckout(null);
                setPaymentError(null);
              }} style={{ flex: 1, border: "1px solid #eee", background: "#fff", color: "#555", borderRadius: "18px", padding: "12px 0", fontSize: "calc(13px*var(--app-text-scale,1))", fontWeight: 700 }}>取消</button>
              <button type="button" disabled={!selectedPaymentSource || !selectedPaymentSourceCanPay} onClick={handleCheckout} style={{ flex: 1.4, border: "none", background: selectedPaymentSource && selectedPaymentSourceCanPay ? "#1c1c1e" : "#e4e4e7", color: selectedPaymentSource && selectedPaymentSourceCanPay ? "#fff" : "#a1a1aa", borderRadius: "18px", padding: "12px 0", fontSize: "calc(13px*var(--app-text-scale,1))", fontWeight: 700 }}>确认付款</button>
            </div>
          </div>
        </div>
      )}

      {paymentRequestOpen && (
        <div className="cp-shopping-translation-overlay" role="presentation" onClick={() => {
          setPaymentRequestOpen(false);
          setPendingOrderForPaymentReq(null);
          setPaymentRequestError(null);
        }}>
          <div
            className="cp-shopping-translation-sheet"
            role="dialog"
            aria-modal="true"
            aria-label="选择代付对象"
            onClick={event => event.stopPropagation()}
            style={{ maxHeight: "min(78vh, 560px)", overflow: "hidden", display: "flex", flexDirection: "column" }}
          >
            <div className="cp-shopping-translation-head" style={{ flexShrink: 0 }}>
              <span>请TA代付</span>
              <button type="button" onClick={() => {
                setPaymentRequestOpen(false);
                setPendingOrderForPaymentReq(null);
                setPaymentRequestError(null);
              }}>Close</button>
            </div>

            <div style={{ background: "#f4f4f5", border: "1px solid #e4e4e7", borderRadius: "18px", padding: "14px 16px", marginBottom: "12px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", flexShrink: 0 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: "3px", minWidth: 0 }}>
                <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#52525b", fontWeight: 600 }}>代付金额</span>
                <strong style={{ fontSize: "calc(22px*var(--app-text-scale,1))", color: "#18181b", lineHeight: 1 }}>
                  {pendingOrderForPaymentReq ? pendingOrderForPaymentReq.totalLabel : formatShoppingAmount(cartTotals.totalPayment, activeRegion.currencySymbol)}
                </strong>
              </div>
              <HeartHandshake size={24} color="#18181b" />
            </div>

            <input
              value={paymentRequestNote}
              onChange={e => setPaymentRequestNote(e.target.value)}
              placeholder="给TA留一句撒娇或说明的话（选填，将随代付卡发送）"
              style={{ flexShrink: 0, height: "38px", border: "1px solid #eee", borderRadius: "14px", padding: "0 12px", marginBottom: "12px", fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#222", outline: "none", background: "#fff" }}
            />

            {paymentRequestTargets.length === 0 ? (
              <div className="cp-shopping-status cp-empty-copy" style={{ minHeight: "120px" }}>
                <p>暂无可选择的角色</p>
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: "10px", overflowY: "auto", paddingRight: "2px", flex: "1 1 auto", minHeight: 0 }}>
                {paymentRequestTargets.map(target => {
                  const active = selectedPaymentRequestTargetId === target.id;
                  return (
                    <button
                      key={target.id}
                      type="button"
                      onClick={() => {
                        setSelectedPaymentRequestTargetId(target.id);
                        setPaymentRequestError(null);
                      }}
                      style={{
                        width: "100%",
                        border: active ? "1.5px solid #1c1c1e" : "1px solid #e8e8eb",
                        background: "#fff",
                        borderRadius: "18px",
                        padding: "14px",
                        display: "flex",
                        alignItems: "center",
                        gap: "12px",
                        textAlign: "left",
                        boxShadow: active ? "0 8px 20px rgba(0,0,0,0.08)" : "0 4px 14px rgba(0,0,0,0.025)",
                      }}
                    >
                      <div style={{ width: "42px", height: "42px", borderRadius: "16px", background: active ? "#1c1c1e" : "#f4f4f5", color: active ? "#fff" : "#52525b", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0, overflow: "hidden" }}>
                        {target.avatar ? (
                          <img src={target.avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                        ) : (
                          <span style={{ fontSize: "calc(15px*var(--app-text-scale,1))", fontWeight: 800 }}>{target.name.slice(0, 1)}</span>
                        )}
                      </div>
                      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "3px" }}>
                        <strong style={{ fontSize: "calc(13px*var(--app-text-scale,1))", color: "#222" }}>{target.name}</strong>
                        <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#888" }}>发送代付请求到聊天</span>
                      </div>
                      {active ? <Check size={18} color="#ff6b00" strokeWidth={3} /> : null}
                    </button>
                  );
                })}
              </div>
            )}

            {paymentRequestError ? (
              <div style={{ marginTop: "12px", borderRadius: "14px", background: "#fef2f2", color: "#b91c1c", padding: "10px 12px", display: "flex", gap: "8px", alignItems: "flex-start", fontSize: "calc(12px*var(--app-text-scale,1))", lineHeight: 1.4, flexShrink: 0 }}>
                <AlertCircle size={15} style={{ flexShrink: 0, marginTop: "1px" }} />
                <span>{paymentRequestError}</span>
              </div>
            ) : null}

            <div style={{ display: "flex", gap: "10px", justifyContent: "space-between", marginTop: "14px", flexShrink: 0 }}>
              <button type="button" onClick={() => {
                setPaymentRequestOpen(false);
                setPendingOrderForPaymentReq(null);
                setPaymentRequestError(null);
              }} style={{ flex: 1, border: "1px solid #eee", background: "#fff", color: "#555", borderRadius: "18px", padding: "12px 0", fontSize: "calc(13px*var(--app-text-scale,1))", fontWeight: 700 }}>取消</button>
              <button type="button" disabled={!selectedPaymentRequestTargetId} onClick={sendPaymentRequest} style={{ flex: 1.4, border: "none", background: selectedPaymentRequestTargetId ? "#1c1c1e" : "#e4e4e7", color: selectedPaymentRequestTargetId ? "#fff" : "#a1a1aa", borderRadius: "18px", padding: "12px 0", fontSize: "calc(13px*var(--app-text-scale,1))", fontWeight: 700 }}>发送请求</button>
            </div>
          </div>
        </div>
      )}

      {confirmCartDeleteItemId && (
        <ConfirmDialog
          title="确认删除商品？"
          message="该商品会从购物车中删除。"
          variant="danger"
          confirmLabel="删除"
          cancelLabel="取消"
          onConfirm={confirmRemoveCartItem}
          onCancel={() => setConfirmCartDeleteItemId(null)}
        />
      )}

      {confirmRefreshOpen && (
        <ConfirmDialog
          title={activeMode === "takeout" ? "刷新外卖频道？" : "刷新首页推荐？"}
          message={activeMode === "takeout" ? `将按【${activeRegion.name}】地区重新生成全部外卖分类。若只想更新单个分类，可在分类内点「仅刷新本分类」。` : `将按【${activeRegion.name}】地区重新生成首页全部推荐分类。若只想更新单个分类，可在分类内点「仅刷新本分类」。`}
          variant="action"
          confirmLabel="刷新"
          cancelLabel="取消"
          onConfirm={() => {
            setConfirmRefreshOpen(false);
            void handleRefresh();
          }}
          onCancel={() => setConfirmRefreshOpen(false)}
        />
      )}
    </div>
  );
}
