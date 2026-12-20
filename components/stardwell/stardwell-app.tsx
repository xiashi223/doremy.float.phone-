"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  BarChart2,
  Bookmark,
  ChevronLeft,
  Clock,
  Copy,
  Download,
  Globe,
  Layers,
  PenLine,
  Pin,
  RefreshCw,
  Search,
  Shuffle,
  Trash2,
  X,
} from "lucide-react";
import { loadCharacters, CHARACTERS_UPDATED_EVENT } from "@/lib/character-storage";
import type { Character } from "@/lib/character-types";
import { hydrateChatStorage, isChatStorageHydrated } from "@/lib/chat-storage";
import {
  buildCharacterChatIndex,
  filterFloors,
  type FloorRoleFilter,
  type FloorScopeFilter,
  type FloorSortOrder,
  type StardwellChatSummary,
  type StardwellFloorItem,
} from "@/lib/stardwell-chat-index";
import { describePlanetGenome, renderPixelPlanetDataUrl } from "@/lib/stardwell-planet";
import {
  FAVORITE_GROWTH_WEIGHT,
  FOCUS_MINUTES_PER_POINT,
  STARDWELL_UPDATED_EVENT,
  computePlanetGrowth,
  exportFavoritesAsJson,
  exportFavoritesAsMarkdown,
  getOrCreatePlanetProfile,
  loadStardwellState,
  removeFavorite,
  renameCharacterPlanet,
  rerollCharacterPlanet,
  toggleFavoriteMessage,
  updateFavorite,
  type StardwellFavorite,
  type StardwellState,
} from "@/lib/stardwell-storage";
import "./stardwell.css";

type TabId = "planet" | "favorites" | "floors" | "stats";

const FLOOR_PAGE_SIZE = 40;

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

function PixelPlanetThumb({ seed, stage, size = 28 }: { seed: number; stage: number; size?: number }) {
  const src = useMemo(() => renderPixelPlanetDataUrl(seed, stage, size >= 48 ? 64 : 28), [seed, stage, size]);
  if (!src) {
    return <span style={{ width: size, height: size, display: "inline-block" }} />;
  }
  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      className="sd-pixel"
      style={{ width: size, height: size }}
    />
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

  const [editingFav, setEditingFav] = useState<StardwellFavorite | null>(null);
  const [noteDraft, setNoteDraft] = useState("");
  const [tagsDraft, setTagsDraft] = useState("");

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

    window.addEventListener(STARDWELL_UPDATED_EVENT, syncAll);
    window.addEventListener(CHARACTERS_UPDATED_EVENT, syncAll);
    return () => {
      cancelled = true;
      window.removeEventListener(STARDWELL_UPDATED_EVENT, syncAll);
      window.removeEventListener(CHARACTERS_UPDATED_EVENT, syncAll);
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
    () => (selectedPlanet ? describePlanetGenome(selectedPlanet.seed) : null),
    [selectedPlanet],
  );

  const selectedGrowth = useMemo(() => {
    if (!selectedChar) return null;
    return computePlanetGrowth({
      messageCount: selectedSummary?.growthMessageCount ?? 0,
      favoriteCount: favoriteCountByChar.get(selectedChar.id) ?? 0,
      focusMinutes: state.focusActiveMinutes,
    });
  }, [selectedChar, selectedSummary, favoriteCountByChar, state.focusActiveMinutes]);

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
      content: floor.content,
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
              {selectedChar
                ? `${selectedPlanet?.alias || `${selectedChar.name} · 星`} · 0 Token`
                : "每个角色一颗像素星球"}
            </div>
          </div>
        </div>
        <button type="button" className="sd-icon-btn" onClick={handleRefresh} aria-label="刷新数据">
          <RefreshCw size={17} />
        </button>
      </header>

      {characters.length > 0 && (
        <div className="sd-char-strip" role="tablist" aria-label="切换角色星球">
          {characters.map(char => {
            const profile = getOrCreatePlanetProfile(state, char.id);
            const idx = allIndexes.get(char.id);
            const g = computePlanetGrowth({
              messageCount: idx?.summary.growthMessageCount ?? 0,
              favoriteCount: favoriteCountByChar.get(char.id) ?? 0,
              focusMinutes: state.focusActiveMinutes,
            });
            const active = selectedChar?.id === char.id;
            return (
              <button
                key={char.id}
                type="button"
                className={`sd-char-chip${active ? " active" : ""}`}
                onClick={() => {
                  setSelectedCharId(char.id);
                  setFloorLimit(FLOOR_PAGE_SIZE);
                  setFloorMedia("all");
                }}
              >
                <PixelPlanetThumb seed={profile.seed} stage={g.stage} size={22} />
                <span>{char.name}</span>
              </button>
            );
          })}
        </div>
      )}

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
            {tab === "planet" && selectedChar && selectedPlanet && selectedGenome && selectedGrowth && (
              <>
                <section className="sd-card sd-hero">
                  <div className="sd-planet-frame">
                    <PixelPlanetThumb seed={selectedPlanet.seed} stage={selectedGrowth.stage} size={116} />
                  </div>
                  <div className="sd-planet-name">
                    <span>{selectedPlanet.alias || `${selectedChar.name} · 星`}</span>
                  </div>
                  <div className="sd-planet-meta">
                    <span className="sd-badge sd-badge-strong">
                      阶段 {selectedGrowth.stage} · {selectedGrowth.stageLabel}
                    </span>
                    <span className="sd-badge">{selectedGenome.archetypeLabel}</span>
                    <span className="sd-badge">{selectedGenome.hasRing ? "星环" : "无环"}</span>
                    <span className="sd-badge">伴星 {selectedGenome.moonCount}</span>
                  </div>
                  <p className="sd-desc">{selectedGrowth.stageDescription}</p>

                  <div className="sd-swatches" aria-label="随机像素色板">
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
                    <button type="button" className="sd-btn" onClick={openRenameModal}>
                      <PenLine size={14} />
                      <span>重命名</span>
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
                    <span className="sd-section-note">纯本地计算</span>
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

                <section className="sd-card">
                  <div className="sd-section-head">
                    <span className="sd-section-title">全部星屿</span>
                    <span className="sd-section-note">{characters.length} 颗</span>
                  </div>
                  <div className="sd-planet-grid">
                    {characters.map(char => {
                      const profile = getOrCreatePlanetProfile(state, char.id);
                      const idx = allIndexes.get(char.id);
                      const g = computePlanetGrowth({
                        messageCount: idx?.summary.growthMessageCount ?? 0,
                        favoriteCount: favoriteCountByChar.get(char.id) ?? 0,
                        focusMinutes: state.focusActiveMinutes,
                      });
                      const genome = describePlanetGenome(profile.seed);
                      const active = selectedChar.id === char.id;
                      return (
                        <button
                          key={char.id}
                          type="button"
                          className={`sd-planet-tile${active ? " active" : ""}`}
                          onClick={() => {
                            setSelectedCharId(char.id);
                            setFloorLimit(FLOOR_PAGE_SIZE);
                          }}
                        >
                          <PixelPlanetThumb seed={profile.seed} stage={g.stage} size={40} />
                          <div className="sd-planet-tile-info">
                            <div className="sd-planet-tile-name">{profile.alias || char.name}</div>
                            <div className="sd-planet-tile-sub">
                              {g.stageLabel} · {genome.archetypeLabel} · {g.totalPoints}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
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
                        <span>{formatDateTime(fav.messageCreatedAt)}</span>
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
                      onClick={() => setFloorSort(s => (s === "desc" ? "asc" : "desc"))}
                    >
                      {floorSort === "desc" ? "最新优先" : "最早优先"}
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
                            <button
                              type="button"
                              className={`sd-mini-btn${saved ? " active" : ""}`}
                              onClick={() => handleToggleFloorFavorite(floor)}
                            >
                              <Bookmark size={11} />
                              <span>{saved ? "已藏" : "收藏"}</span>
                            </button>
                          </div>
                          <div className="sd-item-body">{floor.text}</div>
                          <div className="sd-item-foot">
                            <span>{formatDateTime(floor.createdAt)}</span>
                            <span>{floor.charCount} 字</span>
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

            {tab === "stats" && selectedChar && selectedSummary && (
              <>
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
                  <div className="sd-grid-2" style={{ marginTop: 8 }}>
                    <div className="sd-stat-tile">
                      <div className="sd-stat-value" style={{ fontSize: "calc(14px * var(--app-text-scale, 1))" }}>
                        {formatShortDate(selectedSummary.firstMessageAt)}
                      </div>
                      <div className="sd-stat-label">首次对话</div>
                    </div>
                    <div className="sd-stat-tile">
                      <div className="sd-stat-value" style={{ fontSize: "calc(14px * var(--app-text-scale, 1))" }}>
                        {formatShortDate(selectedSummary.lastMessageAt)}
                      </div>
                      <div className="sd-stat-label">最近对话</div>
                    </div>
                  </div>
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
