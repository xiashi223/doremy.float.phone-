// 栖星第二期 · 栖星茶歇（特饮/甜点 + 群聊共居）配方映射与星环速览引擎（0 Token）。

import type { PlanetArchetype, PlanetGenome } from "./stardwell-planet";
import type { StardwellChatSummary } from "./stardwell-chat-index";
import type {
  BistroCreation,
  BistroIngredientSnapshot,
  BistroMode,
  BistroRarity,
  RingSummaryRecord,
} from "./stardwell-bistro-storage";
import { renderBistroPixelSprite } from "./stardwell-bistro-sprite";

function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function pick<T>(arr: ReadonlyArray<T>, seed: number): T {
  return arr[Math.abs(Math.floor(seed)) % arr.length] ?? arr[0];
}

export const DRINK_BASE_MAP: Record<PlanetArchetype, { label: string; top: string; mid: string; end: string }> = {
  terran: { label: "海盐青屿露", top: "清冽海风与柠檬皮屑", mid: "淡淡青草与白桃清甜", end: "微微回甘的盐渍潮意" },
  ocean: { label: "盐渍潮汐", top: "冰凉蓝柑与海盐微沫", mid: "透亮柑橘与薄雾花香", end: "绵长安静的深海矿感" },
  gas: { label: "彩带苏打", top: "轻盈跳动的细密气泡", mid: "奶香覆盆子与白葡萄", end: "柔和散开的棉花糖尾韵" },
  ice: { label: "碎冰月光", top: "清寒冰晶与薄荷冷息", mid: "雪梨汁与淡茉莉茶汤", end: "如月色般干净的回凉" },
  volcanic: { label: "炙烤琥珀", top: "微焦黑糖与烟熏橙皮", mid: "厚实红茶与暖辛香料", end: "久久停驻的炉火余温" },
  desert: { label: "金砂蜜酿", top: "干爽杏仁与暖风蜂蜜", mid: "熟无花果与琥珀糖浆", end: "温柔干燥的日落余香" },
  moss: { label: "翠苔冷萃", top: "露水苔藓与青柚皮", mid: "清苦抹茶与嫩竹叶香", end: "悠长清爽的森林尾调" },
  sakura: { label: "晚樱露", top: "轻柔盐渍樱瓣香气", mid: "粉桃果泥与白露酒韵", end: "若有似无的春夜花甜" },
  core: { label: "曦光暖饮", top: "温热桂花与淡金蜜", mid: "柔滑燕麦奶与甜橙", end: "像夜灯一样安稳的暖意" },
};

export const DESSERT_BASE_MAP: Record<PlanetArchetype, { label: string; texture: string; sweet: string; aroma: string }> = {
  terran: { label: "海盐莓果戚风", texture: "蓬松轻软，像踩在暖风里的云", sweet: "三分微甜，带一点俏皮海盐", aroma: "现烤蛋奶混着新鲜莓果酸" },
  ocean: { label: "潮汐蓝柑果冻慕斯", texture: "先清滑颤动，后化作轻盈慕斯", sweet: "清甜不腻，宛如夏夜浅浪", aroma: "凉爽蓝柑皮与淡白花" },
  gas: { label: "晕染千层糖丝", texture: "层层薄软，顶上缠着脆丝糖", sweet: "柔甜绵密，如暮色慢慢铺开", aroma: "轻乳脂与烤香草籽" },
  ice: { label: "碎冰琉璃雪媚娘", texture: "外皮糯软微凉，内里藏脆晶", sweet: "轻盈清冽，尾段泛出淡雪甜", aroma: "冷冽茉莉与雪梨水汽" },
  volcanic: { label: "熔岩黑巧布蕾", texture: "脆壳轻敲裂开，内芯温润流心", sweet: "醇厚微苦，黑巧收住多余甜腻", aroma: "炙焦焦糖与烘烤可可豆" },
  desert: { label: "琥珀蜂蜜咸蛋黄塔", texture: "酥皮一碰掉渣，馅心细腻沙绵", sweet: "咸甜交错，温润饱满", aroma: "熟蜂蜜与黄油酥香" },
  moss: { label: "抹茶苔原开心果泡芙", texture: "微脆酥皮包裹浓郁软滑内馅", sweet: "克制茶甘，苦甜平衡得刚好", aroma: "宇治抹茶与坚果烘香" },
  sakura: { label: "樱花水信玄饼", texture: "透亮颤巍巍，入口如春露化开", sweet: "纤细花甜，伴一抹淡粉果香", aroma: "晚樱与白桃清气" },
  core: { label: "流心奶黄热舒芙蕾", texture: "刚出炉晃动云朵，内里金黄流心", sweet: "暖润丰盈，抚平所有疲倦", aroma: "暖烘黄油与淡桂花蜜" },
};

export const EDGE_MOTIF_GARNISH: Record<string, string> = {
  none: "星屑糖粉",
  sprout: "薄荷嫩芽",
  crystal: "晶糖簇",
  spire: "焦糖尖塔",
  ears: "黑巧耳片",
  bloom: "糖霜花苞",
};

export const WEATHER_GARNISH_MAP: Record<string, string> = {
  clear: "澄澈金箔碎片",
  cloudy: "疏云轻奶盖",
  fog: "烟熏糖雾罩",
  rain: "潮雾薄荷露珠",
  snow: "霜糖雪边 / 椰蓉",
  storm: "跳跳雷电糖晶",
};

export type BistroTechnique = { id: string; label: string; hint: string; process: string };

export const DRINK_TECHNIQUES: ReadonlyArray<BistroTechnique> = [
  { id: "shake", label: "轻摇", hint: "气泡细腻", process: "手腕轻轻晃开细密气泡，冰块与星光酒液碰出清脆节拍，香气一层层舒展开来。" },
  { id: "chill", label: "冰镇", hint: "透亮清冽", process: "整只酒杯先浸入极冷星雾，杯壁立刻挂满薄薄水珠，再缓缓注进分层基酒。" },
  { id: "torch", label: "炙烤", hint: "暖香微焦", process: "短促火苗轻轻掠过橙皮与糖边，空气里瞬间荡开一阵温柔的烟熏焦香。" },
  { id: "starlight", label: "静置星光", hint: "稀有倾向", process: "把调好的酒杯摆到窗沿，什么也不催促，静静等月色与星尘自己落进液面。" },
  { id: "overshake", label: "摇过头", hint: "易出状况", process: "不小心多摇了十几下！盖子打开的瞬间浮起一朵圆滚滚的泡沫云，差点溢满吧台。" },
];

export const DESSERT_TECHNIQUES: ReadonlyArray<BistroTechnique> = [
  { id: "chill_set", label: "低温冰凝", hint: "晶莹剔透", process: "把果冻与慕斯送进低温星霜箱，时间把气泡磨平，凝出如镜子般光滑的色晕。" },
  { id: "slow_bake", label: "慢火烘烤", hint: "香气醇厚", process: "守着温热的炉窗慢慢烘烤，金黄甜香沿着缝隙溜出来，连路过的小猫都停下了步。" },
  { id: "caramelize", label: "喷枪炙焦", hint: "脆壳流心", process: "细砂糖在炙热光点下噗噗融成琥珀脆壳，冷却两秒就发出让人愉悦的咔嚓声。" },
  { id: "pipe", label: "手工裱花", hint: "精致颜值", process: "屏住呼吸挤出一圈蓬松奶油纹路，再小心放上装饰小件，像完成一件迷你雕塑。" },
  { id: "extra_sugar", label: "多撒一把糖", hint: "易出状况", process: "手抖多抖落了一勺星屑糖霜，整只瓷盘像是突然下起了一场甜丝丝的初雪。" },
];

const RANDOM_EVENTS_DRINK: ReadonlyArray<string> = [
  "星环碎冰多加了两粒，杯壁悄然结出一层细碎冰花。",
  "最后一滴果露落下时，杯口竟然浮起了一个圆滚滚的小光圈。",
  "摇壶晃出像风铃一样好听的闷响，连灯塔的猫都偏头看了一眼。",
  "冰块缓缓融化，让原本分明的两层色彩晕染成了温柔的黄昏渐变。",
];

const RANDOM_EVENTS_DESSERT: ReadonlyArray<string> = [
  "星环糖片在炉温里微微膨胀，意外弯成了一颗俏皮的小彗星。",
  "奶盖轻轻塌了一角，却恰好严丝合缝地盖住了最甜的那一点果心。",
  "糖霜落进瓷盘边缘，拼出了像迷你星座一样的细小散点。",
  "刚端上桌时奶油尖还微微晃动了一下，像是迫不及待要和你打招呼。",
];

const HIDDEN_REACTIONS: ReadonlyArray<string> = [
  "双星混调触发了隐藏化学反应！杯/盘边浮起一层极淡暖金星辉，收录为罕见风味。",
  "不同原型的香气恰好互补，竟激发出名单之外的隐藏层次，掌柜忍不住记下了比例。",
];

export const TOTAL_CODEX_ESTIMATE = 9 * 6 * 5 * 2;

export function makeCodexKeys(mode: BistroMode, ingredients: BistroIngredientSnapshot[], weather: string, techniqueId: string): string[] {
  return ingredients.map(i => `${mode}|${i.archetype}|${weather}|${techniqueId}`);
}

export function buildIngredientSnapshot(input: {
  characterId: string;
  characterName: string;
  planetName: string;
  genome: PlanetGenome;
  mode: BistroMode;
}): BistroIngredientSnapshot {
  const baseLabel = input.mode === "drink"
    ? DRINK_BASE_MAP[input.genome.archetype].label
    : DESSERT_BASE_MAP[input.genome.archetype].label;
  return {
    characterId: input.characterId,
    characterName: input.characterName,
    planetName: input.planetName,
    archetype: input.genome.archetype,
    archetypeLabel: input.genome.archetypeLabel,
    baseLabel,
    seed: input.genome.seed,
    paletteHexes: [
      input.genome.palette.css.deep,
      input.genome.palette.css.base,
      input.genome.palette.css.mid,
      input.genome.palette.css.high,
      input.genome.palette.css.accent,
    ],
    hasRing: input.genome.hasRing,
    moonCount: input.genome.moonCount,
    edgeMotif: input.genome.edgeMotif,
    hasAurora: input.genome.hasAurora,
    hasComet: input.genome.hasComet,
    craterCount: input.genome.craterCount,
    bandCount: input.genome.bandCount,
    iridescent: input.genome.iridescent,
    moonHasRing: input.genome.moonHasRing,
  };
}

function buildCreationName(mode: BistroMode, ingredients: BistroIngredientSnapshot[], weatherLabel: string, solarTerm: string, seed: number): string {
  const prefixPool = mode === "drink"
    ? [solarTerm, `${weatherLabel}夜`, "星环", "潮汐", "微光", "晚风"]
    : [solarTerm, "云朵", "琥珀", "星霜", "半熟", "初雪"];
  const firstBase = ingredients[0]?.baseLabel ?? (mode === "drink" ? "星露" : "云糕");
  const suffix = ingredients.length >= 3
    ? (mode === "drink" ? "三星特调" : "三星拼盘")
    : ingredients.length === 2
    ? (mode === "drink" ? "双星特调" : "共居拼盘")
    : pick(mode === "drink" ? ["", "苏打", "特饮", "微醺"] : ["", "小点", "甜糕", "茶点"], seed);
  const pref = pick(prefixPool, seed + ingredients.length * 7);
  return `${pref} · ${firstBase}${ingredients.length >= 2 ? `·${suffix}` : suffix}`.slice(0, 26);
}

export function craftBistroCreation(input: {
  mode: BistroMode;
  ingredients: BistroIngredientSnapshot[];
  techniqueId: string;
  weatherCondition: string;
  weatherLabel: string;
  solarTerm: string;
  festivalLabel?: string;
  quoteText?: string;
  quoteSource?: string;
  groupSessionId?: string;
  groupName?: string;
}): BistroCreation {
  const techs = input.mode === "drink" ? DRINK_TECHNIQUES : DESSERT_TECHNIQUES;
  const tech = techs.find(t => t.id === input.techniqueId) ?? techs[0];
  const primary = input.ingredients[0];
  const seed = (primary?.seed ?? 1) + (Date.now() % 10000) + input.ingredients.length * 131;

  const isMulti = input.ingredients.length >= 2;
  const distinctArchetypes = new Set(input.ingredients.map(i => i.archetype)).size;
  const isHiddenReaction = isMulti && distinctArchetypes >= 2 && (Math.random() < 0.42 || tech.id === "starlight" || tech.id === "pipe");
  const rarity: BistroRarity = isHiddenReaction || Boolean(input.festivalLabel && Math.random() < 0.55)
    ? "epic"
    : (isMulti || tech.id === "starlight" || tech.id === "overshake" || tech.id === "extra_sugar" || Math.random() < 0.3)
    ? "rare"
    : "common";
  const rarityLabel = rarity === "epic" ? "史诗" : rarity === "rare" ? "稀有" : "常见";

  const pA = primary?.paletteHexes ?? ["#2b3a54", "#5f88b8", "#a2c4df", "#f2e6d6", "#e4a88e"];
  const pB = input.ingredients[1]?.paletteHexes;
  const pC = input.ingredients[2]?.paletteHexes;
  const palette = pC
    ? [pA[0], pB?.[1] ?? pA[1], pC[2] ?? pA[2], pA[3], pC[4] ?? pB?.[4] ?? pA[4]]
    : pB
    ? [pA[0], pA[1], pB[2] ?? pA[2], pA[3], pB[4] ?? pA[4]]
    : pA;

  const anyRing = input.ingredients.some(i => i.hasRing);
  const maxMoons = Math.max(...input.ingredients.map(i => i.moonCount), 0);
  const anyAurora = input.ingredients.some(i => i.hasAurora || i.iridescent);
  const anyComet = input.ingredients.some(i => i.hasComet);
  const firstMotif = input.ingredients.find(i => i.edgeMotif && i.edgeMotif !== "none")?.edgeMotif ?? primary?.edgeMotif ?? "none";

  const weatherGarnish = WEATHER_GARNISH_MAP[input.weatherCondition] ?? "星屑糖粉";
  const motifGarnish = EDGE_MOTIF_GARNISH[firstMotif] ?? "星屑糖粉";
  const ringGarnish = anyRing ? (input.mode === "drink" ? "绕杯焦糖星环" : "立体焦糖星环") : "";
  const moonGarnish = maxMoons > 0 ? (input.mode === "drink" ? `${maxMoons}颗浮珠卫星` : `${maxMoons}颗马卡龙卫星`) : "";
  const auroraGarnish = anyAurora ? (input.ingredients.some(i => i.iridescent) ? "虹彩釉光" : "极光薄雾") : "";
  const cometGarnish = anyComet ? (input.mode === "drink" ? "彗星拉糖签" : "金箔彗星尾") : "";
  const garnishLabel = [ringGarnish, moonGarnish, cometGarnish, auroraGarnish, weatherGarnish, motifGarnish].filter(Boolean).slice(0, 4).join(" + ");

  const name = buildCreationName(input.mode, input.ingredients, input.weatherLabel, input.solarTerm, seed);
  const spriteDataUrl = renderBistroPixelSprite({
    mode: input.mode,
    palette,
    weather: input.weatherCondition,
    hasRing: anyRing,
    moonCount: maxMoons,
    edgeMotif: firstMotif,
    isHiddenReaction,
    seed,
    ingredients: input.ingredients,
  });

  const arch = (primary?.archetype as PlanetArchetype) || "terran";
  const extraBases = input.ingredients.slice(1).map(i => i.baseLabel).join("与");
  const noteLabels: [string, string, string] = input.mode === "drink" ? ["前调", "中调", "尾调"] : ["口感", "甜度", "香气"];
  const noteValues: [string, string, string] = input.mode === "drink"
    ? [
        `${DRINK_BASE_MAP[arch].top}，衬着${weatherGarnish}${anyAurora ? "与极光微晕" : ""}`,
        `${DRINK_BASE_MAP[arch].mid}${extraBases ? `，叠入${extraBases}的星球冰球` : ""}`,
        `${DRINK_BASE_MAP[arch].end}（${tech.label}收尾）`,
      ]
    : [
        `${DESSERT_BASE_MAP[arch].texture}${extraBases ? `，佐以${extraBases}星球拼盘` : ""}`,
        `${DESSERT_BASE_MAP[arch].sweet}`,
        `${DESSERT_BASE_MAP[arch].aroma}，点缀${weatherGarnish}${anyComet ? "与金箔彗星尾" : ""}`,
      ];

  const eventPool = input.mode === "drink" ? RANDOM_EVENTS_DRINK : RANDOM_EVENTS_DESSERT;
  const eventText = isHiddenReaction
    ? pick(HIDDEN_REACTIONS, seed)
    : (tech.id === "overshake" || tech.id === "extra_sugar" || Math.random() < 0.55)
    ? pick(eventPool, seed)
    : undefined;

  const charNames = input.ingredients.map(i => i.characterName).join("、");
  const groupTag = input.groupName ? `「${input.groupName}」的` : "";
  const planetHint = anyRing ? "转着星环" : anyComet ? "带着彗星尾" : anyAurora ? "泛着极光" : "藏着星球纹路";
  const characterReview = isMulti
    ? `${charNames}围在${groupTag}吧台边一人尝了一口：“${input.mode === "drink" ? `杯里居然悬浮着${input.ingredients.length}颗${planetHint}的小冰球，混在一起越喝越温柔。` : `这一盘${planetHint}的星球拼盘刚好够我们边聊边分着吃，甜度也刚刚好。`}”`
    : `${primary?.characterName || "角色"}轻轻端详着眼前这颗${planetHint}的小星球：“${input.mode === "drink" ? "第一口带着今天天气和星光的味道，很适合慢慢喝完。" : "摆盘细腻得像把一整颗迷你星球搬上了瓷碟，舍不得一下子切开呢。"}”`;

  return {
    id: makeId(input.mode === "drink" ? "drk" : "dst"),
    mode: input.mode,
    name,
    rarity,
    rarityLabel,
    spriteDataUrl,
    palette,
    ingredients: input.ingredients,
    ...(input.groupSessionId ? { groupSessionId: input.groupSessionId } : {}),
    ...(input.groupName ? { groupName: input.groupName } : {}),
    weatherCondition: input.weatherCondition,
    weatherLabel: input.weatherLabel,
    solarTerm: input.solarTerm,
    ...(input.festivalLabel ? { festivalLabel: input.festivalLabel } : {}),
    garnishLabel,
    techniqueId: tech.id,
    techniqueLabel: tech.label,
    processText: tech.process,
    ...(eventText ? { eventText } : {}),
    ...(isHiddenReaction ? { isHiddenReaction: true } : {}),
    noteLabels,
    noteValues,
    ...(input.quoteText?.trim() ? { quoteText: input.quoteText.trim().slice(0, 120) } : {}),
    ...(input.quoteSource ? { quoteSource: input.quoteSource } : {}),
    characterReview,
    reviewIsAi: false,
    userNote: "",
    pinned: false,
    codexKeys: makeCodexKeys(input.mode, input.ingredients, input.weatherCondition, tech.id),
    createdAt: new Date().toISOString(),
  };
}

export function formatBistroShareText(item: BistroCreation): string {
  const kind = item.mode === "drink" ? "栖星特饮" : "栖星甜点";
  const ing = item.ingredients.map(i => `${i.characterName}·${i.baseLabel}`).join(" + ");
  const lines = [
    `【${kind}】${item.name}（${item.rarityLabel}）`,
    `原料：${ing}`,
    `时令：${item.solarTerm} · ${item.weatherLabel}｜手法：${item.techniqueLabel}`,
    `${item.noteLabels[0]}：${item.noteValues[0]}`,
    `${item.noteLabels[1]}：${item.noteValues[1]}`,
    `${item.noteLabels[2]}：${item.noteValues[2]}`,
  ];
  if (item.quoteText) lines.push(`题词：「${item.quoteText}」`);
  lines.push(`品鉴：${item.characterReview}`);
  return lines.join("\n");
}

export function buildQuickRingSummary(input: {
  characterId: string;
  characterName: string;
  planetName: string;
  summary: StardwellChatSummary;
  recentFavoriteContents: string[];
  bistroCount: number;
}): RingSummaryRecord {
  const now = Date.now();
  const sevenDaysAgo = new Date(now - 7 * 86_400_000);
  let weekCount = 0;
  let peakDay = "";
  let peakDayCount = 0;
  for (let i = 0; i < 7; i += 1) {
    const d = new Date(now - i * 86_400_000);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const c = input.summary.dailyCounts[key] || 0;
    weekCount += c;
    if (c > peakDayCount) {
      peakDayCount = c;
      peakDay = key.slice(5);
    }
  }
  let peakHour = 0;
  let peakHourCount = 0;
  input.summary.hourlyDistribution.forEach((c, h) => {
    if (c > peakHourCount) {
      peakHourCount = c;
      peakHour = h;
    }
  });
  const topMedia = input.summary.mediaCounts.slice(0, 3).map(m => `${m.label} ${m.count}`).join("、") || "文字为主";
  const periodStart = `${sevenDaysAgo.getMonth() + 1}/${sevenDaysAgo.getDate()}`;
  const nowDate = new Date(now);
  const periodEnd = `${nowDate.getMonth() + 1}/${nowDate.getDate()}`;
  const body = [
    `在 ${periodStart}–${periodEnd} 这七天里，你与${input.characterName}在「${input.planetName}」附近留下了 ${weekCount} 条对话回响${peakDay ? `，其中 ${peakDay} 最热闹（${peakDayCount} 条）` : ""}。最常亮起灯火的时段落在 ${String(peakHour).padStart(2, "0")}:00 前后，往来内容以「${topMedia}」为主。`,
    input.recentFavoriteContents.length > 0
      ? `期间值得珍藏的话语也妥帖收进了档案柜，例如“${input.recentFavoriteContents[0].slice(0, 48)}${input.recentFavoriteContents[0].length > 48 ? "…" : ""}”。${input.bistroCount > 0 ? `茶歇柜里则攒下了 ${input.bistroCount} 份限定作品，给这周添了微甜的注脚。` : "什么时候想换换口味，也可以去栖星茶歇调一杯今日限定。"}`
      : `这周虽然还没添新收藏，但每一次停驻与回应都替星环存下了安稳的亮度。${input.bistroCount > 0 ? `茶歇柜里的 ${input.bistroCount} 份藏品依然在柜架上轻轻发亮。` : "去楼层里挑一句喜欢的话入酒，或点开茶歇柜小试一杯，都会很好玩。"}`,
    `以上速览完全由本地统计生成（0 Token）。若想读一段更鲜活、结合近期聊天内容的城市编年史或酒馆周报，随时点下方「AI 叙事总结」手动生成并永久留档。`,
  ].join("\n\n");

  return {
    id: makeId("sum"),
    characterId: input.characterId,
    characterName: input.characterName,
    planetName: input.planetName,
    mode: "quick",
    daysLabel: `${periodStart}–${periodEnd}`,
    title: `近 7 日速览 · ${input.planetName}`,
    body,
    createdAt: new Date().toISOString(),
  };
}
