import { previewMessagesForApi, sendLLMRequest } from "./chat-engine";
import { loadApiConfigs, loadBindingConfig } from "./settings-storage";
import type { CheckPhoneShoppingProduct, CheckPhoneShoppingTone } from "./checkphone-config";
import type { ApiConfig } from "./settings-types";
import type {
  ShoppingCatalog,
  ShoppingCategory,
  ShoppingCategoryConfig,
  ShoppingCategoryRefreshResult,
  ShoppingMode,
  ShoppingRefreshResult,
  ShoppingRegionConfig,
  ShoppingRegionId,
  ShoppingSearchResponse,
  ShoppingSettings,
} from "./shopping-types";
import type { LLMMessage } from "./llm-prompt-assembler";

export const SHOPPING_REGIONS: ShoppingRegionConfig[] = [
  {
    id: "CN",
    name: "中国大陆",
    shortLabel: "国内商城",
    currencySymbol: "¥",
    currencyCode: "CNY",
    mallFlavor: "中文电商与本土品牌、国内网购平台质感，价格使用人民币 ¥",
    takeoutFlavor: "国内本地外卖（美团/饿了么风格），包含中餐、奶茶、便利店与本地商超，价格使用 ¥",
    flag: "🇨🇳",
  },
  {
    id: "JP",
    name: "日本",
    shortLabel: "日本站",
    currencySymbol: "¥",
    currencyCode: "JPY",
    mallFlavor: "日本站风格（乐天/Amazon JP/Loft/日系选物店），名称可带自然日文与中文译名，价格使用日元 ¥",
    takeoutFlavor: "日本本地外卖（Uber Eats JP/出前馆风格），拉面、便当、甜点、便利店轻食等，价格使用日元 ¥",
    flag: "🇯🇵",
  },
  {
    id: "KR",
    name: "韩国",
    shortLabel: "韩国站",
    currencySymbol: "₩",
    currencyCode: "KRW",
    mallFlavor: "韩国站风格（Coupang/Olive Young/Musinsa 质感），名称可带韩文与中文译名，价格使用韩元 ₩",
    takeoutFlavor: "韩国本地外卖（Baemin/Coupang Eats 风格），炸鸡、韩式拌饭、咖啡甜品、夜宵，价格使用韩元 ₩",
    flag: "🇰🇷",
  },
  {
    id: "US",
    name: "美国",
    shortLabel: "北美站",
    currencySymbol: "$",
    currencyCode: "USD",
    mallFlavor: "北美站风格（Amazon/Target/独立设计师店），名称可带英文与中文译名，价格使用美元 $",
    takeoutFlavor: "北美外卖（DoorDash/Uber Eats 风格），汉堡、Brunch、精品咖啡、超市生鲜，价格使用美元 $",
    flag: "🇺🇸",
  },
  {
    id: "GB",
    name: "英国",
    shortLabel: "英国站",
    currencySymbol: "£",
    currencyCode: "GBP",
    mallFlavor: "英国站风格（Selfridges/John Lewis/英伦买手店），名称可带英文与中文译名，价格使用英镑 £",
    takeoutFlavor: "英国外卖（Deliveroo 风格），下午茶、烘焙、英式简餐与本地餐厅，价格使用英镑 £",
    flag: "🇬🇧",
  },
  {
    id: "EU",
    name: "欧洲",
    shortLabel: "欧洲站",
    currencySymbol: "€",
    currencyCode: "EUR",
    mallFlavor: "欧洲站风格（欧洲精品百货、设计师品牌与药妆选品），名称可带外文与中文译名，价格使用欧元 €",
    takeoutFlavor: "欧洲本地外卖（Wolt/Just Eat 风格），意面、法式甜点、咖啡与酒水轻食，价格使用欧元 €",
    flag: "🇪🇺",
  },
  {
    id: "CUSTOM",
    name: "自定义地区",
    shortLabel: "自定义",
    currencySymbol: "¥",
    currencyCode: "CUSTOM",
    mallFlavor: "贴合用户设定地区文化与物价水平的本地商城",
    takeoutFlavor: "贴合用户设定地区特色餐饮与本地生活配送的外卖平台",
    flag: "🌐",
  },
];

export function resolveShoppingRegion(
  regionId?: ShoppingRegionId | string,
  customName?: string,
  customCurrency?: string,
): ShoppingRegionConfig {
  const found = SHOPPING_REGIONS.find(region => region.id === regionId) ?? SHOPPING_REGIONS[0];
  if (found.id === "CUSTOM") {
    const name = cleanText(customName, 40) || "自定义地区";
    const currencySymbol = cleanText(customCurrency, 6) || "¥";
    return {
      ...found,
      name,
      shortLabel: name.slice(0, 6),
      currencySymbol,
    };
  }
  return found;
}

export const SHOPPING_RECOMMENDATION_CATEGORIES: ShoppingCategoryConfig[] = [
  { id: "digital", title: "数码好物", subtitle: "小设备、桌面装备、智能配件" },
  { id: "home", title: "生活家居", subtitle: "收纳、香氛、餐厨与居家质感" },
  { id: "style", title: "穿搭配饰", subtitle: "服饰、包袋、鞋履和日常搭配" },
  { id: "beauty", title: "美妆个护", subtitle: "护肤、彩妆、身体护理和仪容工具" },
  { id: "food", title: "食品饮品", subtitle: "零食、咖啡、茶饮和轻食补给" },
  { id: "hobby", title: "文具兴趣", subtitle: "纸品、手作、阅读、运动和旅行小物" },
];

export const TAKEOUT_RECOMMENDATION_CATEGORIES: ShoppingCategoryConfig[] = [
  { id: "meal", title: "美食正餐", subtitle: "热食简餐、人气招牌菜与盖饭面食" },
  { id: "drink", title: "咖啡茶饮", subtitle: "现磨咖啡、果茶奶茶与特调饮品" },
  { id: "dessert", title: "甜品烘焙", subtitle: "蛋糕、面包、冰品与下午茶点心" },
  { id: "supper", title: "夜宵烧烤", subtitle: "炸物烤串、卤味小龙虾与深夜慰藉" },
  { id: "grocery", title: "商超生鲜", subtitle: "水果牛奶、日用百货与便利店急送" },
  { id: "pharmacy", title: "急用医药", subtitle: "常备护理、降温解暑与贴心小物" },
];

export const DEFAULT_SHOPPING_REFRESH_PROMPT = [
  "<shopping_refresh_instruction>",
  "你正在为一个独立购物 App 的【{{region}}】网购商城生成首页分类推荐商品流。",
  "地区与风格参考：{{region_flavor}}",
  "",
  "要求：",
  "- 只生成可以浏览和购买的首页推荐商品，不要生成最近浏览、收藏、购物车或订单。",
  "- 不要写角色、人设、记忆、剧情或旁白。",
  "- 必须按以下分类推荐，每个分类 4 到 6 条商品：",
  "{{categories}}",
  "- 商品名称、店铺、价格（使用 {{currency}} 标价）、说明和详情都要具体，像真实可购买的商品。",
  "- [详情] 写商品本身的材质、规格、用途、质感、适用场景，不要写推荐理由或系统解释。",
  "- [图标] 用单个直观、美观、和商品强相关的 emoji 或符号。",
  "",
  "输出格式：",
  "#推荐1",
  "[分类]分类名称",
  "[名称]商品名称",
  "[店铺]店铺名称",
  "[价格]{{currency}}价格",
  "[说明]列表短说明",
  "[详情]商品详情文本",
  "[图标]商品图标",
  "",
  "规则：",
  "- 每条商品都必须有 [分类]，且分类名只能使用上面列出的分类名。",
  "- 所有商品使用连续编号，例如 #推荐1、#推荐2、#推荐3。",
  "- 不要输出 #最近浏览、#收藏、#购物车、#订单；这些由用户交互产生。",
  "- 示例字段值都是占位说明，实际输出必须替换成真实商品内容。",
  "- 只输出上述块格式内容，不要输出 Markdown、解释、代码块或 JSON。",
  "</shopping_refresh_instruction>",
].join("\n");

export const DEFAULT_SHOPPING_SEARCH_PROMPT = [
  "<shopping_search_instruction>",
  "你正在为一个独立购物 App 的【{{region}}】网购商城，针对搜索词“{{query}}”生成搜索结果商品流。",
  "地区与风格参考：{{region_flavor}}",
  "",
  "要求：",
  "- 只生成与搜索词“{{query}}”高度相关、可以浏览和购买的商品。",
  "- 不要生成首页分类推荐、最近浏览、收藏、购物车或订单。",
  "- 不要写角色、人设、记忆、剧情或旁白。",
  "- 商品要覆盖不同价位、不同风格和不同使用场景，价格使用 {{currency}}。",
  "- 商品名称、店铺、价格、说明和详情都要具体，像真实可购买的商品。",
  "- [详情] 写商品本身的材质、规格、用途、质感、适用场景，不要写推荐理由或系统解释。",
  "- [图标] 用单个直观、美观、和商品强相关的 emoji 或符号。",
  "",
  "输出格式：",
  "#搜索结果1",
  "[名称]商品名称",
  "[店铺]店铺名称",
  "[价格]{{currency}}价格",
  "[说明]列表短说明",
  "[详情]商品详情文本",
  "[图标]商品图标",
  "",
  "规则：",
  "- 生成 10 到 15 条搜索结果。",
  "- 所有商品使用连续编号，例如 #搜索结果1、#搜索结果2。",
  "- 只输出上述块格式内容，不要输出 Markdown、解释、代码块或 JSON。",
  "</shopping_search_instruction>",
].join("\n");

export const DEFAULT_TAKEOUT_REFRESH_PROMPT = [
  "<takeout_refresh_instruction>",
  "你正在为一个独立购物 App 的【{{region}}】外卖频道生成附近可即时配送的精选餐品与门店商品流。",
  "地区与风格参考：{{region_flavor}}",
  "",
  "要求：",
  "- 只生成可以即时下单配送的外卖餐品/饮品/商超急送商品，不要写角色、人设、记忆或剧情。",
  "- 必须按以下外卖分类生成，每个分类 4 到 6 条：",
  "{{categories}}",
  "- 餐品名、门店名、价格（使用 {{currency}} 标价）、口味/份量说明、配送费、预计送达分钟数都要真实具体。",
  "- [图标] 用单个贴合该餐品/饮品/商品的 emoji。",
  "",
  "输出格式：",
  "#推荐1",
  "[分类]分类名称",
  "[名称]餐品或套餐名称",
  "[店铺]门店名称",
  "[价格]{{currency}}价格",
  "[配送费]免配送费 或 {{currency}}数字",
  "[送达]如 32分钟",
  "[说明]份量/口味短说明",
  "[详情]食材、口味、规格与搭配详情",
  "[图标]餐品图标",
  "",
  "规则：",
  "- 每条都必须包含 [分类]，且分类名只能使用上面列出的分类名。",
  "- 所有条目使用连续编号，如 #推荐1、#推荐2。",
  "- 只输出上述块格式内容，不要输出 Markdown、解释、代码块或 JSON。",
  "</takeout_refresh_instruction>",
].join("\n");

export const DEFAULT_TAKEOUT_SEARCH_PROMPT = [
  "<takeout_search_instruction>",
  "你正在为一个独立购物 App 的【{{region}}】外卖频道，针对搜索词“{{query}}”生成可即时配送的外卖商品结果。",
  "地区与风格参考：{{region_flavor}}",
  "",
  "要求：",
  "- 只生成与“{{query}}”高度相关的外卖餐品、饮品或附近门店商品，价格使用 {{currency}}。",
  "- 不要写角色、人设、记忆或剧情。",
  "- 覆盖不同门店、份量、套餐与口味选择。",
  "",
  "输出格式：",
  "#搜索结果1",
  "[名称]餐品或商品名称",
  "[店铺]门店名称",
  "[价格]{{currency}}价格",
  "[配送费]免配送费 或 {{currency}}数字",
  "[送达]如 30分钟",
  "[说明]份量/口味短说明",
  "[详情]食材、规格与搭配详情",
  "[图标]图标",
  "",
  "规则：",
  "- 生成 10 到 14 条外卖搜索结果，使用连续编号。",
  "- 只输出上述块格式内容，不要输出 Markdown、解释、代码块或 JSON。",
  "</takeout_search_instruction>",
].join("\n");

type ParsedRecommendationBlock = {
  order: number;
  fields: Record<string, string>;
};

export type ShoppingGenerationContext = {
  mode?: ShoppingMode;
  region?: ShoppingRegionConfig;
  categories?: ShoppingCategoryConfig[];
};

function resolveShoppingApiConfig(): ApiConfig | null {
  const configs = loadApiConfigs();
  const binding = loadBindingConfig();
  if (binding.globalDefaults.apiConfigId) {
    return configs.find(config => config.id === binding.globalDefaults.apiConfigId) ?? null;
  }
  return configs[0] ?? null;
}

function cleanText(value: unknown, maxLength: number): string {
  return String(value ?? "").replace(/\u0000/g, "").trim().slice(0, maxLength);
}

function hashString(value: string): string {
  let hash = 0;
  for (let index = 0; index < value.length; index += 1) {
    hash = (hash * 31 + value.charCodeAt(index)) >>> 0;
  }
  return hash.toString(36);
}

function deriveTone(index: number): CheckPhoneShoppingTone {
  const tones: CheckPhoneShoppingTone[] = ["ivory", "mist", "blush", "graphite"];
  return tones[index % tones.length];
}

function stripJsonWrapperNoise(text: string): string {
  return text
    .replace(/^\s*```(?:json|text|markdown)?/i, "")
    .replace(/```\s*$/i, "")
    .trim();
}

function parseTaggedFields(source: string): Record<string, string> {
  const fields: Record<string, string> = {};
  let activeKey = "";
  const lines = source.replace(/\r/g, "").split("\n");

  for (const line of lines) {
    const match = line.match(/^\s*\[([^\]]+)\]\s*(.*)$/);
    if (match) {
      activeKey = match[1].trim();
      fields[activeKey] = match[2].trim();
      continue;
    }
    if (activeKey && line.trim()) {
      fields[activeKey] = `${fields[activeKey]}\n${line.trim()}`.trim();
    }
  }

  return fields;
}

function extractProductBlocks(rawOutput: string, labels: string[]): ParsedRecommendationBlock[] {
  const source = stripJsonWrapperNoise(rawOutput);
  const labelPattern = labels.map(label => label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  const matches = [...source.matchAll(new RegExp(`^#\\s*(?:${labelPattern})(\\d+)\\s*$`, "gm"))];
  const allHeadings = [...source.matchAll(/^#\s*\S.*$/gm)];
  return matches.map((current, index) => {
    const start = (current.index ?? 0) + current[0].length;
    const next = allHeadings.find((match) => (match.index ?? 0) > (current.index ?? 0));
    const end = next?.index ?? source.length;
    return {
      order: Number(current[1]) || index + 1,
      fields: parseTaggedFields(source.slice(start, end).trim()),
    };
  });
}

function resolveCategoriesForMode(mode: ShoppingMode, custom?: ShoppingCategoryConfig[]): ShoppingCategoryConfig[] {
  if (custom && custom.length > 0) return custom;
  return mode === "takeout" ? TAKEOUT_RECOMMENDATION_CATEGORIES : SHOPPING_RECOMMENDATION_CATEGORIES;
}

function formatCategoriesForPrompt(categories: ShoppingCategoryConfig[]): string {
  return categories
    .map(category => {
      const extra = category.customPrompt?.trim() ? `（特别要求：${category.customPrompt.trim()}）` : "";
      return `  - ${category.title}：${category.subtitle || "精选商品"}${extra}`;
    })
    .join("\n");
}

function applyShoppingTemplateVariables(
  template: string,
  vars: {
    mode: ShoppingMode;
    region: ShoppingRegionConfig;
    categories: ShoppingCategoryConfig[];
    query?: string;
  },
): string {
  const flavor = vars.mode === "takeout" ? vars.region.takeoutFlavor : vars.region.mallFlavor;
  const categoriesText = formatCategoriesForPrompt(vars.categories);
  let filled = template
    .replaceAll("{{region}}", vars.region.name)
    .replaceAll("{{地区}}", vars.region.name)
    .replaceAll("{{region_flavor}}", flavor)
    .replaceAll("{{currency}}", vars.region.currencySymbol)
    .replaceAll("{{货币}}", vars.region.currencySymbol)
    .replaceAll("{{categories}}", categoriesText);

  if (vars.query) {
    filled = filled
      .replaceAll("{{query}}", vars.query)
      .replaceAll("{{搜索词}}", vars.query)
      .replaceAll("{{keyword}}", vars.query);
    if (!filled.includes(vars.query)) {
      filled = `${filled}\n\n当前搜索词：${vars.query}`;
    }
  }

  // 如果用户自定义旧提示词没写地区变量，也温和附加地区说明以使切换生效
  if (vars.region.id !== "CN" && !filled.includes(vars.region.name)) {
    filled = `${filled}\n\n当前商城地区：${vars.region.name}（${flavor}，价格货币使用 ${vars.region.currencySymbol}）`;
  }
  return filled;
}

function resolveCategoryFromList(
  value: string,
  categories: ShoppingCategoryConfig[],
): ShoppingCategoryConfig {
  const normalized = cleanText(value, 80);
  return (
    categories.find(category => category.title === normalized)
    ?? categories.find(category => normalized && (category.title.includes(normalized) || normalized.includes(category.title)))
    ?? categories[0]
  );
}

function parseProductWithContext(
  block: ParsedRecommendationBlock,
  index: number,
  categories: ShoppingCategoryConfig[],
  mode: ShoppingMode,
  region: ShoppingRegionConfig,
  forcedCategory?: ShoppingCategoryConfig,
): { category: ShoppingCategoryConfig; product: CheckPhoneShoppingProduct | null } {
  const fields = block.fields;
  const category = forcedCategory ?? resolveCategoryFromList(fields["分类"], categories);
  const title = cleanText(fields["名称"], 200);
  const merchantLabel = cleanText(fields["店铺"] || fields["门店"], 120);
  const priceLabel = cleanText(fields["价格"], 80);
  const subtitle = cleanText(fields["说明"] || fields["详情"] || fields["名称"], 400);
  const detail = cleanText(fields["详情"] || subtitle, 1200);
  const previewIcon = cleanText(fields["图标"], 8) || (mode === "takeout" ? "🍱" : "🛍️");
  const deliveryFeeLabel = cleanText(fields["配送费"], 40) || undefined;
  const etaLabel = cleanText(fields["送达"] || fields["预计送达"], 40) || undefined;

  if (!title || !merchantLabel || !priceLabel || !subtitle || !detail) {
    return { category, product: null };
  }

  const signature = `${mode}|${region.id}|${category.title}|${title}|${merchantLabel}|${priceLabel}|${previewIcon}`;
  return {
    category,
    product: {
      id: `${mode === "takeout" ? "tk" : "rec"}_${hashString(signature)}`,
      title,
      merchantLabel,
      priceLabel,
      tagLabel: category.title,
      subtitle,
      detail,
      previewIcon,
      tone: deriveTone(index),
      mode,
      regionId: region.id,
      deliveryFeeLabel,
      etaLabel,
    },
  };
}

function parseSearchProduct(
  block: ParsedRecommendationBlock,
  query: string,
  index: number,
  mode: ShoppingMode,
  region: ShoppingRegionConfig,
): CheckPhoneShoppingProduct | null {
  const fields = block.fields;
  const title = cleanText(fields["名称"], 200);
  const merchantLabel = cleanText(fields["店铺"] || fields["门店"], 120);
  const priceLabel = cleanText(fields["价格"], 80);
  const subtitle = cleanText(fields["说明"] || fields["详情"] || fields["名称"], 400);
  const detail = cleanText(fields["详情"] || subtitle, 1200);
  const previewIcon = cleanText(fields["图标"], 8) || (mode === "takeout" ? "🍱" : "🛍️");
  const tagLabel = cleanText(fields["分类"], 80) || `搜索：${query}`;
  const deliveryFeeLabel = cleanText(fields["配送费"], 40) || undefined;
  const etaLabel = cleanText(fields["送达"] || fields["预计送达"], 40) || undefined;

  if (!title || !merchantLabel || !priceLabel || !subtitle || !detail) {
    return null;
  }

  const signature = `${mode}|${region.id}|${query}|${title}|${merchantLabel}|${priceLabel}|${previewIcon}`;
  return {
    id: `${mode === "takeout" ? "tksearch" : "search"}_${hashString(signature)}`,
    title,
    merchantLabel,
    priceLabel,
    tagLabel,
    subtitle,
    detail,
    previewIcon,
    tone: deriveTone(index),
    mode,
    regionId: region.id,
    deliveryFeeLabel,
    etaLabel,
  };
}

function parseShoppingCatalog(
  rawOutput: string,
  categoriesConfig: ShoppingCategoryConfig[],
  mode: ShoppingMode,
  region: ShoppingRegionConfig,
): ShoppingCatalog | null {
  const grouped = new Map<string, ShoppingCategory>();
  for (const category of categoriesConfig) {
    grouped.set(category.id, { id: category.id, title: category.title, subtitle: category.subtitle, items: [] });
  }

  const products = extractProductBlocks(rawOutput, ["推荐", "商品", "餐品"])
    .sort((a, b) => a.order - b.order)
    .map((block, index) => parseProductWithContext(block, index, categoriesConfig, mode, region))
    .filter((entry): entry is { category: ShoppingCategoryConfig; product: CheckPhoneShoppingProduct } => Boolean(entry.product));

  for (const { category, product } of products) {
    const group = grouped.get(category.id) ?? { id: category.id, title: category.title, subtitle: category.subtitle, items: [] };
    if (!group.items.some(item => item.id === product.id)) {
      group.items.push(product);
    }
    grouped.set(category.id, group);
  }

  const categories = categoriesConfig
    .map(category => grouped.get(category.id))
    .filter((category): category is ShoppingCategory => Boolean(category && category.items.length > 0));

  const recommendations = categories.flatMap(category => category.items);
  return recommendations.length > 0 ? { categories, recommendations } : null;
}

function parseShoppingSearchResult(
  rawOutput: string,
  query: string,
  mode: ShoppingMode,
  region: ShoppingRegionConfig,
): CheckPhoneShoppingProduct[] {
  const seen = new Set<string>();
  const results: CheckPhoneShoppingProduct[] = [];
  const products = extractProductBlocks(rawOutput, ["搜索结果", "推荐", "商品", "餐品"])
    .sort((a, b) => a.order - b.order)
    .map((block, index) => parseSearchProduct(block, query, index, mode, region))
    .filter((item): item is CheckPhoneShoppingProduct => Boolean(item));

  for (const product of products) {
    if (seen.has(product.id)) continue;
    seen.add(product.id);
    results.push(product);
  }

  return results;
}

export function buildSingleCategoryPrompt(
  category: ShoppingCategoryConfig,
  mode: ShoppingMode,
  region: ShoppingRegionConfig,
): string {
  const isTakeout = mode === "takeout";
  const flavor = isTakeout ? region.takeoutFlavor : region.mallFlavor;
  const customNote = category.customPrompt?.trim()
    ? `\n用户自定义分类提示词（请重点遵循）：\n${category.customPrompt.trim()}`
    : "";
  return [
    `<shopping_category_refresh mode="${mode}">`,
    `你正在为【${region.name}】${isTakeout ? "外卖频道" : "网购商城"}的单个分类「${category.title}」局部刷新一批新商品。`,
    `分类说明：${category.subtitle || "精选商品"}`,
    `地区与风格参考：${flavor}${customNote}`,
    "",
    "要求：",
    `- 只生成属于「${category.title}」的 6 到 8 条全新、具体、可购买的${isTakeout ? "外卖餐品/商品" : "商品"}。`,
    `- 价格统一使用 ${region.currencySymbol} 标价，风格和品牌名贴合${region.name}。`,
    "- 不要写角色、人设、记忆、剧情或旁白。",
    "- [图标] 用单个贴合商品的 emoji。",
    "",
    "输出格式：",
    "#推荐1",
    `[分类]${category.title}`,
    `[名称]${isTakeout ? "餐品或套餐名称" : "商品名称"}`,
    `[店铺]${isTakeout ? "门店名称" : "店铺名称"}`,
    `[价格]${region.currencySymbol}价格`,
    ...(isTakeout ? [`[配送费]免配送费 或 ${region.currencySymbol}数字`, "[送达]如 30分钟"] : []),
    "[说明]短说明",
    "[详情]详细规格、材质/食材与场景说明",
    "[图标]图标",
    "",
    "规则：",
    "- 所有条目使用连续编号，如 #推荐1、#推荐2。",
    "- 只输出上述块格式内容，不要输出 Markdown、解释、代码块或 JSON。",
    "</shopping_category_refresh>",
  ].join("\n");
}

export async function generateShoppingCatalog(
  refreshPrompt: string,
  context: ShoppingGenerationContext = {},
): Promise<ShoppingRefreshResult> {
  const apiConfig = resolveShoppingApiConfig();
  if (!apiConfig) {
    return { catalog: null, error: "未找到可用的 API 配置", rawOutput: "" };
  }

  const mode: ShoppingMode = context.mode ?? "mall";
  const region = context.region ?? SHOPPING_REGIONS[0];
  const categories = resolveCategoriesForMode(mode, context.categories);
  const defaultTemplate = mode === "takeout" ? DEFAULT_TAKEOUT_REFRESH_PROMPT : DEFAULT_SHOPPING_REFRESH_PROMPT;
  const prompt = applyShoppingTemplateVariables(refreshPrompt || defaultTemplate, {
    mode,
    region,
    categories,
  });

  try {
    const rawOutput = await sendLLMRequest(
      apiConfig,
      null,
      [{ role: "user", content: prompt }],
      [],
      { characterName: mode === "takeout" ? "外卖频道" : "购物App" },
      { skipOutputRegex: true, appId: mode === "takeout" ? "shopping_takeout" : "shopping" },
    );

    if (!rawOutput.trim()) {
      return { catalog: null, error: "LLM 返回为空", rawOutput };
    }

    const catalog = parseShoppingCatalog(rawOutput, categories, mode, region);
    if (!catalog) {
      return { catalog: null, error: "未找到有效的分类推荐商品块", rawOutput };
    }

    return { catalog, rawOutput };
  } catch (error) {
    return {
      catalog: null,
      error: error instanceof Error ? error.message : "生成失败",
      rawOutput: "",
    };
  }
}

export async function generateShoppingCategoryItems(
  category: ShoppingCategoryConfig,
  context: { mode?: ShoppingMode; region?: ShoppingRegionConfig } = {},
): Promise<ShoppingCategoryRefreshResult> {
  const apiConfig = resolveShoppingApiConfig();
  if (!apiConfig) {
    return { category: null, error: "未找到可用的 API 配置", rawOutput: "" };
  }

  const mode: ShoppingMode = context.mode ?? "mall";
  const region = context.region ?? SHOPPING_REGIONS[0];
  const prompt = buildSingleCategoryPrompt(category, mode, region);

  try {
    const rawOutput = await sendLLMRequest(
      apiConfig,
      null,
      [{ role: "user", content: prompt }],
      [],
      { characterName: `${mode === "takeout" ? "外卖" : "购物"}·${category.title}` },
      { skipOutputRegex: true, appId: mode === "takeout" ? "shopping_takeout_category" : "shopping_category" },
    );

    if (!rawOutput.trim()) {
      return { category: null, error: "LLM 返回为空", rawOutput };
    }

    const seen = new Set<string>();
    const items: CheckPhoneShoppingProduct[] = [];
    const parsed = extractProductBlocks(rawOutput, ["推荐", "商品", "餐品", "搜索结果"])
      .sort((a, b) => a.order - b.order)
      .map((block, index) => parseProductWithContext(block, index, [category], mode, region, category).product)
      .filter((item): item is CheckPhoneShoppingProduct => Boolean(item));

    for (const item of parsed) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }

    if (items.length === 0) {
      return { category: null, error: `未解析到「${category.title}」的有效商品块`, rawOutput };
    }

    return {
      category: {
        id: category.id,
        title: category.title,
        subtitle: category.subtitle,
        items,
      },
      rawOutput,
    };
  } catch (error) {
    return {
      category: null,
      error: error instanceof Error ? error.message : "局部刷新失败",
      rawOutput: "",
    };
  }
}

export async function generateShoppingSearchResults(
  query: string,
  searchPrompt: string,
  context: ShoppingGenerationContext = {},
): Promise<ShoppingSearchResponse> {
  const normalizedQuery = cleanText(query, 80);
  if (!normalizedQuery) {
    return { result: null, error: "请输入搜索词", rawOutput: "" };
  }

  const apiConfig = resolveShoppingApiConfig();
  if (!apiConfig) {
    return { result: null, error: "未找到可用的 API 配置", rawOutput: "" };
  }

  const mode: ShoppingMode = context.mode ?? "mall";
  const region = context.region ?? SHOPPING_REGIONS[0];
  const categories = resolveCategoriesForMode(mode, context.categories);
  const defaultTemplate = mode === "takeout" ? DEFAULT_TAKEOUT_SEARCH_PROMPT : DEFAULT_SHOPPING_SEARCH_PROMPT;
  const prompt = applyShoppingTemplateVariables(searchPrompt || defaultTemplate, {
    mode,
    region,
    categories,
    query: normalizedQuery,
  });

  try {
    const rawOutput = await sendLLMRequest(
      apiConfig,
      null,
      [{ role: "user", content: prompt }],
      [],
      { characterName: mode === "takeout" ? "外卖搜索" : "购物App" },
      { skipOutputRegex: true, appId: mode === "takeout" ? "shopping_takeout_search" : "shopping_search" },
    );

    if (!rawOutput.trim()) {
      return { result: null, error: "LLM 返回为空", rawOutput };
    }

    const items = parseShoppingSearchResult(rawOutput, normalizedQuery, mode, region);
    if (items.length === 0) {
      return { result: null, error: "未找到有效的搜索结果商品块", rawOutput };
    }

    return {
      result: {
        query: normalizedQuery,
        items,
        generatedAt: new Date().toISOString(),
        mode,
        regionId: region.id,
      },
      rawOutput,
    };
  } catch (error) {
    return {
      result: null,
      error: error instanceof Error ? error.message : "搜索失败",
      rawOutput: "",
    };
  }
}

export async function previewShoppingPromptPayload(
  mode: "catalog" | "search",
  params?: {
    query?: string;
    refreshPrompt?: string;
    searchPrompt?: string;
    shoppingMode?: ShoppingMode;
    settings?: Partial<ShoppingSettings>;
  },
): Promise<{ messages: LLMMessage[]; characterName: string; model: string; presetName: string }> {
  const apiConfig = resolveShoppingApiConfig();
  if (!apiConfig) throw new Error("未找到可用的 API 配置");
  const shoppingMode: ShoppingMode = params?.shoppingMode ?? params?.settings?.activeMode ?? "mall";
  const region = resolveShoppingRegion(
    params?.settings?.activeRegionId,
    params?.settings?.customRegionName,
    params?.settings?.customCurrencySymbol,
  );
  const categories = resolveCategoriesForMode(
    shoppingMode,
    shoppingMode === "takeout" ? params?.settings?.takeoutCategories : params?.settings?.mallCategories,
  );
  const defaultTemplate = mode === "search"
    ? (shoppingMode === "takeout" ? DEFAULT_TAKEOUT_SEARCH_PROMPT : DEFAULT_SHOPPING_SEARCH_PROMPT)
    : (shoppingMode === "takeout" ? DEFAULT_TAKEOUT_REFRESH_PROMPT : DEFAULT_SHOPPING_REFRESH_PROMPT);
  const rawTemplate = mode === "search"
    ? (params?.searchPrompt || defaultTemplate)
    : (params?.refreshPrompt || defaultTemplate);
  const prompt = applyShoppingTemplateVariables(rawTemplate, {
    mode: shoppingMode,
    region,
    categories,
    query: mode === "search" ? (params?.query?.trim() || (shoppingMode === "takeout" ? "奶茶" : "礼物")) : undefined,
  });
  const messages = [{
    role: "user" as const,
    content: prompt,
    _debugMeta: { marker: mode === "search" ? "shopping_search" : "shopping_catalog" },
  }];
  return {
    messages: previewMessagesForApi(apiConfig, null, messages),
    characterName: mode === "search" ? (shoppingMode === "takeout" ? "外卖搜索" : "购物搜索") : (shoppingMode === "takeout" ? "外卖频道" : "购物App"),
    model: apiConfig.defaultModel,
    presetName: "(无预设)",
  };
}
