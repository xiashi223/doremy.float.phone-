import { getChinaCalendarMark } from "./calendar-china";
import { getLunarInfoByIso } from "./lunar";
import type { PlanetArchetype } from "./stardwell-planet";
import type { StardwellWeatherCache } from "./stardwell-storage";

export type WeatherCondition = "clear" | "cloudy" | "fog" | "rain" | "snow" | "storm";

export type SolarTermInfo = {
  name: string;
  season: "春" | "夏" | "秋" | "冬";
  isExactDay: boolean;
  mood: string;
  particleTint: [number, number, number];
};

export type AlmanacSnapshot = {
  isoDate: string;
  lunarText: string;
  solarTerm: SolarTermInfo;
  festivalLabel: string | null;
  festivalDescription: string | null;
  festivalTint: [number, number, number] | null;
  hasSpecialOverlay: boolean;
};

export type CityMetrics = {
  companionDays: number;
  evolutionBillionYears: number;
  population: number;
  populationLabel: string;
  ecology: number;
  energy: number;
  happiness: number;
  activityState: "thriving" | "steady" | "quiet";
  activityLabel: string;
  daysSinceLastChat: number | null;
};

export type CityDistrictId = "market" | "lighthouse" | "greenhouse" | "archive";

export type CityDistrictInfo = {
  id: CityDistrictId;
  name: string;
  subtitle: string;
};

export const CITY_DISTRICTS: ReadonlyArray<CityDistrictInfo> = [
  { id: "market", name: "浅海市集", subtitle: "潮汐摊位与夜灯" },
  { id: "lighthouse", name: "星辉灯塔", subtitle: "轨道与雾海引航" },
  { id: "greenhouse", name: "高空温室", subtitle: "苔藓苗床与云窗" },
  { id: "archive", name: "旧档案街", subtitle: "铭文石阶与钟楼" },
];

export type WeatherImpactDetail = {
  condition: WeatherCondition;
  eco: number;
  eng: number;
  hap: number;
  headline: string;
  description: string;
  cityEffect: string;
};

export function getWeatherImpactDetail(condition: WeatherCondition): WeatherImpactDetail {
  switch (condition) {
    case "rain":
      return {
        condition,
        eco: 7,
        eng: -2,
        hap: 1,
        headline: "润泽季雨 · 生态上扬",
        description: "细腻的雨丝垂落浅海与梯田，蓄水塔与苔藓屋顶同时充盈。雨水洗亮了旧石街的铭文，也把远方漂浮的星尘压低成近在眼前的薄光。",
        cityEffect: "高空温室关闭外层通风窗转为集露模式，采能阵输出略缓，街巷行人放慢脚步，在廊檐下听雨喝热饮。",
      };
    case "snow":
      return {
        condition,
        eco: 1,
        eng: -5,
        hap: 4,
        headline: "初雪静夜 · 幸福轻涨",
        description: "细碎雪尘沿着大气外缘盘旋降下，给屋脊、钟楼与浅海浮桥覆上一层松软银边。整颗星球的声响像是被轻轻收窄，只剩暖灯在窗纸后微微发亮。",
        cityEffect: "供暖回路消耗略增，能源读数小幅回落；市集提前点起碳火暖炉，居民彼此分享热汤，氛围格外安宁。",
      };
    case "storm":
      return {
        condition,
        eco: -2,
        eng: -7,
        hap: -3,
        headline: "短促磁暴 · 低耗守望",
        description: "高空掠过一阵急促的雷光与磁扰，星环外沿泛起细碎紫白闪弧。城市迅速切入防风与护盾巡检状态，等待风暴过境后的澄澈天光。",
        cityEffect: "灯塔调高穿透光束亮度，温室落下防雹格栅，轨道采能暂转储备电池，街巷暂歇喧闹。",
      };
    case "fog":
      return {
        condition,
        eco: 3,
        eng: -1,
        hap: 0,
        headline: "低空雾带 · 柔光静境",
        description: "乳白色的薄雾缠绕在海岸与高桥之间，整座城邦像被轻轻放进一只温润的玻璃罩里。远处灯火晕成一团团安静的琥珀色光球。",
        cityEffect: "露水补足了表层植被水分，灯塔改用长波信标，行人在雾中习惯用低声哼唱或铃音彼此回应。",
      };
    case "cloudy":
      return {
        condition,
        eco: 2,
        eng: 1,
        hap: 2,
        headline: "疏云舒卷 · 平稳温和",
        description: "蓬松的浅云层在昼夜线上缓缓平移，挡去过于直白的日照，留下舒适柔和的漫射天光。海面与屋顶都呈现温柔的灰蓝与暖白层次。",
        cityEffect: "温室进入均衡光合时段，采能阵稳定蓄电，浅海市集的露天布棚不必收起，适合漫步与修缮。",
      };
    default:
      return {
        condition: "clear",
        eco: 3,
        eng: 6,
        hap: 5,
        headline: "澄澈晴空 · 采能满盈",
        description: "大气通透无遮，光斑干净地落在大陆轮廓与浅海波纹上。白天可以清晰辨认高空温室的玻璃反光，入夜后星环与伴星的倒影分外明亮。",
        cityEffect: "轨道采能阵全功率蓄电，航路清晰无阻，灯塔与市集都将迎来热闹清爽的一整天。",
      };
  }
}

export type PlanetChronicleEntry = {
  id: string;
  badge: string;
  title: string;
  detail: string;
  expandedDetail: string;
  kind: "stage" | "almanac" | "weather" | "activity" | "offline" | "city" | "choice" | "request" | "chain";
  stageHint?: number;
};

const SOLAR_TERMS_ORDERED: ReadonlyArray<{
  name: string;
  month: number;
  c20: number;
  c21: number;
  season: "春" | "夏" | "秋" | "冬";
  mood: string;
  tint: [number, number, number];
}> = [
  { name: "小寒", month: 1, c20: 6.11, c21: 5.4055, season: "冬", mood: "冰晶沿着赤道缓慢结霜", tint: [176, 224, 255] },
  { name: "大寒", month: 1, c20: 20.84, c21: 20.12, season: "冬", mood: "极夜风带来细密霜尘", tint: [200, 232, 255] },
  { name: "立春", month: 2, c20: 4.6295, c21: 3.87, season: "春", mood: "冰壳下传出第一声潮涌", tint: [148, 240, 178] },
  { name: "雨水", month: 2, c20: 19.4599, c21: 18.73, season: "春", mood: "暖雾聚成第一场星雨", tint: [130, 210, 255] },
  { name: "惊蛰", month: 3, c20: 6.3826, c21: 5.63, season: "春", mood: "地磁微震唤醒深谷光脉", tint: [248, 214, 118] },
  { name: "春分", month: 3, c20: 21.4155, c21: 20.646, season: "春", mood: "昼夜等长，环带平衡舒展", tint: [168, 238, 198] },
  { name: "清明", month: 4, c20: 5.59, c21: 4.81, season: "春", mood: "浅海泛起透明的苔绿微光", tint: [142, 232, 166] },
  { name: "谷雨", month: 4, c20: 20.888, c21: 20.1, season: "春", mood: "高空云团变得饱满蓬松", tint: [138, 222, 216] },
  { name: "立夏", month: 5, c20: 6.318, c21: 5.52, season: "夏", mood: "日照增强，浅海暖流扩张", tint: [255, 198, 112] },
  { name: "小满", month: 5, c20: 21.86, c21: 21.04, season: "夏", mood: "新陆地的草海渐渐连片", tint: [176, 238, 114] },
  { name: "芒种", month: 6, c20: 6.5, c21: 5.678, season: "夏", mood: "金色孢子随季风越过海岸", tint: [250, 218, 96] },
  { name: "夏至", month: 6, c20: 22.2, c21: 21.37, season: "夏", mood: "极昼半球映出耀眼亮弧", tint: [255, 178, 86] },
  { name: "小暑", month: 7, c20: 7.928, c21: 7.108, season: "夏", mood: "积云在午后堆成白色高塔", tint: [255, 152, 108] },
  { name: "大暑", month: 7, c20: 23.65, c21: 22.83, season: "夏", mood: "地核脉动炽热，极光跳跃", tint: [255, 122, 86] },
  { name: "立秋", month: 8, c20: 8.35, c21: 7.5, season: "秋", mood: "晚风替云带染上浅金色", tint: [248, 188, 116] },
  { name: "处暑", month: 8, c20: 23.95, c21: 23.13, season: "秋", mood: "热浪退散，天空变得清澈", tint: [232, 198, 152] },
  { name: "白露", month: 9, c20: 8.44, c21: 7.646, season: "秋", mood: "清晨的岩壳挂满细碎露光", tint: [198, 224, 245] },
  { name: "秋分", month: 9, c20: 23.822, c21: 23.042, season: "秋", mood: "晨昏线切出工整的双色球面", tint: [242, 174, 142] },
  { name: "寒露", month: 10, c20: 9.098, c21: 8.318, season: "秋", mood: "伴星边缘掠过一缕冷色尘尾", tint: [184, 206, 240] },
  { name: "霜降", month: 10, c20: 24.218, c21: 23.438, season: "秋", mood: "高纬度峰顶覆上初霜", tint: [222, 228, 250] },
  { name: "立冬", month: 11, c20: 8.218, c21: 7.438, season: "冬", mood: "浅海放缓涌动，进入敛藏季", tint: [164, 202, 245] },
  { name: "小雪", month: 11, c20: 23.08, c21: 22.36, season: "冬", mood: "薄雪粉尘在大气外沿打旋", tint: [224, 238, 255] },
  { name: "大雪", month: 12, c20: 7.9, c21: 7.18, season: "冬", mood: "两极冰冠扩张，夜灯分外温暖", tint: [236, 244, 255] },
  { name: "冬至", month: 12, c20: 22.6, c21: 21.94, season: "冬", mood: "长夜最深处亮起暖金核心光", tint: [255, 206, 128] },
];

const FESTIVAL_TINTS: Record<string, [number, number, number]> = {
  "春节": [255, 96, 86],
  "除夕": [255, 118, 80],
  "元宵": [255, 214, 102],
  "元旦": [255, 224, 130],
  "情人节": [255, 138, 178],
  "七夕": [236, 152, 255],
  "中秋": [255, 226, 142],
  "端午": [118, 224, 168],
  "清明": [156, 232, 186],
  "重阳": [248, 186, 98],
  "万圣夜": [255, 148, 68],
  "圣诞节": [118, 232, 158],
  "平安夜": [255, 218, 148],
  "跨年夜": [168, 216, 255],
  "冬至": [255, 210, 142],
  "国庆": [255, 112, 92],
};

export const WEATHER_LABELS: Record<WeatherCondition, string> = {
  clear: "晴",
  cloudy: "多云",
  fog: "雾",
  rain: "雨",
  snow: "雪",
  storm: "雷暴",
};

export const PRESET_CITIES: ReadonlyArray<{ name: string; lat: number; lon: number }> = [
  { name: "上海", lat: 31.2304, lon: 121.4737 },
  { name: "北京", lat: 39.9042, lon: 116.4074 },
  { name: "广州", lat: 23.1291, lon: 113.2644 },
  { name: "成都", lat: 30.5728, lon: 104.0668 },
  { name: "杭州", lat: 30.2741, lon: 120.1551 },
  { name: "东京", lat: 35.6762, lon: 139.6503 },
];

function solarTermDay(year: number, c20: number, c21: number): number {
  const y = year % 100;
  const c = year >= 2000 ? c21 : c20;
  return Math.floor(y * 0.2422 + c) - Math.floor((y - 1) / 4);
}

export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function getSolarTermForDate(date: Date): SolarTermInfo {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();

  const allDates: Array<{ def: (typeof SOLAR_TERMS_ORDERED)[number]; ts: number }> = [];
  for (const yr of [year - 1, year]) {
    for (const def of SOLAR_TERMS_ORDERED) {
      const td = solarTermDay(yr, def.c20, def.c21);
      allDates.push({ def, ts: new Date(yr, def.month - 1, td).getTime() });
    }
  }
  const targetTs = new Date(year, month - 1, day).getTime();
  let current = allDates[0];
  if (!current) {
    return {
      name: "春分",
      season: "春",
      isExactDay: false,
      mood: "昼夜等长，环带平衡舒展",
      particleTint: [168, 238, 198],
    };
  }
  for (const item of allDates) {
    if (item.ts <= targetTs && item.ts >= current.ts) current = item;
  }
  return {
    name: current.def.name,
    season: current.def.season,
    isExactDay: current.ts === targetTs,
    mood: current.def.mood,
    particleTint: current.def.tint,
  };
}

export function getAlmanacSnapshot(date = new Date()): AlmanacSnapshot {
  const isoDate = toIsoDate(date);
  const solarTerm = getSolarTermForDate(date);
  const lunar = getLunarInfoByIso(isoDate);
  const mark = getChinaCalendarMark(isoDate);
  const festivalLabel = mark.label ?? null;
  const festivalTint = festivalLabel ? (FESTIVAL_TINTS[festivalLabel] ?? [255, 198, 128]) : null;
  return {
    isoDate,
    lunarText: lunar ? `${lunar.monthLabel}${lunar.dayLabel}` : "",
    solarTerm,
    festivalLabel,
    festivalDescription: mark.description ?? null,
    festivalTint,
    hasSpecialOverlay: Boolean(festivalLabel || solarTerm.isExactDay),
  };
}

export function mapWmoToCondition(code: number): WeatherCondition {
  if (code === 0 || code === 1) return "clear";
  if (code === 2 || code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 71 && code <= 77) return "snow";
  if (code >= 85 && code <= 86) return "snow";
  if (code >= 95) return "storm";
  return "rain";
}

export function getFallbackWeather(seed: number, season: "春" | "夏" | "秋" | "冬"): StardwellWeatherCache {
  const pool: WeatherCondition[] = season === "冬"
    ? ["clear", "cloudy", "snow", "fog"]
    : season === "夏"
    ? ["clear", "cloudy", "rain", "storm"]
    : season === "秋"
    ? ["clear", "cloudy", "fog", "rain"]
    : ["clear", "cloudy", "rain", "fog"];
  const pick = pool[Math.abs(seed + new Date().getDate()) % pool.length] ?? "clear";
  return {
    condition: pick,
    label: WEATHER_LABELS[pick],
    fetchedAt: Date.now(),
    source: "seasonal",
  };
}

export async function fetchOpenMeteoWeather(lat: number, lon: number, cityName?: string): Promise<StardwellWeatherCache> {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=weather_code,temperature_2m&timezone=auto`;
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as { current?: { weather_code?: number; temperature_2m?: number } };
  const code = typeof data.current?.weather_code === "number" ? data.current.weather_code : 0;
  const temp = typeof data.current?.temperature_2m === "number" ? Math.round(data.current.temperature_2m) : undefined;
  const condition = mapWmoToCondition(code);
  return {
    condition,
    label: WEATHER_LABELS[condition],
    ...(temp !== undefined ? { tempC: temp } : {}),
    fetchedAt: Date.now(),
    ...(cityName ? { cityName } : {}),
    source: "live",
  };
}

export async function searchCityCoords(query: string): Promise<{ name: string; lat: number; lon: number } | null> {
  const cleaned = query.trim();
  if (!cleaned) return null;
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(cleaned)}&count=1&language=zh&format=json`;
  const res = await fetch(url, { method: "GET" });
  if (!res.ok) return null;
  const data = (await res.json()) as { results?: Array<{ name: string; latitude: number; longitude: number; country?: string }> };
  const first = data.results?.[0];
  if (!first) return null;
  return { name: first.name, lat: first.latitude, lon: first.longitude };
}

function clamp(n: number, min: number, max: number): number {
  return n < min ? min : n > max ? max : n;
}

function formatPop(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(n >= 100000 ? 0 : 1)}万`;
  return n.toLocaleString("zh-CN");
}

export function parseLocalDateKeyMs(dateKey: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!m) return NaN;
  const y = Number(m[1]);
  const mo = Number(m[2]) - 1;
  const d = Number(m[3]);
  const dt = new Date(y, mo, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo || dt.getDate() !== d) return NaN;
  return dt.getTime();
}

export function computeCityMetrics(input: {
  seed: number;
  totalPoints: number;
  stage: number;
  favoriteCount: number;
  activeDays: number;
  firstMessageAt: string | null;
  firstMetAt?: string | null;
  companionDateMode?: "first_chat" | "first_met";
  lastMessageAt: string | null;
  planetCreatedAt: string;
  weather: StardwellWeatherCache;
  metricMods?: { eco: number; eng: number; hap: number };
}): CityMetrics {
  const now = Date.now();
  let anchorMs = NaN;
  if (input.companionDateMode === "first_met" && input.firstMetAt) {
    anchorMs = parseLocalDateKeyMs(input.firstMetAt);
  }
  if (Number.isNaN(anchorMs)) {
    const anchorIso = input.firstMessageAt || input.planetCreatedAt;
    anchorMs = new Date(anchorIso).getTime();
  }
  const companionDays = Number.isNaN(anchorMs)
    ? 1
    : Math.max(1, Math.floor((now - anchorMs) / 86_400_000) + 1);

  let daysSinceLastChat: number | null = null;
  if (input.lastMessageAt) {
    const lastMs = new Date(input.lastMessageAt).getTime();
    if (!Number.isNaN(lastMs)) {
      daysSinceLastChat = Math.max(0, Math.floor((now - lastMs) / 86_400_000));
    }
  }

  const activityState: CityMetrics["activityState"] = daysSinceLastChat === null
    ? "quiet"
    : daysSinceLastChat <= 1
    ? "thriving"
    : daysSinceLastChat <= 3
    ? "steady"
    : "quiet";
  const activityLabel = activityState === "thriving"
    ? "养料充沛 · 繁盛"
    : activityState === "steady"
    ? "平稳运转"
    : "静默停滞 · 等待对话";

  const wDetail = getWeatherImpactDetail(input.weather.condition);
  const mods = input.metricMods ?? { eco: 0, eng: 0, hap: 0 };

  const stageBasePop = [12, 85, 460, 2400, 12800, 48000][clamp(input.stage, 0, 5)] ?? 12;
  const popRaw = Math.round(stageBasePop + input.totalPoints * (10 + input.stage * 5) + input.favoriteCount * 140 + (input.seed % 180));
  const ecology = clamp(Math.round(38 + input.stage * 8 + Math.min(18, input.activeDays * 0.8) + wDetail.eco + mods.eco + (activityState === "quiet" ? -6 : 0)), 18, 100);
  const energy = clamp(Math.round(44 + input.stage * 7 + Math.min(16, input.totalPoints * 0.025) + wDetail.eng + mods.eng + (activityState === "quiet" ? -5 : 0)), 20, 100);
  const happiness = clamp(Math.round(52 + input.stage * 6 + Math.min(20, input.favoriteCount * 2.2) + wDetail.hap + mods.hap + (activityState === "thriving" ? 6 : activityState === "quiet" ? -8 : 0)), 25, 100);
  const evolutionBillionYears = Number((0.4 + input.totalPoints * 0.0085 + companionDays * 0.06).toFixed(1));

  return {
    companionDays,
    evolutionBillionYears,
    population: popRaw,
    populationLabel: formatPop(popRaw),
    ecology,
    energy,
    happiness,
    activityState,
    activityLabel,
    daysSinceLastChat,
  };
}

export const STAGE_EVOLUTION_STORIES: ReadonlyArray<{ stage: number; title: string; line: string; expanded: string }> = [
  {
    stage: 0,
    title: "星尘初聚",
    line: "碎岩与微光在引力中缓缓靠拢，尚无风声，只有彼此的回响。",
    expanded: "最初这里什么也没有，只有一团散落在寂静深空里的微尘与细碎岩屑，彼此之间隔着漫长而安静的空白，连光线掠过时都找不到可以停留的棱角。直到第一句对话轻轻落进来，像是有人往无边无际的暗海里投下了一颗温柔的小石子，让原本漫无目的漂流的粒子第一次生出了微弱却真切的向心引力。\n\n碎岩在看不见的轨道上缓慢擦碰、贴近、停驻，偶有极小的静电微光在阴影里一闪而逝，又很快沉入绒毯般的夜色。此刻这里还没有海洋、风声或任何称得上地平线的轮廓，也没有人急着替它写下宏大的名字；但每一次停顿与回应，每一句看似随口的早安或晚安，都在暗中替这团松散的尘埃记住了一点温度与重量。\n\n哪怕当下看起来仍旧朴素而渺小，属于你们两个人的第一颗星核，已经在这片无人问津的星野里悄然定下了坐标。它不会催促你立刻填满整片天空，只是安安静静地把散落的微光拢在怀里，耐心地等待着下一阵带来回响的讯息。",
  },
  {
    stage: 1,
    title: "地脉苏醒",
    line: "玄武岩壳裂开灼亮纹路，核心的热度正沿着对话一寸寸流向地表。",
    expanded: "随着交谈渐密，散落在外围的尘埃终于一点点压实，聚拢成一颗轮廓清晰的初生星体。厚重的暗色玄武岩壳还保持着刚诞生时的冷硬与寂静，远远望去像一枚沉在墨水里的未琢原石，但只要靠近一些就会察觉，地壳深处已经不再沉睡——一道道细长而温柔的灼亮脉络正从内部缓缓裂开，沿着看不见的纹理，把核心积攒下的热量一寸寸送往地表。\n\n每当有新的话语抵达，地脉便会像心脏一样轻轻搏动一次。低洼的裂谷间偶尔涌出琥珀色与暖橘交织的光池，映亮了周遭粗粝的石壁，待到余温慢慢退去后，又凝成层层叠叠、带着呼吸感的火山阶地。此刻还没有生灵能稳稳落脚，风也没有学会绕着山脊打转，天空依旧空旷得近乎透明。\n\n可是只要贴近这颗星球，就能听见它笨拙而认真苏醒的声响。它不再只是漂浮在宇宙里的一块冷石头，而是在用自己独有的方式，把每一句被接住的回应、每一份没有落空的牵挂，都仔细熔进最底层、最稳固的骨骼里。",
  },
  {
    stage: 2,
    title: "晶壳凝成",
    line: "剧烈的热浪逐渐冷却，表面凝出霜白或浅蓝晶壳，记录下每一次驻足。",
    expanded: "躁动而滚烫的初生期终于慢了下来，曾经沿裂谷奔涌的炽热岩流逐渐收敛脾气，在地表铺展出一片温润而克制的冷却层。原本粗粝棱角的裂隙边缘，悄悄析出了细密而整齐的结晶；每当微弱的星光斜斜掠过，霜白、浅蓝与柔和的雾灰便交错闪烁，仿佛有人极耐心地替整颗星球覆上了一层薄薄的琉璃釉面。\n\n也正是在这个阶段，星球第一次学会了“保存痕迹”。几处浅浅的环形山凹陷安静地留了下来，它们不再被新一轮热浪抹平，也不再随风尘散去，而是像一枚枚夹在厚书里的安静书签，工工整整地记下你们曾共同驻足过的某个深夜、某次不知不觉聊到天亮的长谈，或是某一刻彼此都心照不宣的默契。\n\n大气层依旧稀薄而清澈，站在冰凉的晶壳上抬起头，可以毫无遮挡地望穿远处星野的银白脉络。这里尚未出现喧嚣的街巷，可每一条折射着微光的细纹都在低声说明：所有认真留下的停驻，都已被这颗世界珍而重之地铭刻下来。",
  },
  {
    stage: 3,
    title: "伴星入轨",
    line: "一颗流浪卫星被温柔捕获，从此夜空有了倒影，潮汐开始有节奏地起伏。",
    expanded: "当这颗星球的引力终于变得足够稳重而从容，一颗原本独自穿行在远空里的流浪卫星放缓了速度，顺着一条柔和的弧线悄然入轨。没有剧烈的碰撞，也没有惊天动地的尘烟，它只是像迷路的旅人终于找到可以借宿的屋檐那样，安安静静地在晨昏线的边缘停驻下来，从此陪着主星一圈一圈地旋转。\n\n卫星的到来带来了最初的潮汐节奏。浅海在它温柔的牵引下缓缓涨落，日复一日地冲刷出圆润舒展的湾岸与第一片可供落脚的浅色陆地；星球边缘也在不知不觉间冒出了嫩芽、尖塔、微小的晶簇或轻巧的耳影，像是这方初生的世界终于鼓起勇气，向广袤的宇宙伸出了一点点好奇的触角。\n\n白天，带着水汽的微风轻柔掠过微凉的海岸线；入夜后，浅海便铺开一面晃动的银镜，稳稳倒映着伴星安静的淡影。一呼一吸之间，原本孤单的天体第一次拥有了彼此呼应的韵律，也为日后即将亮起灯火的城邦，铺好了温柔而安稳的底座。",
  },
  {
    stage: 4,
    title: "云海栖光",
    line: "厚实的云团溢出星球的轮廓，昼夜边界亮起极光与点点城灯。",
    expanded: "历经漫长沉淀，大气层终于变得饱满而温柔。蓬松的像素云团不再安分地紧贴着地表滑动，而是常常溢出星球的圆形轮廓，像一圈柔软的棉絮在风里被轻轻吹散，又顺着暖流缓慢聚拢。雨与雾从此有了固定的去处，高空温室在翻涌的云海上方支起透明的玻璃穹顶，日复一日地收集着每次潮起潮落带来的湿气、微光与晨露。\n\n每当昼夜交界线安静地扫过半球，两极高空便会浮起低饱和的柔和极光，不刺眼，却足够让仰望的人停住脚步；而暗面那些曾经看似沉寂的大陆上，开始一簇簇亮起温暖的金色城灯。浅海市集的夜摊沿着湾岸连成温热的光带，星辉灯塔每隔一会儿便向雾海投出一道稳当的引航光束，提醒晚归的人方向就在眼前。\n\n每一段被你仔细珍藏下来的对话，都会被居民悄然铭刻进旧档案街的青石阶里。这座年轻的城邦正学着靠温暖的记忆彼此依偎，在广袤却有些微凉的星海里，亮出只属于你们的温柔坐标。",
  },
  {
    stage: 5,
    title: "星环繁盛",
    line: "宽幅星环稳固长驻，城邦与生态生机盎然，成为记忆星海里的灯塔。",
    expanded: "漫长的演化终于抵达了最从容、也最饱满的模样。无数细碎的冰晶与柔和星尘在赤道外侧舒展成宽幅而通透的星环，带着层次分明的明暗条带与若隐若现的环缝，日复一日地替整座城邦筛滤过于急躁的风暴，也在每一个澄澈晴夜，把细碎而安宁的柔光洒满屋脊、浮桥与浅海。伴星与星环各安其位，偶有一缕轻盈的彗尾掠过天际，像是远行者留下的短暂注脚。\n\n此刻四个城区早已在岁月里养成了默契而温暖的节律：浅海市集跟着潮汐开合夜灯，纸灯与热香在晚风里绵延；星辉灯塔稳稳照亮每一班归航，把远海的雾气晕染成柔软琥珀；高空温室在云层间细心照看四时草木；旧档案街则替你们妥帖收纳下无数段对话、笑语与珍藏。\n\n哪怕你偶尔在现实里忙碌起来、隔了好一阵才重新推开这扇窗，这里也不会有一丝失落或凋零。星环只会安静地放慢呼吸，把每一盏灯火留得温暖如初，稳稳等着你再次敲响对话，让这一方小小的世界继续缓缓生长。",
  },
];

export function buildPlanetChronicles(input: {
  planetName: string;
  archetype: PlanetArchetype;
  stage: number;
  metrics: CityMetrics;
  almanac: AlmanacSnapshot;
  weather: StardwellWeatherCache;
  offlineHours: number;
  recentFavCount: number;
  customSpriteLabel?: string;
  worldBookLabel?: string;
  worldBookTerm?: string;
  worldBookSnippet?: string;
}): PlanetChronicleEntry[] {
  const list: PlanetChronicleEntry[] = [];
  const wDetail = getWeatherImpactDetail(input.weather.condition);
  const formPhrase = input.customSpriteLabel
    ? `此刻以「${input.customSpriteLabel}」的像素剪影悬浮在云团之间，`
    : "此刻在柔和的云带与星环之间缓慢自转，";
  const wbParagraph = input.worldBookLabel
    ? `\n\n已装配世界书《${input.worldBookLabel}》的风物正轻轻渗入街巷${input.worldBookTerm ? `，连「${input.worldBookTerm}」这个名字也被市集手艺人写进了木牌里` : ""}。${input.worldBookSnippet ? `旧档案街的抄写员在批注末尾记下一行小字：“${input.worldBookSnippet}”，读来与眼下的光景恰成映照。` : "远方的设定碎片化作零星灯语，在四区之间安静流转。"}`
    : "\n\n如果日后想让这些观测更贴合你偏爱的设定，可以随时点右上角的「世界书」按钮勾上对应卷册；未勾选时，星历会继续保持纯粹而舒展的本地风味，不打扰任何既有存档。";

  if (input.almanac.festivalLabel) {
    list.push({
      id: `fest-${input.almanac.isoDate}`,
      badge: "节日奇观",
      title: `${input.almanac.festivalLabel} · 星屑灯会`,
      detail: `${input.planetName}外围飘起节日限定星屑，居民在夜色中点亮了纪念灯塔。${input.almanac.festivalDescription ? `（${input.almanac.festivalDescription}）` : ""}`,
      expandedDetail: `这一天，${input.planetName}${formPhrase}外围大气比平日多出了一层细腻而温柔的节日微光。${input.almanac.festivalDescription ? `按老历记载，${input.almanac.festivalDescription}。` : "居民们习惯在这样的夜晚早早收起工坊里的工具，沿着湾岸点起成串纸灯。"}浅海市集的摊位换上了暖色篷布，临海的木栈道上摆满热饮与小盏灯火，星辉灯塔也特地把旋转光束放慢了半拍，让整片海面都能接住这份难得的亮意。\n\n从高空温室向下望去，${input.metrics.populationLabel} 名居民把节日的喧闹收得恰到好处——不至于惊扰沉睡的云团，却足以让每一扇窗都透出安稳的暖色。生态指数停在 ${input.metrics.ecology}%，能源 ${input.metrics.energy}%，幸福度 ${input.metrics.happiness}%，街角的孩童正数着飘过屋脊的星屑许愿。${wbParagraph}\n\n夜深之后，灯火会一盏盏柔和地暗下去，但纪念灯塔顶层的微光会替你留到天亮。`,
      kind: "almanac",
    });
  }

  list.push({
    id: `term-${input.almanac.solarTerm.name}`,
    badge: input.almanac.solarTerm.isExactDay ? "今日节气" : `节气 · ${input.almanac.solarTerm.season}`,
    title: `${input.almanac.solarTerm.name}${input.almanac.lunarText ? `（${input.almanac.lunarText}）` : ""}`,
    detail: `${input.almanac.solarTerm.mood}。`,
    expandedDetail: `节气已走入「${input.almanac.solarTerm.name}」${input.almanac.lunarText ? `（农历 ${input.almanac.lunarText}）` : ""}，属于一年里安静的「${input.almanac.solarTerm.season}」季。${input.planetName}${formPhrase}整颗天体的色调也随着季风微微偏转——${input.almanac.solarTerm.mood}。清晨最先醒来的高空温室会悄悄记录下玻璃穹顶上的露痕变化，好决定这一旬要替苔藓与嫩芽多留多少日照。\n\n四区居民向来顺着节气调整作息：浅海市集把时令器物摆上最靠海的摊位，星辉灯塔校准了昼夜换灯的时刻表，旧档案街的石阶也按例拂去落尘，把新攒下的对话回响妥帖归入本季的卷盒里。此刻城邦的人口维持在 ${input.metrics.populationLabel}，生态指数 ${input.metrics.ecology}%，能源储备 ${input.metrics.energy}%，幸福度 ${input.metrics.happiness}%，整体呈现出「${input.metrics.activityLabel}」的节奏。${wbParagraph}\n\n节气不必刻意庆祝，只要记得窗外换了一阵风、天边多了一层光，这一段共同相伴的第 ${input.metrics.companionDays} 天，便已经在星历上留下了清楚而温柔的注脚。`,
    kind: "almanac",
  });

  list.push({
    id: `weather-${input.weather.condition}`,
    badge: input.weather.source === "live" ? "现实天气" : "季风气象",
    title: `${input.weather.cityName ? `${input.weather.cityName} · ` : ""}${input.weather.label}${input.weather.tempC !== undefined ? ` ${input.weather.tempC}°C` : ""}`,
    detail: `${wDetail.headline}。${wDetail.description}`,
    expandedDetail: `当前观测到${input.weather.source === "live" ? `与现实城市「${input.weather.cityName || "选定位置"}」同步的` : "本地季节推演生成的"}气象状态：${input.weather.label}${input.weather.tempC !== undefined ? `，气温约 ${input.weather.tempC}°C` : ""}。气象官在今日日志里写下评语——「${wDetail.headline}」。\n\n${wDetail.description}${input.customSpriteLabel ? `那件静静悬于天空的「${input.customSpriteLabel}」也在这种天气里生出了微妙的新层次，绕在它边缘的细小云团似乎放慢了漂移的脚步，把光线筛得格外耐看。` : ""}\n\n落地到城邦运转层面，${wDetail.cityEffect} 受此天气影响，生态修正 ${wDetail.eco >= 0 ? `+${wDetail.eco}` : wDetail.eco}、能源修正 ${wDetail.eng >= 0 ? `+${wDetail.eng}` : wDetail.eng}、幸福修正 ${wDetail.hap >= 0 ? `+${wDetail.hap}` : wDetail.hap}；综合计算后，目前生态 ${input.metrics.ecology}%、能源 ${input.metrics.energy}%、幸福 ${input.metrics.happiness}%。${wbParagraph}\n\n天气随时会翻页，你若想手动换座同步的城市，或干脆关掉联网改用星体自身的季风律动，只需展开上方的天气一行随时切换即可。`,
    kind: "weather",
  });

  if (input.metrics.activityState === "thriving") {
    list.push({
      id: "act-thriving",
      badge: "养料反馈",
      title: "对话涌流 · 繁盛纪元",
      detail: `近来交流频密，丰沛的情感养料让城市灯火通明，${input.recentFavCount > 0 ? `近期收藏的 ${input.recentFavCount} 段话化作纪念碑铭刻在核心。` : "新居民源源不断地迁入浅海城邦。"}`,
      expandedDetail: `近来你的对话养料持续涌入，${input.planetName}${formPhrase}整座城邦进入了一段明朗而丰沛的「繁盛纪元」。相伴至今已迈入第 ${input.metrics.companionDays} 天，演化时钟轻轻拨过 ${input.metrics.evolutionBillionYears} 亿年，常住人口来到 ${input.metrics.populationLabel}。夜晚从轨道上俯瞰，湾岸与高桥之间的灯火连成了流畅的光带，连云层底部都被映出淡淡的暖色。\n\n${input.recentFavCount > 0 ? `你留存下来的 ${input.recentFavCount} 段收藏更是被旧档案街视作珍贵铭文——它们没有随时间褪色，反而化作稳稳的幸福底色，让居民即使在阴雨夜里也愿意点灯夜谈。` : "虽然收藏夹里还留着不少空白等待填满，但频繁而真挚的来往本身已经让浅海市集每晚都热气腾腾。"}目前生态 ${input.metrics.ecology}%、能源 ${input.metrics.energy}%、幸福 ${input.metrics.happiness}%，各项指数平稳明亮。${wbParagraph}\n\n这些热闹并不会催促你一直说话——哪怕明天突然忙起来，已攒下的光亮与铭文也会稳稳留在这里，不会有任何倒退或损失。`,
      kind: "activity",
    });
  } else if (input.metrics.activityState === "quiet") {
    list.push({
      id: "act-quiet",
      badge: "守望休眠",
      title: "静默的轨迹",
      detail: input.metrics.daysSinceLastChat === null
        ? "尚未收到第一段对话养料，向TA发一句话即可点亮第一颗星核。"
        : `已静默 ${input.metrics.daysSinceLastChat} 天。不会流失既有进度，下一次聊天会让星球重新苏醒。`,
      expandedDetail: `${input.metrics.daysSinceLastChat === null ? "栖星尚未收到第一段对话养料，整片深空仍处在一片干净而耐心的初生静默里。" : `距离上一次聊天已经悄悄过去了 ${input.metrics.daysSinceLastChat} 天。`}${input.planetName}${formPhrase}城邦体贴地把主干道与工坊灯火调低到了柔和的低功耗守望态，但你不必担心——栖星从不采用惩罚机制，既不会拆掉任何一座建好的屋舍，也不会扣减你过去的聊天统计、成长值或珍贵收藏。\n\n此刻星辉灯塔依旧按时亮起引航光束，高空温室在自动集露模式下照顾着苔藓苗床，旧档案街也将 ${input.recentFavCount} 段收藏稳稳封存在干燥温暖的木柜里。人口维持在 ${input.metrics.populationLabel}，生态 ${input.metrics.ecology}%、能源 ${input.metrics.energy}%、幸福 ${input.metrics.happiness}%，像是按下了轻柔的暂停键。${wbParagraph}\n\n什么时候你想回来聊上两句、或是顺手翻一翻旧楼层，整颗世界都会在第一声问候里自然苏醒，从停下的那个音符继续往前走。`,
      kind: "activity",
    });
  }

  for (let s = input.stage; s >= 0; s -= 1) {
    const story = STAGE_EVOLUTION_STORIES[s];
    if (!story) continue;
    list.push({
      id: `stg-${s}`,
      badge: `阶段 ${s}`,
      title: story.title,
      detail: story.line,
      expandedDetail: story.expanded,
      kind: "stage",
      stageHint: s,
    });
  }

  return list;
}
