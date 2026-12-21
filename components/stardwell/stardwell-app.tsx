"use client";

import { useCallback, useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  BarChart2,
  BookOpen,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  Clock,
  CloudRain,
  Copy,
  Download,
  Globe,
  Layers,
  PenLine,
  Pin,
  RefreshCw,
  Search,
  Shuffle,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { loadCharacters, CHARACTERS_UPDATED_EVENT } from "@/lib/character-storage";
import type { Character } from "@/lib/character-types";
import { deleteChatMessage, hydrateChatStorage, isChatStorageHydrated } from "@/lib/chat-storage";
import { estimateTokens } from "@/lib/token-counter";
import {
  CITY_DISTRICTS,
  PRESET_CITIES,
  STAGE_EVOLUTION_STORIES,
  buildPlanetChronicles,
  computeCityMetrics,
  fetchOpenMeteoWeather,
  getAlmanacSnapshot,
  getFallbackWeather,
  parseLocalDateKeyMs,
  searchCityCoords,
  toIsoDate,
  type CityDistrictId,
} from "@/lib/stardwell-almanac";
import {
  buildChoiceResolutionLog,
  buildRequestFulfilledLog,
  generateDistrictObservation,
  generateOfflineBriefing,
  type NarrativeCtx,
} from "@/lib/stardwell-events";
import { extractWorldBookFlavor, listAvailableWorldBooks, pickFlavorItems } from "@/lib/stardwell-worldbook";
import {
  buildCharacterChatIndex,
  filterFloors,
  getMediaLabel,
  type FloorRoleFilter,
  type FloorScopeFilter,
  type FloorSortOrder,
  type StardwellChatSummary,
  type StardwellFloorItem,
} from "@/lib/stardwell-chat-index";
import {
  describePlanetGenome,
  getPlanetCodexMeta,
  renderAmbientOverlayDataUrl,
  renderPixelPlanetDataUrl,
  renderPlanetMoonSprites,
  type PlanetRenderOptions,
} from "@/lib/stardwell-planet";
import {
  FAVORITE_GROWTH_WEIGHT,
  FOCUS_MINUTES_PER_POINT,
  STARDWELL_STAGES,
  STARDWELL_UPDATED_EVENT,
  advanceStoryChainProgress,
  appendChronicleLog,
  computePlanetGrowth,
  computeSurplusNourishment,
  exportFavoritesAsJson,
  exportFavoritesAsMarkdown,
  fulfillResidentRequest,
  getOrCreatePlanetProfile,
  loadStardwellState,
  markStardwellBriefed,
  removeFavorite,
  renameCharacterPlanet,
  rerollCharacterPlanet,
  resolvePendingChoice,
  setCharacterCompanionDateMode,
  setCharacterCustomSprite,
  setCharacterFirstMetAt,
  setCharacterWorldBooks,
  toggleFavoriteMessage,
  touchStardwellOpenedAt,
  updateFavorite,
  updateWeatherCache,
  updateWeatherPrefs,
  upsertPendingChoice,
  upsertResidentRequest,
  type StardwellCustomSprite,
  type StardwellFavorite,
  type StardwellState,
} from "@/lib/stardwell-storage";
import {
  estimateWorldEventTokens,
  generateWorldEventAi,
} from "@/lib/stardwell-ai";
import {
  STARDWELL_BISTRO_UPDATED_EVENT,
  loadBistroState,
  setBistroPrefs,
  type StardwellBistroState,
} from "@/lib/stardwell-bistro-storage";
import { StardwellRingSummaryModal } from "./stardwell-ring-summary-modal";
import "./stardwell.css";

type TabId = "planet" | "favorites" | "floors" | "stats";
type PlanetSubTab = "overview" | "story" | "log";

const FLOOR_PAGE_SIZE = 40;
const WEATHER_CACHE_TTL_MS = 2 * 3_600_000;

const FX_SEEDS = Array.from({ length: 14 }, (_, i) => ({
  left: `${(i * 19 + 7) % 94}%`,
  top: `${(i * 29 + 11) % 86}%`,
  delay: `${(i * 0.42).toFixed(2)}s`,
}));

function formatShortDate(iso: string | null): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatDateTime(iso: string | null): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  const h = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${m}-${day} ${h}:${min}`;
}

function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} 分钟`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h} 小时 ${m} 分` : `${h} 小时`;
}

function formatFileSize(bytes?: number): string {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes >= 10 * 1024 ? 0 : 1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function PixelPlanetThumb({
  seed,
  stage,
  size = 28,
  renderOptions,
  customSprite,
}: {
  seed: number;
  stage: number;
  size?: number;
  renderOptions?: PlanetRenderOptions;
  customSprite?: StardwellCustomSprite;
}) {
  const px = size >= 140 ? 96 : size >= 48 ? 64 : 28;
  const wKey = renderOptions?.weather ?? "clear";
  const fKey = renderOptions?.festivalTint ? renderOptions.festivalTint.join(",") : "";
  const pKey = renderOptions?.paletteSeed !== undefined ? String(renderOptions.paletteSeed >>> 0) : "";
  const src = useMemo(
    () => (customSprite?.dataUrl ? customSprite.dataUrl : renderPixelPlanetDataUrl(seed, stage, px, renderOptions)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [customSprite?.dataUrl, seed, stage, px, wKey, fKey, pKey],
  );
  if (!src) {
    return <span style={{ width: size, height: size, display: "inline-block" }} />;
  }
  return (
    <img
      src={src}
      alt={customSprite?.label || ""}
      width={size}
      height={size}
      className="sd-pixel"
      style={{ width: size, height: size, objectFit: customSprite?.dataUrl ? "contain" : undefined }}
    />
  );
}

const HERO_CONTENT_PX = 96;
const HERO_CANVAS_PX = 144;
const HERO_CONTENT_SCALE = HERO_CONTENT_PX / HERO_CANVAS_PX;

function LayeredHeroPlanet({
  seed,
  stage,
  size = 312,
  renderOptions,
  customSprite,
}: {
  seed: number;
  stage: number;
  size?: number;
  renderOptions?: PlanetRenderOptions;
  customSprite?: StardwellCustomSprite;
}) {
  const px = HERO_CANVAS_PX;
  const wKey = renderOptions?.weather ?? "clear";
  const fKey = renderOptions?.festivalTint ? renderOptions.festivalTint.join(",") : "";
  const pKey = renderOptions?.paletteSeed !== undefined ? String(renderOptions.paletteSeed >>> 0) : "";
  const isObject = Boolean(customSprite?.dataUrl);

  const layers = useMemo(() => {
    if (isObject && customSprite) {
      const ovOpts = {
        paletteSeed: renderOptions?.paletteSeed,
        wrapClouds: customSprite.wrapClouds !== false,
        wrapRing: customSprite.wrapRing === true,
        wrapMoons: customSprite.wrapMoons === true,
        weather: renderOptions?.weather,
        festivalTint: renderOptions?.festivalTint,
        contentScale: HERO_CONTENT_SCALE,
      };
      return {
        back: renderAmbientOverlayDataUrl(seed, stage, px, { ...ovOpts, layer: "back" }),
        front: renderAmbientOverlayDataUrl(seed, stage, px, { ...ovOpts, layer: "front" }),
        moons: customSprite.wrapMoons
          ? renderPlanetMoonSprites(seed, stage, px, {
              paletteSeed: renderOptions?.paletteSeed,
              contentScale: HERO_CONTENT_SCALE,
              customObjectMode: true,
            })
          : [],
        body: customSprite.dataUrl,
      };
    }
    const opts = { ...renderOptions, contentScale: HERO_CONTENT_SCALE };
    return {
      back: renderPixelPlanetDataUrl(seed, stage, px, { ...opts, layer: "back" }),
      body: renderPixelPlanetDataUrl(seed, stage, px, { ...opts, layer: "body" }),
      front: renderPixelPlanetDataUrl(seed, stage, px, { ...opts, layer: "front" }),
      moons: renderPlanetMoonSprites(seed, stage, px, {
        paletteSeed: renderOptions?.paletteSeed,
        contentScale: HERO_CONTENT_SCALE,
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, stage, px, wKey, fKey, pKey, isObject, customSprite?.dataUrl, customSprite?.wrapClouds, customSprite?.wrapRing, customSprite?.wrapMoons]);

  return (
    <div className="sd-hero-layers" style={{ width: size, height: size }}>
      {layers.back && <img src={layers.back} alt="" className="sd-pixel sd-layer sd-layer-back" />}
      {isObject ? (
        <div className="sd-layer sd-layer-sprite">
          <img src={layers.body} alt={customSprite?.label || ""} className="sd-pixel" />
        </div>
      ) : (
        layers.body && <img src={layers.body} alt="" className="sd-pixel sd-layer sd-layer-body" />
      )}
      {layers.front && <img src={layers.front} alt="" className="sd-pixel sd-layer sd-layer-front" />}
      {layers.moons.map((moon, idx) => {
        const moonDisplayPx = (moon.spritePx / px) * size;
        const rx = moon.orbitRatio * size;
        const ry = moon.verticalRatio * size;
        const delay = -(moon.phaseRatio * moon.periodSec);
        const moonStyle = {
          width: moonDisplayPx,
          height: moonDisplayPx,
          marginLeft: -moonDisplayPx / 2,
          marginTop: -moonDisplayPx / 2,
          "--m-rx": `${rx.toFixed(2)}px`,
          "--m-ry": `${ry.toFixed(2)}px`,
          "--m-cos": Math.cos(moon.axialTilt).toFixed(4),
          "--m-sin": Math.sin(moon.axialTilt).toFixed(4),
          animationDuration: `${moon.periodSec}s, ${moon.periodSec}s`,
          animationDelay: `${delay.toFixed(2)}s, ${delay.toFixed(2)}s`,
        } as CSSProperties;
        return (
          <img
            key={`${seed}-${stage}-${idx}`}
            src={moon.dataUrl}
            alt=""
            className="sd-pixel sd-moon-node"
            style={moonStyle}
          />
        );
      })}
    </div>
  );
}

export function StardwellApp({
  onClose,
  onNotice,
}: {
  onClose: () => void;
  onNotice?: (message: string) => void;
}) {
  const [tab, setTab] = useState<TabId>("planet");
  const [characters, setCharacters] = useState<Character[]>([]);
  const [selectedCharId, setSelectedCharId] = useState<string>("");
  const [state, setState] = useState<StardwellState>(() => loadStardwellState());
  const [refreshTick, setRefreshTick] = useState(0);
  const [hydrating, setHydrating] = useState(() => !isChatStorageHydrated());

  const [floorScope, setFloorScope] = useState<FloorScopeFilter>("all");
  const [floorRole, setFloorRole] = useState<FloorRoleFilter>("all");
  const [floorMedia, setFloorMedia] = useState<string>("all");
  const [floorQuery, setFloorQuery] = useState<string>("");
  const [floorJump, setFloorJump] = useState<string>("");
  const [floorSort, setFloorSort] = useState<FloorSortOrder>("desc");
  const [floorOnlyFav, setFloorOnlyFav] = useState<boolean>(false);
  const [floorLimit, setFloorLimit] = useState<number>(FLOOR_PAGE_SIZE);

  const [favScope, setFavScope] = useState<"current" | "all">("current");
  const [favOnlyPinned, setFavOnlyPinned] = useState<boolean>(false);
  const [favQuery, setFavQuery] = useState<string>("");

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [firstMetOpen, setFirstMetOpen] = useState(false);
  const [firstMetDraft, setFirstMetDraft] = useState("");

  const [editingFav, setEditingFav] = useState<StardwellFavorite | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [tagsDraft, setTagsDraft] = useState("");

  const [planetSubTab, setPlanetSubTab] = useState<PlanetSubTab>("overview");
  const [previewStage, setPreviewStage] = useState<number | null>(null);
  const [charSwitchOpen, setCharSwitchOpen] = useState(false);
  const [chronicleOpen, setChronicleOpen] = useState(false);
  const [drawerTab, setDrawerTab] = useState<"brief" | "city" | "evo">("brief");
  const [worldBookOpen, setWorldBookOpen] = useState(false);
  const [weatherPanelOpen, setWeatherPanelOpen] = useState(false);
  const [expandedChronicleId, setExpandedChronicleId] = useState<string | null>(null);
  const [storyExpanded, setStoryExpanded] = useState(false);
  const [spriteInfoOpen, setSpriteInfoOpen] = useState(false);
  const [ringSummaryOpen, setRingSummaryOpen] = useState(false);
  const [bistroState, setBistroState] = useState<StardwellBistroState>(() => loadBistroState());
  const [worldEventAiLoading, setWorldEventAiLoading] = useState(false);
  const [briefedInSession, setBriefedInSession] = useState(false);
  const [offlineHours, setOfflineHours] = useState(0);
  const [cityInput, setCityInput] = useState("");
  const [weatherLoading, setWeatherLoading] = useState(false);
  const [selectedHmDay, setSelectedHmDay] = useState<string | null>(null);
  const [tokenDistOpen, setTokenDistOpen] = useState(false);
  const [tokenTopScope, setTokenTopScope] = useState<"tokens" | "media">("tokens");

  const notify = useCallback((msg: string) => {
    onNotice?.(msg);
  }, [onNotice]);

  useEffect(() => {
    let cancelled = false;
    const syncAll = () => {
      const list = loadCharacters();
      setCharacters(list);
      setState(loadStardwellState());
      setSelectedCharId(prev => {
        if (prev && list.some(c => c.id === prev)) return prev;
        return list[0]?.id ?? "";
      });
    };

    syncAll();
    setOfflineHours(touchStardwellOpenedAt());
    if (!isChatStorageHydrated()) {
      void hydrateChatStorage().finally(() => {
        if (cancelled) return;
        setHydrating(false);
        syncAll();
        setRefreshTick(t => t + 1);
      });
    } else {
      setHydrating(false);
    }

    const syncBistro = () => setBistroState(loadBistroState());
    syncBistro();
    window.addEventListener(STARDWELL_UPDATED_EVENT, syncAll);
    window.addEventListener(CHARACTERS_UPDATED_EVENT, syncAll);
    window.addEventListener(STARDWELL_BISTRO_UPDATED_EVENT, syncBistro);
    return () => {
      cancelled = true;
      window.removeEventListener(STARDWELL_UPDATED_EVENT, syncAll);
      window.removeEventListener(CHARACTERS_UPDATED_EVENT, syncAll);
      window.removeEventListener(STARDWELL_BISTRO_UPDATED_EVENT, syncBistro);
    };
  }, []);

  const charNameMap = useMemo(() => new Map(characters.map(c => [c.id, c.name])), [characters]);
  const selectedChar = useMemo(
    () => characters.find(c => c.id === selectedCharId) ?? characters[0] ?? null,
    [characters, selectedCharId],
  );

  const allIndexes = useMemo(() => {
    const map = new Map<string, { summary: StardwellChatSummary; floors: StardwellFloorItem[] }>();
    if (hydrating) return map;
    for (const c of characters) {
      map.set(c.id, buildCharacterChatIndex(c));
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [characters, hydrating, refreshTick]);

  const favoriteCountByChar = useMemo(() => {
    const map = new Map<string, number>();
    for (const fav of state.favorites) {
      map.set(fav.characterId, (map.get(fav.characterId) || 0) + 1);
    }
    return map;
  }, [state.favorites]);

  const selectedIndex = selectedChar ? allIndexes.get(selectedChar.id) ?? null : null;
  const selectedSummary = selectedIndex?.summary ?? null;
  const selectedFloors = selectedIndex?.floors ?? [];

  const selectedPlanet = useMemo(
    () => (selectedChar ? getOrCreatePlanetProfile(state, selectedChar.id) : null),
    [state, selectedChar],
  );

  const selectedGenome = useMemo(
    () => (selectedPlanet ? describePlanetGenome(selectedPlanet.seed, { paletteSeed: selectedPlanet.paletteSeed }) : null),
    [selectedPlanet],
  );

  const selectedCodex = useMemo(
    () => (selectedGenome ? getPlanetCodexMeta(selectedGenome) : null),
    [selectedGenome],
  );

  const selectedGrowth = useMemo(() => {
    if (!selectedChar) return null;
    return computePlanetGrowth({
      messageCount: selectedSummary?.growthMessageCount ?? 0,
      favoriteCount: favoriteCountByChar.get(selectedChar.id) ?? 0,
      focusMinutes: state.focusActiveMinutes,
    });
  }, [selectedChar, selectedSummary, favoriteCountByChar, state.focusActiveMinutes]);

  const almanac = useMemo(() => getAlmanacSnapshot(), []);

  const effectiveWeather = useMemo(() => {
    if (state.weatherPrefs?.enabled && state.weatherCache) return state.weatherCache;
    return getFallbackWeather(selectedPlanet?.seed ?? 1, almanac.solarTerm.season);
  }, [state.weatherPrefs, state.weatherCache, selectedPlanet, almanac.solarTerm.season]);

  const planetRenderOptions = useMemo<PlanetRenderOptions>(() => ({
    weather: effectiveWeather.condition,
    festivalTint: almanac.festivalTint ?? (almanac.solarTerm.isExactDay ? almanac.solarTerm.particleTint : null),
    paletteSeed: selectedPlanet?.paletteSeed,
  }), [effectiveWeather.condition, almanac.festivalTint, almanac.solarTerm.isExactDay, almanac.solarTerm.particleTint, selectedPlanet?.paletteSeed]);

  const displayStage = previewStage ?? selectedGrowth?.stage ?? 0;

  const cityMetrics = useMemo(() => {
    if (!selectedPlanet || !selectedGrowth) return null;
    return computeCityMetrics({
      seed: selectedPlanet.seed,
      totalPoints: selectedGrowth.totalPoints,
      stage: selectedGrowth.stage,
      favoriteCount: selectedGrowth.favoriteCount,
      activeDays: selectedSummary?.activeDays ?? 0,
      firstMessageAt: selectedSummary?.firstMessageAt ?? null,
      firstMetAt: selectedPlanet.firstMetAt ?? null,
      companionDateMode: selectedPlanet.companionDateMode ?? "first_chat",
      lastMessageAt: selectedSummary?.lastMessageAt ?? null,
      planetCreatedAt: selectedPlanet.createdAt,
      weather: effectiveWeather,
      metricMods: selectedPlanet.metricMods,
    });
  }, [selectedPlanet, selectedGrowth, selectedSummary, effectiveWeather]);

  const worldBookOptions = useMemo(() => (chronicleOpen ? listAvailableWorldBooks() : []), [chronicleOpen]);
  const activeWorldBookFlavor = useMemo(
    () => extractWorldBookFlavor(selectedPlanet?.worldBookIds),
    [selectedPlanet?.worldBookIds],
  );

  const surplusNourishment = useMemo(() => {
    if (!selectedGrowth) return 0;
    return computeSurplusNourishment({
      totalPoints: selectedGrowth.totalPoints,
      activeDays: selectedSummary?.activeDays ?? 0,
      spentNourishment: selectedPlanet?.spentNourishment,
    });
  }, [selectedGrowth, selectedSummary?.activeDays, selectedPlanet?.spentNourishment]);

  const savedChroniclesForChar = useMemo(() => {
    if (!selectedChar) return [];
    return (state.chronicles ?? []).filter(item => item.characterId === selectedChar.id);
  }, [state.chronicles, selectedChar]);

  const pendingChoicesForChar = useMemo(() => {
    if (!selectedChar) return [];
    return (state.pendingChoices ?? []).filter(item => item.characterId === selectedChar.id);
  }, [state.pendingChoices, selectedChar]);

  const residentRequestsForChar = useMemo(() => {
    if (!selectedChar) return [];
    return (state.residentRequests ?? []).filter(item => item.characterId === selectedChar.id);
  }, [state.residentRequests, selectedChar]);

  const hasUnreadDot = Boolean(
    state.hasUnreadEvents || pendingChoicesForChar.length > 0 || residentRequestsForChar.length > 0,
  );

  const narrativeCtx = useMemo<NarrativeCtx | null>(() => {
    if (!selectedChar || !selectedPlanet || !selectedGrowth || !cityMetrics) return null;
    return {
      characterId: selectedChar.id,
      planetName: selectedPlanet.alias || `${selectedChar.name} · 星`,
      stage: selectedGrowth.stage,
      metrics: cityMetrics,
      almanac,
      weather: effectiveWeather,
      recentFavCount: favoriteCountByChar.get(selectedChar.id) ?? 0,
      customSpriteLabel: selectedPlanet.customSprite?.label,
      worldBookIds: selectedPlanet.worldBookIds,
      seed: selectedPlanet.seed,
    };
  }, [selectedChar, selectedPlanet, selectedGrowth, cityMetrics, almanac, effectiveWeather, favoriteCountByChar]);

  const chronicles = useMemo(() => {
    if (!selectedChar || !selectedPlanet || !selectedGenome || !selectedGrowth || !cityMetrics) return [];
    const pickedWb = pickFlavorItems(activeWorldBookFlavor, selectedPlanet.seed);
    return buildPlanetChronicles({
      planetName: selectedPlanet.alias || `${selectedChar.name} · 星`,
      archetype: selectedGenome.archetype,
      stage: selectedGrowth.stage,
      metrics: cityMetrics,
      almanac,
      weather: effectiveWeather,
      offlineHours,
      recentFavCount: favoriteCountByChar.get(selectedChar.id) ?? 0,
      customSpriteLabel: selectedPlanet.customSprite?.label,
      worldBookLabel: pickedWb.bookLabel || undefined,
      worldBookTerm: pickedWb.primaryTerm || undefined,
      worldBookSnippet: pickedWb.snippet || undefined,
    });
  }, [selectedChar, selectedPlanet, selectedGenome, selectedGrowth, cityMetrics, almanac, effectiveWeather, offlineHours, favoriteCountByChar, activeWorldBookFlavor]);

  const refreshLiveWeather = useCallback(async (lat: number, lon: number, cityName?: string, silent = false) => {
    setWeatherLoading(true);
    try {
      const cache = await fetchOpenMeteoWeather(lat, lon, cityName);
      setState(updateWeatherCache(cache));
      if (!silent) notify(`已同步天气：${cityName ? `${cityName} · ` : ""}${cache.label}`);
    } catch {
      if (!silent) notify("天气获取失败，已使用季风天气");
    } finally {
      setWeatherLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    const prefs = state.weatherPrefs;
    if (!prefs?.enabled || prefs.lat === undefined || prefs.lon === undefined) return;
    const age = state.weatherCache ? Date.now() - state.weatherCache.fetchedAt : Number.POSITIVE_INFINITY;
    if (state.weatherCache?.source === "live" && age < WEATHER_CACHE_TTL_MS) return;
    void refreshLiveWeather(prefs.lat, prefs.lon, prefs.cityName, true);
  }, [state.weatherPrefs, state.weatherCache, refreshLiveWeather]);

  const handleToggleWeatherSync = () => {
    const cur = state.weatherPrefs;
    if (cur?.enabled) {
      setState(updateWeatherPrefs({ ...cur, enabled: false }));
      notify("已关闭现实天气同步");
      return;
    }
    const preset = PRESET_CITIES[0];
    if (!preset) return;
    const next = {
      enabled: true,
      cityName: cur?.cityName || preset.name,
      lat: cur?.lat ?? preset.lat,
      lon: cur?.lon ?? preset.lon,
    };
    setState(updateWeatherPrefs(next));
    void refreshLiveWeather(next.lat, next.lon, next.cityName, false);
  };

  const handleApplyCityQuery = async () => {
    const q = cityInput.trim();
    if (!q) return;
    setWeatherLoading(true);
    try {
      const found = await searchCityCoords(q);
      if (!found) {
        notify("未找到该城市");
        return;
      }
      setState(updateWeatherPrefs({ enabled: true, cityName: found.name, lat: found.lat, lon: found.lon }));
      setCityInput("");
      await refreshLiveWeather(found.lat, found.lon, found.name, false);
    } catch {
      notify("城市检索失败");
    } finally {
      setWeatherLoading(false);
    }
  };

  const handleGeoWeather = () => {
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      notify("当前环境不支持定位，请直接输入城市名");
      return;
    }
    setWeatherLoading(true);
    navigator.geolocation.getCurrentPosition(
      pos => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setState(updateWeatherPrefs({ enabled: true, cityName: "当前位置", lat, lon }));
        void refreshLiveWeather(lat, lon, "当前位置", false);
      },
      () => {
        setWeatherLoading(false);
        notify("未获得定位权限，可手动选择城市");
      },
      { timeout: 8000 },
    );
  };

  const monthHeatmap = useMemo(() => {
    const now = new Date();
    const year = now.getFullYear();
    const month = now.getMonth();
    const firstDay = new Date(year, month, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // 周一起
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const daily = selectedSummary?.dailyCounts ?? {};
    const favByDay = new Map<string, number>();
    if (selectedChar) {
      for (const f of state.favorites) {
        if (f.characterId !== selectedChar.id) continue;
        const d = toIsoDate(new Date(f.messageCreatedAt));
        favByDay.set(d, (favByDay.get(d) || 0) + 1);
      }
    }
    let maxCount = 1;
    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const c = daily[iso] || 0;
      if (c > maxCount) maxCount = c;
    }
    const cells: Array<{ key: string; iso?: string; day?: number; count: number; favCount: number; level: number }> = [];
    for (let i = 0; i < startOffset; i += 1) {
      cells.push({ key: `pad-${i}`, count: 0, favCount: 0, level: -1 });
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const iso = `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      const count = daily[iso] || 0;
      const favCount = favByDay.get(iso) || 0;
      const ratio = count / maxCount;
      const level = count === 0 ? 0 : ratio >= 0.72 ? 4 : ratio >= 0.45 ? 3 : ratio >= 0.2 ? 2 : 1;
      cells.push({ key: iso, iso, day, count, favCount, level });
    }
    return { label: `${year} 年 ${month + 1} 月`, cells };
  }, [selectedSummary, selectedChar, state.favorites]);

  const selectedBookmarkedIds = useMemo(() => {
    const set = new Set<string>();
    if (!selectedChar) return set;
    for (const f of state.favorites) {
      if (f.characterId === selectedChar.id) set.add(f.messageId);
    }
    return set;
  }, [state.favorites, selectedChar]);

  const filteredFloors = useMemo(() => {
    return filterFloors(selectedFloors, {
      scope: floorScope,
      role: floorRole,
      query: floorQuery,
      bookmarkedIds: selectedBookmarkedIds,
      onlyBookmarked: floorOnlyFav,
      mediaType: floorMedia,
      jumpFloor: floorJump,
      sort: floorSort,
    });
  }, [
    selectedFloors,
    floorScope,
    floorRole,
    floorQuery,
    selectedBookmarkedIds,
    floorOnlyFav,
    floorMedia,
    floorJump,
    floorSort,
  ]);

  const visibleFloors = useMemo(
    () => filteredFloors.slice(0, floorLimit),
    [filteredFloors, floorLimit],
  );

  const availableMediaTypes = useMemo(() => selectedSummary?.mediaCounts ?? [], [selectedSummary]);

  const filteredFavorites = useMemo(() => {
    const q = favQuery.trim().toLowerCase();
    const list = state.favorites.filter(item => {
      if (favScope === "current" && selectedChar && item.characterId !== selectedChar.id) return false;
      if (favOnlyPinned && !item.pinned) return false;
      if (q) {
        const charName = charNameMap.get(item.characterId) || "";
        const hit =
          item.content.toLowerCase().includes(q)
          || item.note.toLowerCase().includes(q)
          || item.senderName.toLowerCase().includes(q)
          || item.sessionLabel.toLowerCase().includes(q)
          || charName.toLowerCase().includes(q)
          || item.tags.some(t => t.toLowerCase().includes(q))
          || `#${item.floorIndex}` === q;
        if (!hit) return false;
      }
      return true;
    });
    return list.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.savedAt).getTime() - new Date(a.savedAt).getTime();
    });
  }, [state.favorites, favScope, favOnlyPinned, favQuery, selectedChar, charNameMap]);

  const recentFavoritesForChar = useMemo(() => {
    if (!selectedChar) return [];
    return state.favorites.filter(f => f.characterId === selectedChar.id).slice(0, 3);
  }, [state.favorites, selectedChar]);

  const handleRefresh = () => {
    setState(loadStardwellState());
    setCharacters(loadCharacters());
    setRefreshTick(t => t + 1);
    notify("已刷新栖星数据");
  };

  const handleRerollPlanet = () => {
    if (!selectedChar) return;
    rerollCharacterPlanet(selectedChar.id);
    setState(loadStardwellState());
    notify("已切换新的随机星球外观");
  };

  const openChronicleDrawer = (targetTab: "brief" | "city" | "evo" = "brief") => {
    setDrawerTab(targetTab);
    setChronicleOpen(true);
    // 只在用户主动点击打开演化记录/世界大事件记时，才统一生成一次离线简报，不在主界面自动弹窗。
    if (narrativeCtx && !briefedInSession && offlineHours >= 2) {
      const rec = generateOfflineBriefing(narrativeCtx, offlineHours);
      appendChronicleLog(rec);
      setBriefedInSession(true);
      setExpandedChronicleId(rec.id);
    }
    if (state.hasUnreadEvents) {
      setState(markStardwellBriefed(false));
    } else if (!briefedInSession && offlineHours >= 2) {
      setState(markStardwellBriefed(false));
    }
  };

  const handleToggleWorldBook = (bookId: string) => {
    if (!selectedChar || !selectedPlanet) return;
    const cur = selectedPlanet.worldBookIds ?? [];
    const next = cur.includes(bookId) ? cur.filter(id => id !== bookId) : [...cur, bookId];
    setCharacterWorldBooks(selectedChar.id, next);
    setState(loadStardwellState());
  };

  const worldEventEstTokens = useMemo(() => {
    if (!selectedChar || !selectedPlanet || !cityMetrics) return 0;
    const pickedWb = pickFlavorItems(activeWorldBookFlavor, selectedPlanet.seed);
    return estimateWorldEventTokens({
      planetName: selectedPlanet.alias || `${selectedChar.name} · 星`,
      districtName: CITY_DISTRICTS[0]?.name ?? "城区",
      weatherText: `${effectiveWeather.label}${effectiveWeather.tempC !== undefined ? ` ${effectiveWeather.tempC}°C` : ""}`,
      solarTermText: almanac.solarTerm.name,
      metricsText: `人口 ${cityMetrics.populationLabel}，生态 ${cityMetrics.ecology}%，能源 ${cityMetrics.energy}%，幸福 ${cityMetrics.happiness}%`,
      customSpriteLabel: selectedPlanet.customSprite?.label,
      worldBookLabel: pickedWb.bookLabel || undefined,
      worldBookSnippet: pickedWb.snippet || undefined,
      worldBookTerms: activeWorldBookFlavor.terms,
      previousTitles: savedChroniclesForChar.slice(0, 8).map(c => c.title),
    });
  }, [selectedChar, selectedPlanet, cityMetrics, effectiveWeather, almanac.solarTerm.name, activeWorldBookFlavor, savedChroniclesForChar]);

  const handleObserveDistrict = async (districtId: CityDistrictId) => {
    if (!selectedChar || !selectedPlanet || !narrativeCtx || !cityMetrics || worldEventAiLoading) return;
    const districtName = CITY_DISTRICTS.find(d => d.id === districtId)?.name ?? "城区";
    const localResult = generateDistrictObservation(narrativeCtx, districtId, selectedPlanet.storyProgress ?? {});

    if (bistroState.worldEventUseAi) {
      setWorldEventAiLoading(true);
      try {
        const pickedWb = pickFlavorItems(activeWorldBookFlavor, selectedPlanet.seed + Date.now());
        const aiRes = await generateWorldEventAi({
          characterId: selectedChar.id,
          apiConfigId: bistroState.preferredAiConfigId,
          planetName: selectedPlanet.alias || `${selectedChar.name} · 星`,
          districtName,
          weatherText: `${effectiveWeather.label}${effectiveWeather.tempC !== undefined ? ` ${effectiveWeather.tempC}°C` : ""}`,
          solarTermText: almanac.solarTerm.name,
          metricsText: `人口 ${cityMetrics.populationLabel}，生态 ${cityMetrics.ecology}%，能源 ${cityMetrics.energy}%，幸福 ${cityMetrics.happiness}%`,
          customSpriteLabel: selectedPlanet.customSprite?.label,
          worldBookLabel: pickedWb.bookLabel || undefined,
          worldBookSnippet: pickedWb.snippet || undefined,
          worldBookTerms: activeWorldBookFlavor.terms,
          previousTitles: savedChroniclesForChar.slice(0, 8).map(c => c.title),
        });
        if (!aiRes.error && aiRes.expandedDetail) {
          const aiRecord = {
            ...localResult.record,
            id: `ai_city_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
            badge: `${districtName} · AI`,
            title: aiRes.title,
            summary: aiRes.summary,
            expandedDetail: aiRes.expandedDetail,
            kind: "city" as const,
          };
          appendChronicleLog(aiRecord);
          if (localResult.maybeChoice) upsertPendingChoice(localResult.maybeChoice);
          if (localResult.maybeRequest) upsertResidentRequest(localResult.maybeRequest);
          setState(loadStardwellState());
          setExpandedChronicleId(aiRecord.id);
          notify(`AI 已观测「${districtName}」（${aiRes.model || "默认模型"}）`);
          return;
        }
        notify(aiRes.error ? `AI 推演未成功（${aiRes.error}），已切换本地观测` : "AI 返回为空，已切换本地观测");
      } finally {
        setWorldEventAiLoading(false);
      }
    }

    appendChronicleLog(localResult.record);
    if (localResult.chainAdvanced) {
      advanceStoryChainProgress(selectedChar.id, localResult.chainAdvanced.chainId);
    }
    if (localResult.maybeChoice) upsertPendingChoice(localResult.maybeChoice);
    if (localResult.maybeRequest) upsertResidentRequest(localResult.maybeRequest);
    setState(loadStardwellState());
    setExpandedChronicleId(localResult.record.id);
    notify(`已观测「${districtName}」`);
  };

  const handleResolveChoice = (choiceId: string, pickOption: "a" | "b") => {
    if (!narrativeCtx) return;
    const { state: next, chosen } = resolvePendingChoice(choiceId, pickOption, (choice, c) =>
      buildChoiceResolutionLog(narrativeCtx, choice, c),
    );
    setState(next);
    if (chosen) notify(`已拍板「${chosen.label}」· 星尘 +${chosen.dust}`);
  };

  const handleFulfillRequest = (reqId: string) => {
    if (!narrativeCtx) return;
    const res = fulfillResidentRequest(reqId, surplusNourishment, req => buildRequestFulfilledLog(narrativeCtx, req));
    if (!res.ok) {
      notify(res.reason || "余料不足");
      return;
    }
    setState(res.state);
    notify("已拨付闲置余料（未扣减真实成长值）");
  };

  const handleRestorePlanetFromSprite = () => {
    if (!selectedChar) return;
    setCharacterCustomSprite(selectedChar.id, null);
    setState(loadStardwellState());
    setSpriteInfoOpen(false);
    notify("已恢复为默认像素星球");
  };

  const openRenameModal = () => {
    if (!selectedChar || !selectedPlanet) return;
    setRenameDraft(selectedPlanet.alias || `${selectedChar.name} · 星`);
    setRenameOpen(true);
  };

  const saveRenameModal = () => {
    if (!selectedChar) return;
    renameCharacterPlanet(selectedChar.id, renameDraft);
    setState(loadStardwellState());
    setRenameOpen(false);
    notify("已更新星球名称");
  };

  const todayDateKey = toIsoDate(new Date());

  const openFirstMetModal = () => {
    if (!selectedChar || !selectedPlanet) return;
    const fallback = selectedSummary?.firstMessageAt ? formatShortDate(selectedSummary.firstMessageAt) : todayDateKey;
    setFirstMetDraft(selectedPlanet.firstMetAt || (fallback !== "--" ? fallback : todayDateKey));
    setFirstMetOpen(true);
  };

  const handleToggleCompanionDateTile = () => {
    if (!selectedChar || !selectedPlanet) return;
    if (!selectedPlanet.firstMetAt) {
      openFirstMetModal();
      return;
    }
    const currentMode = selectedPlanet.companionDateMode === "first_met" ? "first_met" : "first_chat";
    const nextMode = currentMode === "first_met" ? "first_chat" : "first_met";
    setCharacterCompanionDateMode(selectedChar.id, nextMode);
    setState(loadStardwellState());
    notify(nextMode === "first_met" ? "已切换为「首次相遇」" : "已切换为「首次对话」");
  };

  const saveFirstMetModal = () => {
    if (!selectedChar) return;
    const trimmed = firstMetDraft.trim();
    const ms = parseLocalDateKeyMs(trimmed);
    if (Number.isNaN(ms)) {
      notify("请选择有效的日期");
      return;
    }
    if (trimmed > todayDateKey) {
      notify("首次相遇日期不能晚于今天");
      return;
    }
    setCharacterFirstMetAt(selectedChar.id, trimmed);
    setState(loadStardwellState());
    setFirstMetOpen(false);
    notify("已保存「首次相遇」并切换统计基准");
  };

  const clearFirstMetDate = () => {
    if (!selectedChar) return;
    setCharacterFirstMetAt(selectedChar.id, null);
    setState(loadStardwellState());
    setFirstMetOpen(false);
    notify("已清除「首次相遇」，恢复为「首次对话」");
  };

  const handleToggleFloorFavorite = (floor: StardwellFloorItem) => {
    if (!selectedChar) return;
    const result = toggleFavoriteMessage({
      characterId: selectedChar.id,
      sessionId: floor.sessionId,
      sessionLabel: floor.sessionLabel,
      isGroup: floor.isGroup,
      messageId: floor.messageId,
      floorIndex: floor.floorIndex,
      role: floor.role,
      senderName: floor.senderName,
      content: floor.text,
      messageCreatedAt: floor.createdAt,
    });
    setState(result.state);
    notify(result.added ? `已收藏 #${floor.floorIndex}` : `已取消收藏 #${floor.floorIndex}`);
  };

  const openEditFavorite = (fav: StardwellFavorite) => {
    setEditingFav(fav);
    setNoteDraft(fav.note);
    setTagsDraft(fav.tags.join(", "));
  };

  const saveEditFavorite = () => {
    if (!editingFav) return;
    const tags = tagsDraft
      .split(/[,，、/\s]+/)
      .map(s => s.trim())
      .filter(Boolean);
    const next = updateFavorite(editingFav.id, { note: noteDraft, tags });
    setState(next);
    setEditingFav(null);
    notify("已保存备注与标签");
  };

  const handleCopyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      notify("已复制到剪贴板");
    } catch {
      notify("复制失败");
    }
  };

  const maxHourCount = useMemo(() => {
    const arr = selectedSummary?.hourlyDistribution ?? [];
    return Math.max(1, ...arr);
  }, [selectedSummary]);

  const maxMediaCount = useMemo(() => {
    const arr = selectedSummary?.mediaCounts ?? [];
    return Math.max(1, arr[0]?.count ?? 1);
  }, [selectedSummary]);

  return (
    <div className="sd">
      <header className="sd-topbar">
        <div className="sd-topbar-left">
          <button type="button" className="sd-icon-btn" onClick={onClose} aria-label="返回桌面">
            <ChevronLeft size={20} />
          </button>
          <div style={{ minWidth: 0 }}>
            <div className="sd-topbar-title">栖星</div>
            <div className="sd-topbar-sub">
              {selectedChar && cityMetrics
                ? `相伴第 ${cityMetrics.companionDays} 天 · 0 Token`
                : "每个角色一颗像素星球"}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          {characters.length > 0 && selectedChar && selectedPlanet && selectedGrowth && (
            <button
              type="button"
              className="sd-char-trigger"
              onClick={() => setCharSwitchOpen(true)}
              aria-label="切换角色"
            >
              <PixelPlanetThumb seed={selectedPlanet.seed} stage={selectedGrowth.stage} size={20} renderOptions={planetRenderOptions} customSprite={selectedPlanet.customSprite} />
              <span className="sd-char-trigger-name">{selectedChar.name}</span>
              <ChevronDown size={13} />
            </button>
          )}
          <button type="button" className="sd-icon-btn" onClick={handleRefresh} aria-label="刷新数据">
            <RefreshCw size={17} />
          </button>
        </div>
      </header>

      <main className="sd-main">
        {characters.length === 0 ? (
          <div className="sd-empty">
            尚未创建角色。<br />
            先在「角色」中新建角色卡，栖星会自动为每个角色生成一颗专属像素星球。
          </div>
        ) : hydrating ? (
          <div className="sd-empty">正在读取本地聊天记录…</div>
        ) : (
          <>
            {tab === "planet" && selectedChar && selectedPlanet && selectedGenome && selectedGrowth && cityMetrics && selectedCodex && (
              <>
                <section className="sd-stage" aria-label="当前角色星球画布">
                  <div className="sd-stage-stars" aria-hidden="true" />
                  <div className="sd-fx" aria-hidden="true">
                    {effectiveWeather.condition === "rain" && FX_SEEDS.map((fx, i) => (
                      <span key={`r-${i}`} className="sd-fx-drop" style={{ left: fx.left, animationDelay: fx.delay }} />
                    ))}
                    {effectiveWeather.condition === "snow" && FX_SEEDS.map((fx, i) => (
                      <span key={`s-${i}`} className="sd-fx-flake" style={{ left: fx.left, animationDelay: fx.delay }} />
                    ))}
                    {effectiveWeather.condition === "fog" && (
                      <>
                        <span className="sd-fx-fog" style={{ top: "26%" }} />
                        <span className="sd-fx-fog" style={{ top: "58%", animationDelay: "-3.5s" }} />
                      </>
                    )}
                    {effectiveWeather.condition === "storm" && <span className="sd-fx-flash" />}
                    {(almanac.festivalTint || almanac.solarTerm.isExactDay) && FX_SEEDS.slice(0, 9).map((fx, i) => {
                      const t = almanac.festivalTint ?? almanac.solarTerm.particleTint;
                      return (
                        <span
                          key={`f-${i}`}
                          className="sd-fx-mote"
                          style={{
                            left: fx.left,
                            top: fx.top,
                            animationDelay: fx.delay,
                            background: `rgb(${t[0]}, ${t[1]}, ${t[2]})`,
                          }}
                        />
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    className="sd-stage-tag-tl"
                    onClick={() => openChronicleDrawer("brief")}
                    aria-label="查看天气与节气"
                  >
                    <CloudRain size={12} />
                    <span>
                      {effectiveWeather.label}
                      {effectiveWeather.tempC !== undefined ? ` ${effectiveWeather.tempC}°C` : ""}
                      {` · ${almanac.festivalLabel || almanac.solarTerm.name}`}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="sd-hud-btn"
                    onClick={() => openChronicleDrawer("brief")}
                    aria-label="打开世界大事件记"
                  >
                    <span className="sd-hud-top">
                      {hasUnreadDot && <span className="sd-unread-dot" aria-hidden="true" />}
                      <span>相伴 D+{cityMetrics.companionDays}</span>
                    </span>
                    <span className="sd-hud-metrics">
                      人口 {cityMetrics.populationLabel} · 生态 {cityMetrics.ecology}%
                    </span>
                    <span className="sd-hud-metrics">
                      能源 {cityMetrics.energy}% · 幸福 {cityMetrics.happiness}%
                    </span>
                    <span className="sd-hud-hint">
                      {cityMetrics.activityState === "quiet" ? "静默停滞 · 点看纪要" : "点看世界大事件记"}
                    </span>
                  </button>

                  <div className="sd-planet-orbit">
                    <span
                      className="sd-planet-halo"
                      style={{ background: `radial-gradient(circle, ${selectedGenome.palette.css.accent} 0%, transparent 72%)` }}
                    />
                    <LayeredHeroPlanet
                      seed={selectedPlanet.seed}
                      stage={displayStage}
                      size={312}
                      renderOptions={planetRenderOptions}
                      customSprite={selectedPlanet.customSprite}
                    />
                  </div>

                  <div className="sd-stage-caption">
                    <div className="sd-stage-title-row">
                      <span>{selectedPlanet.alias || `${selectedChar.name} · 星`}</span>
                      <button type="button" className="sd-stage-edit-btn" onClick={openRenameModal} aria-label="重命名">
                        <PenLine size={13} />
                      </button>
                    </div>
                    {selectedPlanet.customSprite && (
                      <div>
                        <button
                          type="button"
                          className="sd-sprite-chip"
                          onClick={() => setSpriteInfoOpen(true)}
                        >
                          <span>角色自定 · {selectedPlanet.customSprite.label}</span>
                        </button>
                      </div>
                    )}

                    <div className="sd-stage-subtabs" role="tablist">
                      {([["overview", "总览"], ["story", "故事"], ["log", "记录"]] as const).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          className={`sd-stage-subtab${planetSubTab === id ? " active" : ""}`}
                          onClick={() => {
                            setPlanetSubTab(id);
                            if (id === "overview") setPreviewStage(null);
                          }}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="sd-stage-era">
                      阶段 {displayStage} · {STARDWELL_STAGES[displayStage]?.label ?? ""} · 演化 {cityMetrics.evolutionBillionYears} 亿年
                    </div>
                    <p className="sd-stage-story">
                      {planetSubTab === "story"
                        ? (STAGE_EVOLUTION_STORIES[displayStage]?.line ?? selectedCodex.blurb)
                        : (almanac.festivalLabel
                          ? `${almanac.festivalLabel} · ${almanac.solarTerm.mood}`
                          : selectedCodex.blurb)}
                    </p>
                  </div>
                </section>

                {planetSubTab === "overview" && (
                  <>
                    <section className="sd-card">
                      <div className="sd-planet-meta" style={{ justifyContent: "flex-start", marginTop: 0 }}>
                        <span className={`sd-badge${selectedCodex.rarity === "epic" ? " sd-rarity-epic" : selectedCodex.rarity === "rare" ? " sd-rarity-rare" : ""}`}>
                          {selectedCodex.rarityLabel}
                        </span>
                        {selectedCodex.tags.map(tag => (
                          <span key={tag} className="sd-badge">{tag}</span>
                        ))}
                        <span className="sd-badge">{cityMetrics.activityLabel}</span>
                      </div>

                      <div className="sd-swatches" style={{ marginTop: 10 }} aria-label="随机像素色板">
                        {[selectedGenome.palette.css.deep, selectedGenome.palette.css.base, selectedGenome.palette.css.mid, selectedGenome.palette.css.high, selectedGenome.palette.css.accent].map((hex, i) => (
                          <span key={`${hex}-${i}`} className="sd-swatch" style={{ background: hex }} title={hex} />
                        ))}
                      </div>

                      <div className="sd-progress-wrap">
                        <div className="sd-progress-head">
                          <span>成长值 {selectedGrowth.totalPoints}</span>
                          <span>
                            {selectedGrowth.stageNext === null
                              ? "已抵达最高阶段"
                              : `距下一阶段还差 ${Math.max(0, selectedGrowth.stageNext - selectedGrowth.totalPoints)}`}
                          </span>
                        </div>
                        <div className="sd-progress-track">
                          <div className="sd-progress-fill" style={{ width: `${Math.round(selectedGrowth.progress * 100)}%` }} />
                        </div>
                      </div>

                      <div className="sd-hero-actions">
                        <button type="button" className="sd-btn" onClick={() => openChronicleDrawer("brief")}>
                          <span className="sd-dot-wrap">
                            {hasUnreadDot && <span className="sd-unread-dot" aria-hidden="true" />}
                            <span>世界大事件记</span>
                          </span>
                        </button>
                        <button type="button" className="sd-btn" onClick={handleRerollPlanet}>
                          <Shuffle size={14} />
                          <span>换一颗星</span>
                        </button>
                      </div>
                    </section>

                    <section className="sd-card">
                      <div className="sd-section-head">
                        <span className="sd-section-title">养料构成</span>
                        <span className="sd-section-note">正向反馈 · 久不聊仅停滞</span>
                      </div>
                      <div className="sd-grid-3">
                        <div className="sd-stat-tile">
                          <div className="sd-stat-value">{selectedGrowth.messagePoints}</div>
                          <div className="sd-stat-label">聊天消息</div>
                          <div className="sd-stat-sub">私聊 + 群发言</div>
                        </div>
                        <div className="sd-stat-tile">
                          <div className="sd-stat-value">{selectedGrowth.favoritePoints}</div>
                          <div className="sd-stat-label">收藏片段</div>
                          <div className="sd-stat-sub">{selectedGrowth.favoriteCount} 条 x{FAVORITE_GROWTH_WEIGHT}</div>
                        </div>
                        <div className="sd-stat-tile">
                          <div className="sd-stat-value">{selectedGrowth.focusPoints}</div>
                          <div className="sd-stat-label">陪伴时长</div>
                          <div className="sd-stat-sub">{formatMinutes(selectedGrowth.focusMinutes)}</div>
                        </div>
                      </div>
                    </section>


                  </>
                )}

                {planetSubTab === "story" && (
                  <section className="sd-card">
                    <div className="sd-section-head">
                      <span className="sd-section-title">演化过程回放</span>
                      <button
                        type="button"
                        className="sd-section-note"
                        onClick={() => setPreviewStage(null)}
                      >
                        {previewStage === null ? "当前真实阶段" : "回到当前阶段"}
                      </button>
                    </div>
                    <div className="sd-evo-strip">
                      {STARDWELL_STAGES.map(st => {
                        const active = displayStage === st.stage;
                        const locked = st.stage > selectedGrowth.stage;
                        return (
                          <button
                            key={st.stage}
                            type="button"
                            className={`sd-evo-node${active ? " active" : ""}${locked ? " locked" : ""}`}
                            onClick={() => {
                              setPreviewStage(st.stage);
                              setStoryExpanded(true);
                            }}
                          >
                            <PixelPlanetThumb seed={selectedPlanet.seed} stage={st.stage} size={32} renderOptions={planetRenderOptions} />
                            <span>{st.label}</span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="sd-chronicle-item" style={{ marginTop: 10 }}>
                      <button
                        type="button"
                        className="sd-chronicle-toggle"
                        onClick={() => setStoryExpanded(v => !v)}
                      >
                        <div className="sd-chronicle-head" style={{ width: "100%" }}>
                          <span>阶段 {displayStage} · {STAGE_EVOLUTION_STORIES[displayStage]?.title}</span>
                          <span className="sd-section-note">
                            {displayStage > selectedGrowth.stage ? "未抵达预览" : "已演化"} · {storyExpanded ? "收起" : "展开全文"}
                          </span>
                        </div>
                        <div className="sd-chronicle-body">
                          {STAGE_EVOLUTION_STORIES[displayStage]?.line}
                        </div>
                      </button>
                      {storyExpanded && (
                        <div className="sd-chronicle-detail">
                          {STAGE_EVOLUTION_STORIES[displayStage]?.expanded}
                        </div>
                      )}
                    </div>
                  </section>
                )}

                {planetSubTab === "log" && (
                  <section className="sd-card">
                    <div className="sd-section-head">
                      <span className="sd-section-title">演化与节气记录</span>
                      <button type="button" className="sd-section-note" onClick={() => openChronicleDrawer("brief")}>
                        <span className="sd-dot-wrap">
                          {hasUnreadDot && <span className="sd-unread-dot" aria-hidden="true" />}
                          <span>展开全部</span>
                        </span>
                      </button>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                      {chronicles.slice(0, 4).map(item => (
                        <div key={item.id} className="sd-chronicle-item">
                          <button
                            type="button"
                            className="sd-chronicle-toggle"
                            onClick={() => openChronicleDrawer("brief")}
                          >
                            <div className="sd-chronicle-head" style={{ width: "100%" }}>
                              <span>{item.title}</span>
                              <span className="sd-tag">{item.badge}</span>
                            </div>
                            <div className="sd-chronicle-body">{item.detail}</div>
                          </button>
                        </div>
                      ))}
                    </div>
                  </section>
                )}

                <section className="sd-card">
                  <div className="sd-section-head">
                    <span className="sd-section-title">最近收藏</span>
                    <button type="button" className="sd-section-note" onClick={() => setTab("favorites")}>
                      查看全部
                    </button>
                  </div>
                  {recentFavoritesForChar.length === 0 ? (
                    <div className="sd-empty" style={{ padding: "20px 12px" }}>
                      还没有收藏片段。前往「楼层」勾选想要留存的对话即可增加养料。
                    </div>
                  ) : (
                    recentFavoritesForChar.map(fav => (
                      <div key={fav.id} className="sd-item-card" style={{ marginBottom: 8 }}>
                        <div className="sd-item-meta">
                          <span className="sd-item-floor">#{fav.floorIndex}</span>
                          <span className="sd-item-sender">{fav.senderName || "角色"}</span>
                          <span>{fav.sessionLabel}</span>
                        </div>
                        <div className="sd-item-body" style={{ marginTop: 6 }}>
                          {fav.content.length > 90 ? `${fav.content.slice(0, 90)}…` : fav.content}
                        </div>
                      </div>
                    ))
                  )}
                </section>
              </>
            )}

            {tab === "favorites" && (
              <>
                <div className="sd-controls">
                  <div className="sd-search-row">
                    <div className="sd-input-wrap">
                      <Search size={14} />
                      <input
                        value={favQuery}
                        onChange={e => setFavQuery(e.target.value)}
                        placeholder="搜索正文、备注、标签或 #楼层"
                      />
                      {favQuery && (
                        <button type="button" onClick={() => setFavQuery("")} aria-label="清空搜索">
                          <X size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="sd-chip-row">
                    <button
                      type="button"
                      className={`sd-pill${favScope === "current" ? " active" : ""}`}
                      onClick={() => setFavScope("current")}
                    >
                      当前角色
                    </button>
                    <button
                      type="button"
                      className={`sd-pill${favScope === "all" ? " active" : ""}`}
                      onClick={() => setFavScope("all")}
                    >
                      全部角色
                    </button>
                    <button
                      type="button"
                      className={`sd-pill${favOnlyPinned ? " active" : ""}`}
                      onClick={() => setFavOnlyPinned(v => !v)}
                    >
                      <Pin size={11} />
                      <span>置顶</span>
                    </button>
                    <button
                      type="button"
                      className="sd-pill"
                      disabled={filteredFavorites.length === 0}
                      onClick={() => {
                        const label = favScope === "current" ? (selectedChar?.name || "角色") : "全部";
                        exportFavoritesAsMarkdown(filteredFavorites, label);
                        notify("已导出 Markdown");
                      }}
                    >
                      <Download size={11} />
                      <span>MD</span>
                    </button>
                    <button
                      type="button"
                      className="sd-pill"
                      disabled={filteredFavorites.length === 0}
                      onClick={() => {
                        const label = favScope === "current" ? (selectedChar?.name || "角色") : "全部";
                        exportFavoritesAsJson(filteredFavorites, label);
                        notify("已导出 JSON");
                      }}
                    >
                      <Download size={11} />
                      <span>JSON</span>
                    </button>
                  </div>
                </div>

                {filteredFavorites.length === 0 ? (
                  <div className="sd-empty">
                    暂无匹配收藏。<br />
                    去「楼层」浏览并勾选对话，即可收集到这里。
                  </div>
                ) : (
                  filteredFavorites.map(fav => (
                    <article key={fav.id} className="sd-item-card">
                      <div className="sd-item-head">
                        <div className="sd-item-meta">
                          <span className="sd-item-floor">#{fav.floorIndex}</span>
                          <span className="sd-item-sender">{fav.senderName || "角色"}</span>
                          <span>{fav.sessionLabel}</span>
                          {fav.isGroup && <span>群聊</span>}
                          {favScope === "all" && <span>· {charNameMap.get(fav.characterId) || "角色"}</span>}
                        </div>
                        {fav.pinned && <span className="sd-badge">置顶</span>}
                      </div>
                      <div className="sd-item-body">{fav.content}</div>
                      {fav.note.trim() && <div className="sd-item-note">{fav.note}</div>}
                      {fav.tags.length > 0 && (
                        <div className="sd-item-tags">
                          {fav.tags.map(t => (
                            <span key={t} className="sd-tag">{t}</span>
                          ))}
                        </div>
                      )}
                      <div className="sd-item-foot">
                        <span>{formatDateTime(fav.messageCreatedAt)} · ≈{estimateTokens(fav.content)} tok</span>
                        <div className="sd-item-actions">
                          <button
                            type="button"
                            className={`sd-mini-btn${fav.pinned ? " active" : ""}`}
                            onClick={() => setState(updateFavorite(fav.id, { pinned: !fav.pinned }))}
                          >
                            <Pin size={11} />
                          </button>
                          <button
                            type="button"
                            className="sd-mini-btn"
                            onClick={() => openEditFavorite(fav)}
                          >
                            <PenLine size={11} />
                          </button>
                          <button
                            type="button"
                            className="sd-mini-btn"
                            onClick={() => void handleCopyText(fav.content)}
                          >
                            <Copy size={11} />
                          </button>
                          <button
                            type="button"
                            className="sd-mini-btn sd-btn-danger"
                            onClick={() => {
                              setState(removeFavorite(fav.id));
                              notify("已移除收藏");
                            }}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>
                      </div>
                    </article>
                  ))
                )}
              </>
            )}

            {tab === "floors" && selectedChar && (
              <>
                <div className="sd-controls">
                  <div className="sd-search-row">
                    <div className="sd-input-wrap">
                      <Search size={14} />
                      <input
                        value={floorQuery}
                        onChange={e => {
                          setFloorQuery(e.target.value);
                          setFloorLimit(FLOOR_PAGE_SIZE);
                        }}
                        placeholder="检索对话正文或会话名"
                      />
                      {floorQuery && (
                        <button type="button" onClick={() => setFloorQuery("")} aria-label="清空搜索">
                          <X size={13} />
                        </button>
                      )}
                    </div>
                    <input
                      className="sd-floor-jump"
                      value={floorJump}
                      onChange={e => {
                        setFloorJump(e.target.value);
                        setFloorLimit(FLOOR_PAGE_SIZE);
                      }}
                      placeholder="#楼层"
                      inputMode="numeric"
                    />
                  </div>

                  <div className="sd-chip-row">
                    {([["all", "全部"], ["direct", "私聊"], ["group", "群聊"]] as const).map(([v, label]) => (
                      <button
                        key={v}
                        type="button"
                        className={`sd-pill${floorScope === v ? " active" : ""}`}
                        onClick={() => {
                          setFloorScope(v);
                          setFloorLimit(FLOOR_PAGE_SIZE);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                    {([["all", "双方"], ["assistant", "角色"], ["user", "我"]] as const).map(([v, label]) => (
                      <button
                        key={v}
                        type="button"
                        className={`sd-pill${floorRole === v ? " active" : ""}`}
                        onClick={() => {
                          setFloorRole(v);
                          setFloorLimit(FLOOR_PAGE_SIZE);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                    <button
                      type="button"
                      className={`sd-pill${floorOnlyFav ? " active" : ""}`}
                      onClick={() => setFloorOnlyFav(v => !v)}
                    >
                      仅看收藏
                    </button>
                    <button
                      type="button"
                      className="sd-pill"
                      onClick={() => setFloorSort(s => (s === "desc" ? "asc" : s === "asc" ? "tokens" : "desc"))}
                    >
                      {floorSort === "desc" ? "最新优先" : floorSort === "asc" ? "最早优先" : "Token 最多"}
                    </button>
                  </div>

                  {availableMediaTypes.length > 1 && (
                    <div className="sd-chip-row">
                      <button
                        type="button"
                        className={`sd-pill${floorMedia === "all" ? " active" : ""}`}
                        onClick={() => setFloorMedia("all")}
                      >
                        全部类型
                      </button>
                      {availableMediaTypes.slice(0, 6).map(m => (
                        <button
                          key={m.type}
                          type="button"
                          className={`sd-pill${floorMedia === m.type ? " active" : ""}`}
                          onClick={() => setFloorMedia(m.type)}
                        >
                          {m.label} {m.count}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="sd-section-head">
                  <span className="sd-section-note">共匹配 {filteredFloors.length} 条楼层</span>
                </div>

                {visibleFloors.length === 0 ? (
                  <div className="sd-empty">当前筛选条件下没有匹配楼层。</div>
                ) : (
                  <>
                    {visibleFloors.map(floor => {
                      const saved = selectedBookmarkedIds.has(floor.messageId);
                      return (
                        <article key={floor.key} className="sd-item-card">
                          <div className="sd-item-head">
                            <div className="sd-item-meta">
                              <span className="sd-item-floor">#{floor.floorIndex}</span>
                              <span className="sd-item-sender">{floor.senderName}</span>
                              <span>{floor.sessionLabel}</span>
                              {floor.isGroup && <span>群聊</span>}
                            </div>
                            <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                              <button
                                type="button"
                                className={`sd-mini-btn${saved ? " active" : ""}`}
                                onClick={() => handleToggleFloorFavorite(floor)}
                              >
                                <Bookmark size={11} />
                                <span>{saved ? "已藏" : "收藏"}</span>
                              </button>
                              <button
                                type="button"
                                className="sd-mini-btn"
                                style={{ color: "var(--c-danger, #dc2626)" }}
                                onClick={() => {
                                  if (!window.confirm(`确定删除 #${floor.floorIndex} 这条聊天记录？删除后不可恢复，星球成长值会同步重算。`)) return;
                                  deleteChatMessage(floor.messageId);
                                  setRefreshTick(t => t + 1);
                                  notify(`已删除 #${floor.floorIndex}（约 ${floor.tokenCount} tok）`);
                                }}
                              >
                                <Trash2 size={11} />
                                <span>删</span>
                              </button>
                            </div>
                          </div>
                          <div className="sd-item-body">{floor.text}</div>
                          <div className="sd-item-foot">
                            <span>{formatDateTime(floor.createdAt)}</span>
                            <span>{floor.charCount} 字 · ≈{floor.tokenCount} tok</span>
                          </div>
                        </article>
                      );
                    })}
                    {filteredFloors.length > visibleFloors.length && (
                      <button
                        type="button"
                        className="sd-btn"
                        style={{ width: "100%" }}
                        onClick={() => setFloorLimit(n => n + FLOOR_PAGE_SIZE)}
                      >
                        加载更多（剩余 {filteredFloors.length - visibleFloors.length} 条）
                      </button>
                    )}
                  </>
                )}
              </>
            )}

            {tab === "stats" && selectedChar && selectedSummary && selectedPlanet && selectedGrowth && (
              <>
                <section className="sd-card">
                  <div className="sd-section-head">
                    <span className="sd-section-title">星历热力图 · {monthHeatmap.label}</span>
                    <span className="sd-section-note">高活跃/收藏日显现微星</span>
                  </div>
                  <div className="sd-heatmap-week">
                    {["一", "二", "三", "四", "五", "六", "日"].map(d => <span key={d}>{d}</span>)}
                  </div>
                  <div className="sd-heatmap-grid">
                    {monthHeatmap.cells.map(cell => {
                      if (cell.level < 0 || !cell.iso) {
                        return <div key={cell.key} className="sd-hm-cell empty" />;
                      }
                      const showPlanet = cell.level >= 3 || cell.favCount > 0;
                      const isSel = selectedHmDay === cell.iso;
                      return (
                        <button
                          key={cell.key}
                          type="button"
                          className={`sd-hm-cell${cell.level > 0 ? ` lv${cell.level}` : ""}${isSel ? " active" : ""}`}
                          onClick={() => setSelectedHmDay(prev => (prev === cell.iso ? null : cell.iso ?? null))}
                          title={`${cell.iso} · ${cell.count} 条消息${cell.favCount > 0 ? ` · ${cell.favCount} 收藏` : ""}`}
                        >
                          {showPlanet ? (
                            <PixelPlanetThumb
                              seed={(selectedPlanet.seed + (cell.day || 1) * 131) >>> 0}
                              stage={cell.favCount > 0 ? Math.max(3, selectedGrowth.stage) : Math.min(4, cell.level + 1)}
                              size={20}
                            />
                          ) : (
                            <span>{cell.day}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  {selectedHmDay && (() => {
                    const cell = monthHeatmap.cells.find(c => c.iso === selectedHmDay);
                    if (!cell) return null;
                    return (
                      <div className="sd-hm-detail">
                        <span>{selectedHmDay} · 消息 {cell.count} 条 · 收藏 {cell.favCount} 条</span>
                        <button type="button" className="sd-section-note" onClick={() => setSelectedHmDay(null)}>收起</button>
                      </div>
                    );
                  })()}
                </section>

                <section className="sd-card">
                  <div className="sd-section-head">
                    <span className="sd-section-title">{selectedChar.name} · 楼层统计</span>
                    <span className="sd-section-note">
                      私聊 {selectedSummary.directSessionCount} · 群聊 {selectedSummary.groupSessionCount}
                    </span>
                  </div>
                  <div className="sd-grid-3">
                    <div className="sd-stat-tile">
                      <div className="sd-stat-value">{selectedSummary.growthMessageCount}</div>
                      <div className="sd-stat-label">总楼层</div>
                    </div>
                    <div className="sd-stat-tile">
                      <div className="sd-stat-value">{selectedSummary.assistantMessageCount}</div>
                      <div className="sd-stat-label">角色发言</div>
                    </div>
                    <div className="sd-stat-tile">
                      <div className="sd-stat-value">{selectedSummary.userMessageCount}</div>
                      <div className="sd-stat-label">我的发言</div>
                    </div>
                  </div>
                  <div className="sd-grid-3" style={{ marginTop: 8 }}>
                    <div className="sd-stat-tile">
                      <div className="sd-stat-value">{selectedSummary.totalCharCount}</div>
                      <div className="sd-stat-label">累计字数</div>
                    </div>
                    <div className="sd-stat-tile">
                      <div className="sd-stat-value">{selectedSummary.activeDays}</div>
                      <div className="sd-stat-label">活跃天数</div>
                    </div>
                    <div className="sd-stat-tile">
                      <div className="sd-stat-value">{favoriteCountByChar.get(selectedChar.id) ?? 0}</div>
                      <div className="sd-stat-label">收藏数</div>
                    </div>
                  </div>
                  <div className="sd-grid-3" style={{ marginTop: 8 }}>
                    {(() => {
                      const hasFirstMet = Boolean(selectedPlanet.firstMetAt);
                      const isFirstMetMode = hasFirstMet && selectedPlanet.companionDateMode === "first_met";
                      const displayDate = isFirstMetMode
                        ? (selectedPlanet.firstMetAt ?? "--")
                        : formatShortDate(selectedSummary.firstMessageAt);
                      return (
                        <div
                          role="button"
                          tabIndex={0}
                          className="sd-stat-tile sd-stat-tile-interactive"
                          style={isFirstMetMode ? { borderColor: "var(--c-text-title)" } : undefined}
                          onClick={handleToggleCompanionDateTile}
                          onKeyDown={e => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              handleToggleCompanionDateTile();
                            }
                          }}
                          aria-label={hasFirstMet ? "点击切换首次对话与首次相遇" : "点击设置首次相遇日期"}
                        >
                          <div className="sd-stat-value" style={{ fontSize: "calc(13px * var(--app-text-scale, 1))" }}>
                            {displayDate}
                          </div>
                          <div className="sd-stat-label-row">
                            <span>{isFirstMetMode ? "首次相遇" : "首次对话"}</span>
                            <button
                              type="button"
                              className="sd-stat-inline-edit"
                              aria-label={hasFirstMet ? "修改首次相遇日期" : "设置首次相遇日期"}
                              onClick={e => {
                                e.stopPropagation();
                                openFirstMetModal();
                              }}
                            >
                              <PenLine size={11} />
                            </button>
                          </div>
                          <div className="sd-stat-sub">
                            {hasFirstMet
                              ? (isFirstMetMode ? "点切首次对话" : "点切首次相遇")
                              : "点设首次相遇"}
                          </div>
                        </div>
                      );
                    })()}
                    <div className="sd-stat-tile">
                      <div className="sd-stat-value" style={{ fontSize: "calc(13px * var(--app-text-scale, 1))" }}>
                        {formatShortDate(selectedSummary.lastMessageAt)}
                      </div>
                      <div className="sd-stat-label">最近对话</div>
                    </div>
                    <button
                      type="button"
                      className="sd-stat-tile"
                      style={{ textAlign: "left", cursor: "pointer", borderColor: "var(--c-text-title)" }}
                      onClick={() => setTokenDistOpen(true)}
                    >
                      <div className="sd-stat-value" style={{ fontSize: "calc(13px * var(--app-text-scale, 1))" }}>
                        ≈{selectedSummary.totalTokenCount.toLocaleString("zh-CN")}
                      </div>
                      <div className="sd-stat-label">估算 Token · 点看分布</div>
                    </button>
                  </div>
                </section>

                <section className="sd-card">
                  <div className="sd-section-head">
                    <span className="sd-section-title">星环总结</span>
                    <span className="sd-section-note">
                      {(() => {
                        const count = bistroState.summaries.filter(s => s.characterId === selectedChar.id).length;
                        return count > 0 ? `已留档 ${count} 份 · 默认 0 Token` : "速览 0 Token · 可选 AI";
                      })()}
                    </span>
                  </div>
                  <button type="button" className="sd-btn" style={{ width: "100%" }} onClick={() => setRingSummaryOpen(true)}>
                    <Sparkles size={14} />
                    <span>打开星环总结</span>
                  </button>
                </section>

                <section className="sd-card">
                  <div className="sd-section-head">
                    <span className="sd-section-title">陪伴活跃计时</span>
                    <span className="sd-section-note">每 {FOCUS_MINUTES_PER_POINT} 分钟 +1 养料</span>
                  </div>
                  <div className="sd-grid-2">
                    <div className="sd-stat-tile">
                      <div className="sd-stat-value">{formatMinutes(state.focusActiveMinutes)}</div>
                      <div className="sd-stat-label">累计前台陪伴</div>
                    </div>
                    <div className="sd-stat-tile">
                      <div className="sd-stat-value">{formatMinutes(state.focusTodayMinutes)}</div>
                      <div className="sd-stat-label">今日前台陪伴</div>
                    </div>
                  </div>
                  <p className="sd-desc" style={{ display: "flex", alignItems: "center", gap: 5 }}>
                    <Clock size={12} />
                    <span>仅在页面可见且 90 秒内有操作时计入，后台挂机不累加。</span>
                  </p>
                </section>

                <section className="sd-card">
                  <div className="sd-section-head">
                    <span className="sd-section-title">24 小时对话分布</span>
                    <span className="sd-section-note">按消息本地时间</span>
                  </div>
                  <div className="sd-bars" aria-label="24 小时分布柱状图">
                    {selectedSummary.hourlyDistribution.map((count, hour) => (
                      <div key={hour} className="sd-bar-col" title={`${hour}:00 · ${count} 条`}>
                        <div
                          className="sd-bar-fill"
                          style={{ height: `${Math.max(4, Math.round((count / maxHourCount) * 100))}%`, opacity: count > 0 ? 0.85 : 0.16 }}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="sd-bar-axis">
                    <span>00</span>
                    <span>06</span>
                    <span>12</span>
                    <span>18</span>
                    <span>23</span>
                  </div>
                </section>

                <section className="sd-card">
                  <div className="sd-section-head">
                    <span className="sd-section-title">消息类型构成</span>
                    <span className="sd-section-note">{selectedSummary.mediaCounts.length} 类</span>
                  </div>
                  {selectedSummary.mediaCounts.length === 0 ? (
                    <div className="sd-empty" style={{ padding: "16px 12px" }}>暂无消息记录</div>
                  ) : (
                    selectedSummary.mediaCounts.map(item => (
                      <div key={item.type} className="sd-media-row">
                        <span className="sd-media-label">{item.label}</span>
                        <div className="sd-media-track">
                          <div
                            className="sd-media-fill"
                            style={{ width: `${Math.max(3, Math.round((item.count / maxMediaCount) * 100))}%` }}
                          />
                        </div>
                        <span className="sd-media-count">{item.count}</span>
                      </div>
                    ))
                  )}
                </section>
              </>
            )}
          </>
        )}
      </main>

      <nav className="sd-nav" aria-label="栖星导航">
        <button type="button" className={tab === "planet" ? "active" : ""} onClick={() => setTab("planet")}>
          <Globe size={18} />
          <span>星球</span>
        </button>
        <button type="button" className={tab === "favorites" ? "active" : ""} onClick={() => setTab("favorites")}>
          <Bookmark size={18} />
          <span>收藏</span>
        </button>
        <button type="button" className={tab === "floors" ? "active" : ""} onClick={() => setTab("floors")}>
          <Layers size={18} />
          <span>楼层</span>
        </button>
        <button type="button" className={tab === "stats" ? "active" : ""} onClick={() => setTab("stats")}>
          <BarChart2 size={18} />
          <span>统计</span>
        </button>
      </nav>

      {firstMetOpen && selectedChar && selectedPlanet && (
        <div className="sd-overlay" onClick={() => setFirstMetOpen(false)}>
          <div className="sd-modal" onClick={e => e.stopPropagation()}>
            <div className="sd-modal-head">
              <h3>设置首次相遇日期</h3>
              <button type="button" className="sd-icon-btn" onClick={() => setFirstMetOpen(false)} aria-label="关闭">
                <X size={16} />
              </button>
            </div>
            <div className="sd-modal-body">
              <div className="sd-field">
                <label htmlFor="sd-first-met-date">
                  在其他平台相遇的日期（设置后可在统计卡片点击切换「首次对话 / 首次相遇」）
                </label>
                <input
                  id="sd-first-met-date"
                  type="date"
                  max={todayDateKey}
                  value={firstMetDraft}
                  onChange={e => setFirstMetDraft(e.target.value)}
                />
              </div>
              {(() => {
                const previewMs = parseLocalDateKeyMs(firstMetDraft);
                if (Number.isNaN(previewMs) || firstMetDraft > todayDateKey) return null;
                const previewDays = Math.max(1, Math.floor((Date.now() - previewMs) / 86_400_000) + 1);
                return (
                  <div className="sd-wb-hint">
                    切换为「首次相遇」后，相伴天数将按此日期显示为：相伴第 {previewDays} 天（不改动聊天记录与星球成长值）。
                  </div>
                );
              })()}
            </div>
            <div className="sd-modal-foot" style={{ justifyContent: selectedPlanet.firstMetAt ? "space-between" : "flex-end" }}>
              {selectedPlanet.firstMetAt && (
                <button type="button" className="sd-btn sd-btn-compact sd-btn-danger" onClick={clearFirstMetDate}>
                  恢复默认
                </button>
              )}
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" className="sd-btn sd-btn-compact" onClick={() => setFirstMetOpen(false)}>取消</button>
                <button type="button" className="sd-btn sd-btn-compact sd-btn-primary" onClick={saveFirstMetModal}>保存</button>
              </div>
            </div>
          </div>
        </div>
      )}

      {renameOpen && selectedChar && (
        <div className="sd-overlay" onClick={() => setRenameOpen(false)}>
          <div className="sd-modal" onClick={e => e.stopPropagation()}>
            <div className="sd-modal-head">
              <h3>重命名星球</h3>
              <button type="button" className="sd-icon-btn" onClick={() => setRenameOpen(false)} aria-label="关闭">
                <X size={16} />
              </button>
            </div>
            <div className="sd-modal-body">
              <div className="sd-field">
                <label htmlFor="sd-planet-rename">星球名称（留空恢复默认）</label>
                <input
                  id="sd-planet-rename"
                  value={renameDraft}
                  onChange={e => setRenameDraft(e.target.value)}
                  maxLength={24}
                  placeholder={`${selectedChar.name} · 星`}
                />
              </div>
            </div>
            <div className="sd-modal-foot">
              <button type="button" className="sd-btn sd-btn-compact" onClick={() => setRenameOpen(false)}>取消</button>
              <button type="button" className="sd-btn sd-btn-compact sd-btn-primary" onClick={saveRenameModal}>保存</button>
            </div>
          </div>
        </div>
      )}

      {charSwitchOpen && (
        <div className="sd-overlay" onClick={() => setCharSwitchOpen(false)}>
          <div className="sd-modal sd-modal-tall" onClick={e => e.stopPropagation()}>
            <div className="sd-modal-head">
              <h3>切换观测角色</h3>
              <button type="button" className="sd-icon-btn" onClick={() => setCharSwitchOpen(false)} aria-label="关闭">
                <X size={16} />
              </button>
            </div>
            <div className="sd-modal-body sd-modal-scroll">
              {characters.map(char => {
                const profile = getOrCreatePlanetProfile(state, char.id);
                const idx = allIndexes.get(char.id);
                const g = computePlanetGrowth({
                  messageCount: idx?.summary.growthMessageCount ?? 0,
                  favoriteCount: favoriteCountByChar.get(char.id) ?? 0,
                  focusMinutes: state.focusActiveMinutes,
                });
                const genome = describePlanetGenome(profile.seed, { paletteSeed: profile.paletteSeed });
                const active = selectedChar?.id === char.id;
                return (
                  <button
                    key={char.id}
                    type="button"
                    className={`sd-char-option${active ? " active" : ""}`}
                    onClick={() => {
                      setSelectedCharId(char.id);
                      setPreviewStage(null);
                      setSelectedHmDay(null);
                      setFloorLimit(FLOOR_PAGE_SIZE);
                      setFloorMedia("all");
                      setCharSwitchOpen(false);
                      setBriefedInSession(false);
                      setExpandedChronicleId(null);
                      setStoryExpanded(false);
                    }}
                  >
                    <PixelPlanetThumb seed={profile.seed} stage={g.stage} size={36} renderOptions={{ paletteSeed: profile.paletteSeed }} customSprite={profile.customSprite} />
                    <div className="sd-char-option-meta">
                      <div className="sd-char-option-name">{profile.alias || char.name}</div>
                      <div className="sd-char-option-sub">
                        {char.name} · 阶段 {g.stage} {g.stageLabel} · {profile.customSprite ? profile.customSprite.label : genome.archetypeLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {chronicleOpen && selectedChar && selectedPlanet && cityMetrics && (
        <div className="sd-overlay" onClick={() => setChronicleOpen(false)}>
          <div className="sd-modal sd-modal-tall" onClick={e => e.stopPropagation()}>
            <div className="sd-modal-head">
              <h3>世界大事件记</h3>
              <div className="sd-modal-head-actions">
                <button
                  type="button"
                  className={`sd-wb-toggle-btn${worldBookOpen || (selectedPlanet.worldBookIds?.length ?? 0) > 0 ? " active" : ""}`}
                  onClick={() => setWorldBookOpen(v => !v)}
                >
                  <BookOpen size={12} />
                  <span>
                    世界书{(selectedPlanet.worldBookIds?.length ?? 0) > 0 ? ` ${selectedPlanet.worldBookIds?.length}` : ""}
                  </span>
                </button>
                <button type="button" className="sd-icon-btn" onClick={() => setChronicleOpen(false)} aria-label="关闭">
                  <X size={16} />
                </button>
              </div>
            </div>
            <div className="sd-modal-body sd-modal-scroll">
              {worldBookOpen && (
                <div className="sd-wb-panel">
                  <div className="sd-wb-hint">
                    勾选要装配的世界书（0 Token 本地提取风味词条，仅用于叙事添头，不改原世界书与聊天记录）
                  </div>
                  {worldBookOptions.length === 0 ? (
                    <div className="sd-wb-hint">当前还没有创建世界书。</div>
                  ) : (
                    <div className="sd-wb-list">
                      {worldBookOptions.map(book => {
                        const checked = (selectedPlanet.worldBookIds ?? []).includes(book.id);
                        return (
                          <label key={book.id} className="sd-wb-item">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => handleToggleWorldBook(book.id)}
                            />
                            <span className="sd-wb-item-name">{book.name}</span>
                            <span className="sd-wb-item-count">{book.entryCount} 条</span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="sd-compact-metrics">
                <div className="sd-compact-metrics-top">
                  <span>相伴 D+{cityMetrics.companionDays} · {cityMetrics.activityLabel}</span>
                  <span>人口 {cityMetrics.populationLabel}</span>
                </div>
                <div className="sd-compact-metrics-sub">
                  <span>生态 {cityMetrics.ecology}% · 能源 {cityMetrics.energy}% · 幸福 {cityMetrics.happiness}%</span>
                  <span>余料 {surplusNourishment} · 星尘 {selectedPlanet.stardust ?? 0}</span>
                </div>
              </div>

              <div className="sd-drawer-tabs" role="tablist">
                {([
                  ["brief", "简报"],
                  ["city", `城邦${pendingChoicesForChar.length + residentRequestsForChar.length > 0 ? ` (${pendingChoicesForChar.length + residentRequestsForChar.length})` : ""}`],
                  ["evo", "演化"],
                ] as const).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    className={`sd-drawer-tab${drawerTab === id ? " active" : ""}`}
                    onClick={() => setDrawerTab(id)}
                  >
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              {drawerTab === "brief" && (
                <>
                  <div className="sd-weather-bar">
                    <button
                      type="button"
                      className="sd-weather-line"
                      onClick={() => setWeatherPanelOpen(v => !v)}
                    >
                      <span>
                        节气：{almanac.solarTerm.name} · 天气：{effectiveWeather.cityName ? `${effectiveWeather.cityName} ` : ""}{effectiveWeather.label}{effectiveWeather.tempC !== undefined ? ` ${effectiveWeather.tempC}°C` : ""}
                      </span>
                      <span className="sd-section-note">
                        {weatherPanelOpen ? "收起 ▴" : state.weatherPrefs?.enabled ? "已同步 ▾" : "同步 ▾"}
                      </span>
                    </button>
                    {weatherPanelOpen && (
                      <>
                        <div className="sd-weather-row">
                          <span className="sd-wb-hint">Open-Meteo 免 Key 实时天气</span>
                          <button
                            type="button"
                            className={`sd-pill${state.weatherPrefs?.enabled ? " active" : ""}`}
                            onClick={handleToggleWeatherSync}
                            disabled={weatherLoading}
                          >
                            {weatherLoading ? "同步中…" : state.weatherPrefs?.enabled ? "已开启" : "未开启"}
                          </button>
                        </div>
                        {state.weatherPrefs?.enabled && (
                          <>
                            <div className="sd-weather-row">
                              <input
                                className="sd-city-input"
                                value={cityInput}
                                onChange={e => setCityInput(e.target.value)}
                                placeholder={state.weatherPrefs.cityName ? `当前：${state.weatherPrefs.cityName}` : "输入城市名"}
                              />
                              <button type="button" className="sd-pill" onClick={() => void handleApplyCityQuery()} disabled={weatherLoading}>
                                切换
                              </button>
                              <button type="button" className="sd-pill" onClick={handleGeoWeather} disabled={weatherLoading}>
                                定位
                              </button>
                            </div>
                            <div className="sd-chip-row">
                              {PRESET_CITIES.map(city => (
                                <button
                                  key={city.name}
                                  type="button"
                                  className={`sd-pill${state.weatherPrefs?.cityName === city.name ? " active" : ""}`}
                                  onClick={() => {
                                    setState(updateWeatherPrefs({ enabled: true, cityName: city.name, lat: city.lat, lon: city.lon }));
                                    void refreshLiveWeather(city.lat, city.lon, city.name, false);
                                  }}
                                >
                                  {city.name}
                                </button>
                              ))}
                            </div>
                          </>
                        )}
                      </>
                    )}
                  </div>

                  {savedChroniclesForChar.slice(0, 6).map(rec => {
                    const expanded = expandedChronicleId === rec.id;
                    return (
                      <div key={rec.id} className="sd-chronicle-item">
                        <button
                          type="button"
                          className="sd-chronicle-toggle"
                          onClick={() => setExpandedChronicleId(expanded ? null : rec.id)}
                        >
                          <div className="sd-chronicle-head" style={{ width: "100%" }}>
                            <span>{rec.title}</span>
                            <span className="sd-tag">{rec.badge}</span>
                          </div>
                          <div className="sd-chronicle-body">{rec.summary}</div>
                          <div className="sd-chronicle-foot">
                            <span>{formatDateTime(rec.createdAt)}</span>
                            <span>{expanded ? "收起 ▴" : "展开全文（300+字） ▾"}</span>
                          </div>
                        </button>
                        {expanded && <div className="sd-chronicle-detail">{rec.expandedDetail}</div>}
                      </div>
                    );
                  })}

                  {chronicles.filter(c => c.kind !== "stage").map(item => {
                    const expanded = expandedChronicleId === item.id;
                    return (
                      <div key={item.id} className="sd-chronicle-item">
                        <button
                          type="button"
                          className="sd-chronicle-toggle"
                          onClick={() => setExpandedChronicleId(expanded ? null : item.id)}
                        >
                          <div className="sd-chronicle-head" style={{ width: "100%" }}>
                            <span>{item.title}</span>
                            <span className="sd-tag">{item.badge}</span>
                          </div>
                          <div className="sd-chronicle-body">{item.detail}</div>
                          <div className="sd-chronicle-foot">
                            <span>点击阅读完整叙事</span>
                            <span>{expanded ? "收起 ▴" : "展开全文（300+字） ▾"}</span>
                          </div>
                        </button>
                        {expanded && <div className="sd-chronicle-detail">{item.expandedDetail}</div>}
                      </div>
                    );
                  })}
                </>
              )}

              {drawerTab === "city" && (
                <>
                  <div className="sd-wb-hint">
                    城邦小互动只是添头：居民需求消耗的是独立「闲置余料」（当前 {surplusNourishment}），绝不扣减真实聊天数、收藏数或成长阶段。
                  </div>

                  <label className="sdb-check-row" style={{ padding: "6px 9px", borderRadius: 9, border: "1px solid var(--c-card-border)", background: "var(--c-card)" }}>
                    <input
                      type="checkbox"
                      checked={bistroState.worldEventUseAi === true}
                      onChange={e => setBistroState(setBistroPrefs({ worldEventUseAi: e.target.checked }))}
                    />
                    <span>推演时调取 API（不重样，约 ≈{worldEventEstTokens} tok/次）</span>
                  </label>

                  <div className="sd-district-grid">
                    {CITY_DISTRICTS.map(dist => (
                      <button
                        key={dist.id}
                        type="button"
                        className="sd-district-btn"
                        disabled={worldEventAiLoading}
                        onClick={() => void handleObserveDistrict(dist.id)}
                      >
                        {worldEventAiLoading ? "观测中…" : dist.name}
                      </button>
                    ))}
                  </div>

                  {residentRequestsForChar.map(req => (
                    <div key={req.id} className="sd-req-card">
                      <div className="sd-req-head">
                        <span>居民需求 · {req.title}</span>
                        <span className="sd-tag">{req.district}</span>
                      </div>
                      <div className="sd-req-quote">「{req.quote}」—— {req.speaker}</div>
                      <div className="sd-req-foot">
                        <span className="sd-req-meta">需余料 {req.cost} · 回赠星尘 +{req.rewardDust}</span>
                        <button
                          type="button"
                          className="sd-btn sd-btn-compact sd-btn-primary"
                          onClick={() => handleFulfillRequest(req.id)}
                          disabled={surplusNourishment < req.cost}
                        >
                          拨付
                        </button>
                      </div>
                    </div>
                  ))}

                  {pendingChoicesForChar.map(choice => (
                    <div key={choice.id} className="sd-choice-card">
                      <div className="sd-req-head">
                        <span>小抉择 · {choice.title}</span>
                        <span className="sd-tag">待拍板</span>
                      </div>
                      <div className="sd-req-quote">{choice.prompt}</div>
                      <div className="sd-choice-actions">
                        <button type="button" className="sd-choice-btn" onClick={() => handleResolveChoice(choice.id, "a")}>
                          <strong>{choice.optionA.label}</strong>
                          <span>{choice.optionA.effect}</span>
                        </button>
                        <button type="button" className="sd-choice-btn" onClick={() => handleResolveChoice(choice.id, "b")}>
                          <strong>{choice.optionB.label}</strong>
                          <span>{choice.optionB.effect}</span>
                        </button>
                      </div>
                    </div>
                  ))}

                  {savedChroniclesForChar.filter(r => r.kind === "city" || r.kind === "chain" || r.kind === "choice" || r.kind === "request").length === 0 ? (
                    <div className="sd-empty" style={{ padding: "16px 10px" }}>
                      点上方任意城区，即可 0 Token 观测一则 300+ 字奇闻，并可能触发连载、小抉择或居民需求。
                    </div>
                  ) : (
                    savedChroniclesForChar
                      .filter(r => r.kind === "city" || r.kind === "chain" || r.kind === "choice" || r.kind === "request")
                      .slice(0, 12)
                      .map(rec => {
                        const expanded = expandedChronicleId === rec.id;
                        return (
                          <div key={rec.id} className="sd-chronicle-item">
                            <button
                              type="button"
                              className="sd-chronicle-toggle"
                              onClick={() => setExpandedChronicleId(expanded ? null : rec.id)}
                            >
                              <div className="sd-chronicle-head" style={{ width: "100%" }}>
                                <span>{rec.title}</span>
                                <span className="sd-tag">{rec.badge}</span>
                              </div>
                              <div className="sd-chronicle-body">{rec.summary}</div>
                              <div className="sd-chronicle-foot">
                                <span>{formatDateTime(rec.createdAt)}</span>
                                <span>{expanded ? "收起 ▴" : "展开全文（300+字） ▾"}</span>
                              </div>
                            </button>
                            {expanded && <div className="sd-chronicle-detail">{rec.expandedDetail}</div>}
                          </div>
                        );
                      })
                  )}
                </>
              )}

              {drawerTab === "evo" && (
                chronicles.filter(c => c.kind === "stage").map(item => {
                  const expanded = expandedChronicleId === item.id;
                  return (
                    <div key={item.id} className="sd-chronicle-item">
                      <button
                        type="button"
                        className="sd-chronicle-toggle"
                        onClick={() => setExpandedChronicleId(expanded ? null : item.id)}
                      >
                        <div className="sd-chronicle-head" style={{ width: "100%" }}>
                          <span>{item.title}</span>
                          <span className="sd-tag">{item.badge}</span>
                        </div>
                        <div className="sd-chronicle-body">{item.detail}</div>
                        <div className="sd-chronicle-foot">
                          <span>点击展开阶段演化故事</span>
                          <span>{expanded ? "收起 ▴" : "展开全文（300+字） ▾"}</span>
                        </div>
                      </button>
                      {expanded && <div className="sd-chronicle-detail">{item.expandedDetail}</div>}
                      {item.stageHint !== undefined && (
                        <button
                          type="button"
                          className="sd-section-note"
                          style={{ alignSelf: "flex-start", marginTop: 4 }}
                          onClick={() => {
                            setPreviewStage(item.stageHint ?? null);
                            setPlanetSubTab("story");
                            setStoryExpanded(true);
                            setChronicleOpen(false);
                          }}
                        >
                          在主画布回放阶段 {item.stageHint}
                        </button>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {spriteInfoOpen && selectedChar && selectedPlanet && selectedPlanet.customSprite && (
        <div className="sd-overlay" onClick={() => setSpriteInfoOpen(false)}>
          <div className="sd-modal" onClick={e => e.stopPropagation()}>
            <div className="sd-modal-head">
              <h3>角色自定 · {selectedPlanet.customSprite.label}</h3>
              <button type="button" className="sd-icon-btn" onClick={() => setSpriteInfoOpen(false)} aria-label="关闭">
                <X size={16} />
              </button>
            </div>
            <div className="sd-modal-body">
              <div style={{ display: "flex", justifyContent: "center", padding: "6px 0" }}>
                <img
                  src={selectedPlanet.customSprite.dataUrl}
                  alt={selectedPlanet.customSprite.label}
                  className="sd-pixel"
                  style={{ width: 96, height: 96, objectFit: "contain" }}
                />
              </div>
              {selectedPlanet.customSprite.reason && (
                <div className="sd-chronicle-item">
                  <div className="sd-chronicle-head">
                    <span>{selectedChar.name} 留下的理由</span>
                  </div>
                  <div className="sd-chronicle-body">{selectedPlanet.customSprite.reason}</div>
                </div>
              )}
              {selectedPlanet.customSprite.description && (
                <div className="sd-wb-hint">造型描述：{selectedPlanet.customSprite.description}</div>
              )}
            </div>
            <div className="sd-modal-foot">
              <button type="button" className="sd-btn sd-btn-compact" onClick={() => setSpriteInfoOpen(false)}>关闭</button>
              <button type="button" className="sd-btn sd-btn-compact" onClick={handleRestorePlanetFromSprite}>还原为星球</button>
            </div>
          </div>
        </div>
      )}

      {selectedChar && selectedPlanet && selectedSummary && (
        <StardwellRingSummaryModal
          open={ringSummaryOpen}
          onClose={() => setRingSummaryOpen(false)}
          onNotice={notify}
          character={selectedChar}
          planetName={selectedPlanet.alias || `${selectedChar.name} · 星`}
          summary={selectedSummary}
          floors={selectedFloors}
          favorites={state.favorites}
          worldBookHint={activeWorldBookFlavor.bookNames.join("、") || undefined}
        />
      )}

      {tokenDistOpen && selectedChar && selectedSummary && (
        <div className="sd-overlay" onClick={() => setTokenDistOpen(false)}>
          <div className="sd-modal sd-modal-tall" onClick={e => e.stopPropagation()}>
            <div className="sd-modal-head">
              <h3>{selectedChar.name} · Token 分布</h3>
              <button type="button" className="sd-icon-btn" onClick={() => setTokenDistOpen(false)} aria-label="关闭">
                <X size={16} />
              </button>
            </div>
            <div className="sd-modal-body sd-modal-scroll">
              {(() => {
                const totalTok = Math.max(0, selectedSummary.totalTokenCount);
                let assistantTok = 0;
                let userTok = 0;
                let directTok = 0;
                let groupTok = 0;
                const mediaTokMap = new Map<string, { label: string; tokens: number; count: number }>();
                const sessionTokMap = new Map<string, { label: string; isGroup: boolean; tokens: number; count: number }>();
                for (const floor of selectedFloors) {
                  if (floor.role === "assistant") assistantTok += floor.tokenCount;
                  else if (floor.role === "user") userTok += floor.tokenCount;
                  if (floor.isGroup) groupTok += floor.tokenCount;
                  else directTok += floor.tokenCount;
                  const prevMedia = mediaTokMap.get(floor.mediaType) ?? { label: floor.mediaType, tokens: 0, count: 0 };
                  mediaTokMap.set(floor.mediaType, { label: prevMedia.label, tokens: prevMedia.tokens + floor.tokenCount, count: prevMedia.count + 1 });
                  const prevSess = sessionTokMap.get(floor.sessionId) ?? { label: floor.sessionLabel, isGroup: floor.isGroup, tokens: 0, count: 0 };
                  sessionTokMap.set(floor.sessionId, { label: prevSess.label, isGroup: prevSess.isGroup, tokens: prevSess.tokens + floor.tokenCount, count: prevSess.count + 1 });
                }
                const mediaRows = Array.from(mediaTokMap.entries())
                  .map(([type, info]) => {
                    const matched = selectedSummary.mediaCounts.find(m => m.type === type);
                    return { type, label: matched?.label || info.label || "文字", tokens: info.tokens, count: info.count };
                  })
                  .sort((a, b) => b.tokens - a.tokens);
                const maxMediaTok = Math.max(1, mediaRows[0]?.tokens ?? 1);
                const sessionRows = Array.from(sessionTokMap.entries())
                  .map(([id, info]) => ({ id, ...info }))
                  .sort((a, b) => b.tokens - a.tokens);
                const maxSessionTok = Math.max(1, sessionRows[0]?.tokens ?? 1);
                const mediaTypeSet = new Set(["image", "media_file", "audio", "video"]);
                const getDisplayTok = (f: StardwellFloorItem) => f.tokenCount + (f.extraTextTokens ?? 0);
                const topFloors = [...selectedFloors]
                  .sort((a, b) => getDisplayTok(b) - getDisplayTok(a))
                  .slice(0, 20);
                const mediaFloors = selectedFloors
                  .filter(f => mediaTypeSet.has(f.mediaType) || f.hasMedia)
                  .sort((a, b) => {
                    const sizeDiff = (b.fileSize ?? 0) - (a.fileSize ?? 0);
                    if (sizeDiff !== 0) return sizeDiff;
                    const countDiff = (b.mediaCount ?? 0) - (a.mediaCount ?? 0);
                    if (countDiff !== 0) return countDiff;
                    return getDisplayTok(b) - getDisplayTok(a);
                  })
                  .slice(0, 20);
                const activeCleanupList = tokenTopScope === "media" ? mediaFloors : topFloors;
                const handleDeleteFromTokenModal = (floor: StardwellFloorItem) => {
                  const tokNote = floor.extraTextTokens
                    ? `正文 ≈${floor.tokenCount} tok，附件文本 ≈${floor.extraTextTokens} tok`
                    : `约 ${floor.tokenCount} tok`;
                  if (!window.confirm(`确定删除 #${floor.floorIndex}（${getMediaLabel(floor.mediaType)}，${tokNote}）？\n删除后将从原聊天记录中移除且不可恢复，星球成长值与 Token 统计会同步重算。`)) return;
                  deleteChatMessage(floor.messageId);
                  setRefreshTick(t => t + 1);
                  notify(`已删除 #${floor.floorIndex}（${tokNote}）`);
                };
                const pct = (val: number) => (totalTok > 0 ? Math.round((val / totalTok) * 100) : 0);

                return (
                  <>
                    <div className="sd-grid-2">
                      <div className="sd-stat-tile">
                        <div className="sd-stat-value">≈{totalTok.toLocaleString("zh-CN")}</div>
                        <div className="sd-stat-label">总估算 Token</div>
                      </div>
                      <div className="sd-stat-tile">
                        <div className="sd-stat-value">{selectedFloors.length > 0 ? Math.round(totalTok / selectedFloors.length) : 0}</div>
                        <div className="sd-stat-label">单楼层均值</div>
                      </div>
                    </div>

                    <div className="sd-grid-2">
                      <div className="sd-stat-tile">
                        <div className="sd-stat-value" style={{ fontSize: "calc(13px * var(--app-text-scale, 1))" }}>≈{assistantTok.toLocaleString("zh-CN")}</div>
                        <div className="sd-stat-label">角色发言 · {pct(assistantTok)}%</div>
                      </div>
                      <div className="sd-stat-tile">
                        <div className="sd-stat-value" style={{ fontSize: "calc(13px * var(--app-text-scale, 1))" }}>≈{userTok.toLocaleString("zh-CN")}</div>
                        <div className="sd-stat-label">我的发言 · {pct(userTok)}%</div>
                      </div>
                      <div className="sd-stat-tile">
                        <div className="sd-stat-value" style={{ fontSize: "calc(13px * var(--app-text-scale, 1))" }}>≈{directTok.toLocaleString("zh-CN")}</div>
                        <div className="sd-stat-label">私聊 · {pct(directTok)}%</div>
                      </div>
                      <div className="sd-stat-tile">
                        <div className="sd-stat-value" style={{ fontSize: "calc(13px * var(--app-text-scale, 1))" }}>≈{groupTok.toLocaleString("zh-CN")}</div>
                        <div className="sd-stat-label">群聊 · {pct(groupTok)}%</div>
                      </div>
                    </div>

                    {mediaRows.length > 0 && (
                      <div className="sd-chronicle-item">
                        <div className="sd-section-head">
                          <span className="sd-section-title">按消息类型</span>
                          <span className="sd-section-note">{mediaRows.length} 类</span>
                        </div>
                        {mediaRows.map(item => (
                          <div key={item.type} className="sd-media-row">
                            <span className="sd-media-label">{item.label}</span>
                            <div className="sd-media-track">
                              <div
                                className="sd-media-fill"
                                style={{ width: `${Math.max(3, Math.round((item.tokens / maxMediaTok) * 100))}%` }}
                              />
                            </div>
                            <span className="sd-media-count" style={{ width: "auto", minWidth: 52, textAlign: "right" }}>≈{item.tokens.toLocaleString("zh-CN")}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {sessionRows.length > 0 && (
                      <div className="sd-chronicle-item">
                        <div className="sd-section-head">
                          <span className="sd-section-title">按会话占比</span>
                          <span className="sd-section-note">{sessionRows.length} 个会话</span>
                        </div>
                        {sessionRows.map(item => (
                          <div key={item.id} className="sd-media-row">
                            <span className="sd-media-label" title={item.label}>{item.label}{item.isGroup ? "（群）" : ""}</span>
                            <div className="sd-media-track">
                              <div
                                className="sd-media-fill"
                                style={{ width: `${Math.max(3, Math.round((item.tokens / maxSessionTok) * 100))}%` }}
                              />
                            </div>
                            <span className="sd-media-count" style={{ width: "auto", minWidth: 52, textAlign: "right" }}>≈{item.tokens.toLocaleString("zh-CN")}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    <div className="sd-chronicle-item">
                      <div className="sd-section-head">
                        <span className="sd-section-title">大占用清理</span>
                        <span className="sd-section-note">
                          {tokenTopScope === "media" ? `共 ${mediaFloors.length} 条（最多 20）` : `Top ${topFloors.length}`}
                        </span>
                      </div>
                      <div className="sd-chip-row" style={{ marginBottom: 4 }}>
                        <button
                          type="button"
                          className={`sd-pill${tokenTopScope === "tokens" ? " active" : ""}`}
                          onClick={() => setTokenTopScope("tokens")}
                        >
                          高 Token 长消息
                        </button>
                        <button
                          type="button"
                          className={`sd-pill${tokenTopScope === "media" ? " active" : ""}`}
                          onClick={() => setTokenTopScope("media")}
                        >
                          图片 / 附件
                        </button>
                      </div>
                      <div className="sd-wb-hint">
                        删除会直接移除原聊天记录中的对应消息；图片/音频本体不计入文字 Token（仅描述与抽取文本计入），媒体缓存由系统定期维护。
                      </div>
                      {activeCleanupList.length === 0 ? (
                        <div className="sd-empty" style={{ padding: "14px 10px" }}>
                          {tokenTopScope === "media" ? "当前角色没有图片或附件消息。" : "暂无可清理消息。"}
                        </div>
                      ) : (
                        activeCleanupList.map(floor => {
                          const sizeText = formatFileSize(floor.fileSize);
                          const mediaMeta = [
                            getMediaLabel(floor.mediaType),
                            floor.mediaCount && floor.mediaCount > 1 ? `${floor.mediaCount} 项` : "",
                            sizeText,
                          ].filter(Boolean).join(" · ");
                          return (
                            <div key={floor.key} className="sd-item-card">
                              <div className="sd-item-head">
                                <div className="sd-item-meta">
                                  <span className="sd-item-floor">#{floor.floorIndex}</span>
                                  <span className="sd-item-sender">{floor.senderName}</span>
                                  <span>{floor.sessionLabel}</span>
                                  {tokenTopScope === "media" && <span className="sd-tag">{mediaMeta}</span>}
                                </div>
                                <span className="sd-badge">
                                  ≈{floor.tokenCount} tok{floor.extraTextTokens ? ` (+附件 ≈${floor.extraTextTokens})` : ""}
                                </span>
                              </div>
                              <div className="sd-item-body">
                                {floor.text.length > 96 ? `${floor.text.slice(0, 96)}…` : floor.text}
                              </div>
                              <div className="sd-item-foot">
                                <span>
                                  {floor.charCount} 字{floor.extraTextChars ? ` · 附件 ${floor.extraTextChars} 字` : ""} · {formatDateTime(floor.createdAt)}
                                </span>
                                <div className="sd-item-actions">
                                  <button
                                    type="button"
                                    className="sd-mini-btn"
                                    onClick={() => {
                                      setTokenDistOpen(false);
                                      setTab("floors");
                                      if (tokenTopScope === "media") {
                                        setFloorMedia(floor.mediaType);
                                        setFloorSort("desc");
                                      } else {
                                        setFloorMedia("all");
                                        setFloorSort("tokens");
                                      }
                                      setFloorLimit(FLOOR_PAGE_SIZE);
                                    }}
                                  >
                                    去楼层
                                  </button>
                                  <button
                                    type="button"
                                    className="sd-mini-btn"
                                    style={{ color: "var(--c-danger, #dc2626)" }}
                                    onClick={() => handleDeleteFromTokenModal(floor)}
                                  >
                                    <Trash2 size={11} />
                                    <span>删</span>
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                );
              })()}
            </div>
            <div className="sd-modal-foot">
              <button type="button" className="sd-btn sd-btn-compact" onClick={() => setTokenDistOpen(false)}>关闭</button>
            </div>
          </div>
        </div>
      )}

      {editingFav && (
        <div className="sd-overlay" onClick={() => setEditingFav(null)}>
          <div className="sd-modal" onClick={e => e.stopPropagation()}>
            <div className="sd-modal-head">
              <h3>编辑收藏备注</h3>
              <button type="button" className="sd-icon-btn" onClick={() => setEditingFav(null)} aria-label="关闭">
                <X size={16} />
              </button>
            </div>
            <div className="sd-modal-body">
              <div className="sd-field">
                <label htmlFor="sd-fav-note">备注</label>
                <textarea
                  id="sd-fav-note"
                  value={noteDraft}
                  onChange={e => setNoteDraft(e.target.value)}
                  maxLength={400}
                  placeholder="记下当时为什么收藏这句话"
                />
              </div>
              <div className="sd-field">
                <label htmlFor="sd-fav-tags">标签（逗号或空格分隔）</label>
                <input
                  id="sd-fav-tags"
                  value={tagsDraft}
                  onChange={e => setTagsDraft(e.target.value)}
                  placeholder="例如：台词, 约定, 日常"
                />
              </div>
            </div>
            <div className="sd-modal-foot">
              <button type="button" className="sd-btn sd-btn-compact" onClick={() => setEditingFav(null)}>取消</button>
              <button type="button" className="sd-btn sd-btn-compact sd-btn-primary" onClick={saveEditFavorite}>保存</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
