import type {
  CheckPhoneShoppingAddressSnapshot,
  CheckPhoneShoppingCartItem,
  CheckPhoneShoppingMode,
  CheckPhoneShoppingOrder,
  CheckPhoneShoppingPayload,
  CheckPhoneShoppingProduct,
  CheckPhoneShoppingShippingEvent,
  CheckPhoneShoppingSurpriseMeta,
} from "./checkphone-config";

export type ShoppingMode = CheckPhoneShoppingMode;
export type ShoppingProduct = CheckPhoneShoppingProduct;
export type ShoppingCartItem = CheckPhoneShoppingCartItem;
export type ShoppingOrder = CheckPhoneShoppingOrder;
export type ShoppingShippingEvent = CheckPhoneShoppingShippingEvent;
export type ShoppingAddressSnapshot = CheckPhoneShoppingAddressSnapshot;
export type ShoppingSurpriseMeta = CheckPhoneShoppingSurpriseMeta;

export type ShoppingRegionId = "CN" | "JP" | "KR" | "US" | "GB" | "EU" | "CUSTOM";

export type ShoppingRegionConfig = {
  id: ShoppingRegionId;
  name: string;
  shortLabel: string;
  currencySymbol: string;
  currencyCode: string;
  mallFlavor: string;
  takeoutFlavor: string;
  flag: string;
};

export type ShoppingAddress = {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  regionId: ShoppingRegionId;
  regionName: string;
  detail: string;
  ownerType: "user" | "character";
  characterId?: string;
  isDefault?: boolean;
  createdAt: string;
};

export type ShoppingCategoryConfig = {
  id: string;
  title: string;
  subtitle: string;
  customPrompt?: string;
  isCustom?: boolean;
};

export type ShoppingCategory = {
  id: string;
  title: string;
  subtitle: string;
  items: ShoppingProduct[];
};

export type ShoppingCatalog = {
  categories: ShoppingCategory[];
  recommendations: ShoppingProduct[];
};

export type ShoppingSettings = {
  refreshPrompt: string;
  searchPrompt: string;
  takeoutRefreshPrompt: string;
  takeoutSearchPrompt: string;
  deliveryMinMinutes: number;
  deliveryMaxMinutes: number;
  takeoutMinMinutes: number;
  takeoutMaxMinutes: number;
  activeMode: ShoppingMode;
  activeRegionId: ShoppingRegionId;
  customRegionName: string;
  customCurrencySymbol: string;
  mallCategories: ShoppingCategoryConfig[];
  takeoutCategories: ShoppingCategoryConfig[];
  enableSurpriseAutoNotify: boolean;
};

export type ShoppingSearchResult = {
  query: string;
  items: ShoppingProduct[];
  generatedAt: string;
  mode?: ShoppingMode;
  regionId?: ShoppingRegionId;
};

export type ShoppingState = {
  catalog: ShoppingCatalog;
  takeoutCatalog: ShoppingCatalog;
  searchResult?: ShoppingSearchResult;
  takeoutSearchResult?: ShoppingSearchResult;
  savedItems: ShoppingProduct[];
  cartItems: ShoppingCartItem[];
  orders: ShoppingOrder[];
  addresses: ShoppingAddress[];
  settings: ShoppingSettings;
  generatedAt?: string;
  takeoutGeneratedAt?: string;
  updatedAt: string;
};

export type ShoppingRefreshResult = {
  catalog: ShoppingCatalog | null;
  rawOutput?: string;
  error?: string;
};

export type ShoppingCategoryRefreshResult = {
  category: ShoppingCategory | null;
  rawOutput?: string;
  error?: string;
};

export type ShoppingSearchResponse = {
  result: ShoppingSearchResult | null;
  rawOutput?: string;
  error?: string;
};

export type ShoppingPayloadView = CheckPhoneShoppingPayload;
