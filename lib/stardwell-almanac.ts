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

export type PlanetChronicleEntry = {
  id: string;
  badge: string;
  title: string;
  detail: string;
  kind: "stage" | "almanac" | "weather" | "activity" | "offline";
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

export function computeCityMetrics(input: {
  seed: number;
  totalPoints: number;
  stage: number;
  favoriteCount: number;
  activeDays: number;
  firstMessageAt: string | null;
  lastMessageAt: string | null;
  planetCreatedAt: string;
  weather: StardwellWeatherCache;
}): CityMetrics {
  const now = Date.now();
  const anchorIso = input.firstMessageAt || input.planetCreatedAt;
  const anchorMs = new Date(anchorIso).getTime();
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

  const wBonus = input.weather.condition === "clear"
    ? { eco: 3, eng: 6, hap: 5 }
    : input.weather.condition === "rain"
    ? { eco: 7, eng: -2, hap: 1 }
    : input.weather.condition === "cloudy"
    ? { eco: 2, eng: 1, hap: 2 }
    : input.weather.condition === "fog"
    ? { eco: 3, eng: -1, hap: 0 }
    : input.weather.condition === "snow"
    ? { eco: 1, eng: -5, hap: 4 }
    : { eco: -2, eng: -7, hap: -3 };

  const stageBasePop = [12, 85, 460, 2400, 12800, 48000][clamp(input.stage, 0, 5)] ?? 12;
  const popRaw = Math.round(stageBasePop + input.totalPoints * (10 + input.stage * 5) + input.favoriteCount * 140 + (input.seed % 180));
  const ecology = clamp(Math.round(38 + input.stage * 8 + Math.min(18, input.activeDays * 0.8) + wBonus.eco + (activityState === "quiet" ? -6 : 0)), 18, 100);
  const energy = clamp(Math.round(44 + input.stage * 7 + Math.min(16, input.totalPoints * 0.025) + wBonus.eng + (activityState === "quiet" ? -5 : 0)), 20, 100);
  const happiness = clamp(Math.round(52 + input.stage * 6 + Math.min(20, input.favoriteCount * 2.2) + wBonus.hap + (activityState === "thriving" ? 6 : activityState === "quiet" ? -8 : 0)), 25, 100);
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

export const STAGE_EVOLUTION_STORIES: ReadonlyArray<{ stage: number; title: string; line: string }> = [
  { stage: 0, title: "星尘初聚", line: "碎岩与微光在引力中缓缓靠拢，尚无风声，只有彼此的回响。" },
  { stage: 1, title: "地脉苏醒", line: "玄武岩壳裂开灼亮纹路，核心的热度正沿着对话一寸寸流向地表。" },
  { stage: 2, title: "晶壳凝成", line: "剧烈的热浪逐渐冷却，表面凝出霜白或浅蓝晶壳，记录下每一次驻足。" },
  { stage: 3, title: "伴星入轨", line: "一颗流浪卫星被温柔捕获，从此夜空有了倒影，潮汐开始有节奏地起伏。" },
  { stage: 4, title: "云海栖光", line: "厚实的云团溢出星球的轮廓，昼夜边界亮起极光与点点城灯。" },
  { stage: 5, title: "星环繁盛", line: "宽幅星环稳固长驻，城邦与生态生机盎然，成为记忆星海里的灯塔。" },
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
}): PlanetChronicleEntry[] {
  const list: PlanetChronicleEntry[] = [];

  if (input.almanac.festivalLabel) {
    list.push({
      id: `fest-${input.almanac.isoDate}`,
      badge: "节日奇观",
      title: `${input.almanac.festivalLabel} · 星屑灯会`,
      detail: `${input.planetName}外围飘起节日限定星屑，居民在夜色中点亮了纪念灯塔。${input.almanac.festivalDescription ? `（${input.almanac.festivalDescription}）` : ""}`,
      kind: "almanac",
    });
  }

  list.push({
    id: `term-${input.almanac.solarTerm.name}`,
    badge: input.almanac.solarTerm.isExactDay ? "今日节气" : `节气 · ${input.almanac.solarTerm.season}`,
    title: `${input.almanac.solarTerm.name}${input.almanac.lunarText ? `（${input.almanac.lunarText}）` : ""}`,
    detail: `${input.almanac.solarTerm.mood}。`,
    kind: "almanac",
  });

  list.push({
    id: `weather-${input.weather.condition}`,
    badge: input.weather.source === "live" ? "现实天气" : "季风气象",
    title: `${input.weather.cityName ? `${input.weather.cityName} · ` : ""}${input.weather.label}${input.weather.tempC !== undefined ? ` ${input.weather.tempC}°C` : ""}`,
    detail: input.weather.condition === "rain"
      ? "细腻雨丝滋润着生态带，表层湿度与植被活力稳步上升。"
      : input.weather.condition === "snow"
      ? "浅雪落在高地与屋顶，供能略微吃紧，但幸福度悄悄升高。"
      : input.weather.condition === "storm"
      ? "高空掠过短暂磁暴与雷光，居民收拢窗扉，静待晴朗。"
      : input.weather.condition === "fog"
      ? "低空浮起温柔雾带，整颗星球像浸在安静的玻璃罩里。"
      : "晴空无遮，轨道采能阵稳稳蓄电，适合远眺伴星与星环。",
    kind: "weather",
  });

  if (input.offlineHours >= 2) {
    const span = input.offlineHours >= 24
      ? `${Math.floor(input.offlineHours / 24)} 天`
      : `${Math.round(input.offlineHours)} 小时`;
    list.push({
      id: `off-${span}`,
      badge: "离线推演",
      title: `阔别 ${span} 后的星历纪要`,
      detail: input.metrics.activityState === "quiet"
        ? `城灯调至低功耗守望态，星球静默停滞，所有建筑与收藏完整留存，随时等你回来继续对话唤醒。`
        : `在未打开画面的 ${span} 里，${input.planetName}又悄然演化了一瞬，人口维持在 ${input.metrics.populationLabel}，生态指数 ${input.metrics.ecology}%。`,
      kind: "offline",
    });
  }

  if (input.metrics.activityState === "thriving") {
    list.push({
      id: "act-thriving",
      badge: "养料反馈",
      title: "对话涌流 · 繁盛纪元",
      detail: `近来交流频密，丰沛的情感养料让城市灯火通明，${input.recentFavCount > 0 ? `近期收藏的 ${input.recentFavCount} 段话化作纪念碑铭刻在核心。` : "新居民源源不断地迁入浅海城邦。"}`,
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
      kind: "stage",
      stageHint: s,
    });
  }

  return list;
}
