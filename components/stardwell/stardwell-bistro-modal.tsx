"use client";

import { useEffect, useMemo, useState } from "react";
import {
  BookOpen,
  CakeSlice,
  Copy,
  Download,
  Pin,
  Send,
  Sparkles,
  Trash2,
  Wine,
  X,
} from "lucide-react";
import type { Character } from "@/lib/character-types";
import { loadChatMessages, loadChatSessions, pushChatMessage, type ChatSession } from "@/lib/chat-storage";
import type { AlmanacSnapshot } from "@/lib/stardwell-almanac";
import { formatFloorText } from "@/lib/stardwell-chat-index";
import { describePlanetGenome } from "@/lib/stardwell-planet";
import { getOrCreatePlanetProfile, type StardwellFavorite, type StardwellState, type StardwellWeatherCache } from "@/lib/stardwell-storage";
import {
  estimateBistroReviewTokens,
  generateBistroAiReview,
  listAvailableStardwellApis,
} from "@/lib/stardwell-ai";
import {
  DESSERT_BASE_MAP,
  DESSERT_TECHNIQUES,
  DRINK_BASE_MAP,
  DRINK_TECHNIQUES,
  TOTAL_CODEX_ESTIMATE,
  buildIngredientSnapshot,
  craftBistroCreation,
  formatBistroShareText,
} from "@/lib/stardwell-bistro";
import { generateBistroAiSprite, renderBistroPixelSprite } from "@/lib/stardwell-bistro-sprite";
import {
  STARDWELL_BISTRO_UPDATED_EVENT,
  addBistroCreation,
  exportBistroAsJson,
  exportBistroAsMarkdown,
  findBistroPairing,
  loadBistroState,
  removeBistroCreation,
  setBistroPrefs,
  updateBistroCreation,
  type BistroMode,
  type StardwellBistroState,
} from "@/lib/stardwell-bistro-storage";
import "./stardwell-bistro.css";

function formatShortTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function StardwellBistroModal({
  open,
  onClose,
  onNotice,
  characters,
  selectedChar,
  stardwellState,
  almanac,
  weather,
  favorites,
}: {
  open: boolean;
  onClose: () => void;
  onNotice: (msg: string) => void;
  characters: Character[];
  selectedChar: Character;
  stardwellState: StardwellState;
  almanac: AlmanacSnapshot;
  weather: StardwellWeatherCache;
  favorites: StardwellFavorite[];
}) {
  const [bistroState, setBistroState] = useState<StardwellBistroState>(() => loadBistroState());
  const [view, setView] = useState<"craft" | "cabinet" | "codex">("craft");
  const [mode, setMode] = useState<BistroMode>("drink");
  const [sourceGroupId, setSourceGroupId] = useState<string>("");
  const [selectedCharIds, setSelectedCharIds] = useState<string[]>([selectedChar.id]);
  const [techId, setTechId] = useState<string>(DRINK_TECHNIQUES[0].id);
  const [quoteText, setQuoteText] = useState<string>("");
  const [quoteSource, setQuoteSource] = useState<string>("");
  const [cabinetFilter, setCabinetFilter] = useState<"all" | "drink" | "dessert" | "pinned">("all");
  const [detailItemId, setDetailItemId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState<string>("");
  const [noteDraft, setNoteDraft] = useState<string>("");
  const [sendGroupId, setSendGroupId] = useState<string>("");
  const [aiLoading, setAiLoading] = useState<boolean>(false);
  const [spriteLoading, setSpriteLoading] = useState<boolean>(false);

  useEffect(() => {
    if (!open) return;
    const sync = () => setBistroState(loadBistroState());
    sync();
    window.addEventListener(STARDWELL_BISTRO_UPDATED_EVENT, sync);
    return () => window.removeEventListener(STARDWELL_BISTRO_UPDATED_EVENT, sync);
  }, [open]);

  useEffect(() => {
    setTechId(mode === "drink" ? DRINK_TECHNIQUES[0].id : DESSERT_TECHNIQUES[0].id);
  }, [mode]);

  useEffect(() => {
    if (open && !sourceGroupId) {
      setSelectedCharIds([selectedChar.id]);
    }
  }, [open, selectedChar.id, sourceGroupId]);

  const groupSessions = useMemo<ChatSession[]>(() => {
    if (!open) return [];
    try {
      return loadChatSessions().filter(s => s.isGroup && Array.isArray(s.participantIds) && s.participantIds.length > 0);
    } catch {
      return [];
    }
  }, [open]);

  const apiOptions = useMemo(() => (open ? listAvailableStardwellApis() : []), [open]);
  const activeGroup = useMemo(() => groupSessions.find(g => g.id === sourceGroupId) ?? null, [groupSessions, sourceGroupId]);

  const selectableChars = useMemo(() => {
    if (!activeGroup) return characters;
    const idSet = new Set(activeGroup.participantIds ?? []);
    const inGroup = characters.filter(c => idSet.has(c.id));
    return inGroup.length > 0 ? inGroup : characters;
  }, [activeGroup, characters]);

  const candidateQuotes = useMemo(() => {
    if (!open) return [];
    const list: Array<{ id: string; text: string; source: string }> = [];
    if (activeGroup) {
      const msgs = loadChatMessages(activeGroup.id)
        .filter(m => m.role !== "tool" && !m.isRetracted && m.mediaType !== "tool_call" && m.mediaType !== "tool_result")
        .slice(-24)
        .reverse();
      for (const m of msgs) {
        const t = formatFloorText(m).replace(/\s+/g, " ").trim();
        if (t.length >= 2 && t.length <= 120) {
          list.push({ id: `g-${m.id}`, text: t, source: `群聊 · ${activeGroup.groupName || "群聊"}` });
        }
        if (list.length >= 12) break;
      }
    }
    for (const f of favorites.slice(0, 12)) {
      const t = f.content.replace(/\s+/g, " ").trim();
      if (t.length >= 2) {
        list.push({ id: `f-${f.id}`, text: t.slice(0, 120), source: `收藏 · ${f.senderName || "角色"}` });
      }
    }
    return list.slice(0, 18);
  }, [open, activeGroup, favorites]);

  const detailItem = useMemo(
    () => (detailItemId ? bistroState.items.find(i => i.id === detailItemId) ?? null : null),
    [bistroState.items, detailItemId],
  );

  useEffect(() => {
    if (!detailItem) return;
    setRenameDraft(detailItem.name);
    setNoteDraft(detailItem.userNote);
    if (!sendGroupId && groupSessions[0]) setSendGroupId(groupSessions[0].id);
  }, [detailItem, groupSessions, sendGroupId]);

  const filteredItems = useMemo(() => {
    return bistroState.items
      .filter(item => {
        if (cabinetFilter === "drink" && item.mode !== "drink") return false;
        if (cabinetFilter === "dessert" && item.mode !== "dessert") return false;
        if (cabinetFilter === "pinned" && !item.pinned) return false;
        return true;
      })
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
      });
  }, [bistroState.items, cabinetFilter]);

  const pairingInfo = useMemo(
    () => (detailItem ? findBistroPairing(detailItem, bistroState.items) : null),
    [detailItem, bistroState.items],
  );

  const detailReviewEstTokens = useMemo(() => {
    if (!detailItem) return 0;
    const chars = detailItem.ingredients
      .map(i => characters.find(c => c.id === i.characterId))
      .filter((c): c is Character => Boolean(c));
    return estimateBistroReviewTokens({
      mode: detailItem.mode,
      title: detailItem.name,
      ingredientsText: detailItem.ingredients.map(i => `${i.characterName}（${i.baseLabel}）`).join(" + "),
      techniqueLabel: detailItem.techniqueLabel,
      notesText: `${detailItem.noteLabels[0]}：${detailItem.noteValues[0]}；${detailItem.noteLabels[1]}：${detailItem.noteValues[1]}；${detailItem.noteLabels[2]}：${detailItem.noteValues[2]}`,
      quoteText: detailItem.quoteText,
      eventText: detailItem.eventText,
      characters: chars.length > 0 ? chars : [selectedChar],
      pairingHint: pairingInfo ? `${pairingInfo.reason}，配「${pairingInfo.partner.name}」` : undefined,
    });
  }, [detailItem, characters, selectedChar, pairingInfo]);

  const previewIngredients = useMemo(() => {
    if (!open) return [];
    return selectedCharIds
      .map(id => characters.find(c => c.id === id))
      .filter((c): c is Character => Boolean(c))
      .slice(0, 3)
      .map(char => {
        const profile = getOrCreatePlanetProfile(stardwellState, char.id);
        const genome = describePlanetGenome(profile.seed, { paletteSeed: profile.paletteSeed });
        return buildIngredientSnapshot({
          characterId: char.id,
          characterName: char.name,
          planetName: profile.alias || `${char.name} · 星`,
          genome,
          mode,
        });
      });
  }, [open, selectedCharIds, characters, stardwellState, mode]);

  const previewPalette = useMemo(() => {
    const pA = previewIngredients[0]?.paletteHexes ?? ["#2b3a54", "#5f88b8", "#a2c4df", "#f2e6d6", "#e4a88e"];
    const pB = previewIngredients[1]?.paletteHexes;
    const pC = previewIngredients[2]?.paletteHexes;
    if (pC) return [pA[0], pB?.[1] ?? pA[1], pC[2] ?? pA[2], pA[3], pC[4] ?? pB?.[4] ?? pA[4]];
    if (pB) return [pA[0], pA[1], pB[2] ?? pA[2], pA[3], pB[4] ?? pA[4]];
    return pA;
  }, [previewIngredients]);

  const previewSpriteUrl = useMemo(() => {
    if (!open || previewIngredients.length === 0) return "";
    return renderBistroPixelSprite({
      mode,
      palette: previewPalette,
      weather: weather.condition,
      hasRing: previewIngredients.some(i => i.hasRing),
      moonCount: Math.max(...previewIngredients.map(i => i.moonCount), 0),
      edgeMotif: previewIngredients.find(i => i.edgeMotif && i.edgeMotif !== "none")?.edgeMotif ?? "none",
      isHiddenReaction: previewIngredients.length >= 2 && new Set(previewIngredients.map(i => i.archetype)).size >= 2 && (techId === "starlight" || techId === "pipe"),
      seed: previewIngredients[0].seed,
      ingredients: previewIngredients,
    });
  }, [open, previewIngredients, previewPalette, mode, weather.condition, techId]);

  const previewSymbols = useMemo(() => {
    if (previewIngredients.length === 0) return [];
    const tags: string[] = [];
    const archNames = Array.from(new Set(previewIngredients.map(i => i.archetypeLabel)));
    tags.push(...archNames);
    if (previewIngredients.some(i => i.hasRing)) tags.push("星环");
    const maxM = Math.max(...previewIngredients.map(i => i.moonCount), 0);
    if (maxM > 0) tags.push(`卫星×${maxM}`);
    if (previewIngredients.some(i => i.hasAurora)) tags.push("极光");
    if (previewIngredients.some(i => i.iridescent)) tags.push("虹彩");
    if (previewIngredients.some(i => i.hasComet)) tags.push("彗星");
    return tags.slice(0, 6);
  }, [previewIngredients]);

  if (!open) return null;

  const techniques = mode === "drink" ? DRINK_TECHNIQUES : DESSERT_TECHNIQUES;
  const codexCount = bistroState.unlockedCodexKeys.length;
  const codexPct = Math.min(100, Math.round((codexCount / TOTAL_CODEX_ESTIMATE) * 100));

  const handleToggleChar = (id: string) => {
    setSelectedCharIds(prev => {
      if (prev.includes(id)) return prev.length === 1 ? prev : prev.filter(x => x !== id);
      if (prev.length >= 3) {
        onNotice("最多选 3 颗星球混调");
        return prev;
      }
      return [...prev, id];
    });
  };

  const handleGroupChange = (gid: string) => {
    setSourceGroupId(gid);
    const g = groupSessions.find(s => s.id === gid);
    if (g && Array.isArray(g.participantIds) && g.participantIds.length > 0) {
      const inGroup = characters.filter(c => g.participantIds!.includes(c.id)).slice(0, 3).map(c => c.id);
      if (inGroup.length > 0) setSelectedCharIds(inGroup);
    }
  };

  const handleCraft = () => {
    const chosenChars = selectedCharIds
      .map(id => characters.find(c => c.id === id))
      .filter((c): c is Character => Boolean(c));
    if (chosenChars.length === 0) return;
    const ingredients = chosenChars.map(char => {
      const profile = getOrCreatePlanetProfile(stardwellState, char.id);
      const genome = describePlanetGenome(profile.seed, { paletteSeed: profile.paletteSeed });
      return buildIngredientSnapshot({
        characterId: char.id,
        characterName: char.name,
        planetName: profile.alias || `${char.name} · 星`,
        genome,
        mode,
      });
    });
    const created = craftBistroCreation({
      mode,
      ingredients,
      techniqueId: techId,
      weatherCondition: weather.condition,
      weatherLabel: weather.label,
      solarTerm: almanac.solarTerm.name,
      festivalLabel: almanac.festivalLabel || undefined,
      quoteText: quoteText.trim() || undefined,
      quoteSource: quoteSource || undefined,
      groupSessionId: activeGroup?.id,
      groupName: activeGroup?.groupName,
    });
    const next = addBistroCreation(created);
    setBistroState(next);
    setDetailItemId(created.id);
    setView("cabinet");
    onNotice(created.isHiddenReaction ? `触发隐藏反应！获得「${created.name}」` : `已制作「${created.name}」`);
  };

  const handleGenerateAiReview = async () => {
    if (!detailItem || aiLoading) return;
    setAiLoading(true);
    try {
      const chars = detailItem.ingredients
        .map(i => characters.find(c => c.id === i.characterId))
        .filter((c): c is Character => Boolean(c));
      const res = await generateBistroAiReview({
        mode: detailItem.mode,
        title: detailItem.name,
        ingredientsText: detailItem.ingredients.map(i => `${i.characterName}（${i.baseLabel}）`).join(" + "),
        techniqueLabel: detailItem.techniqueLabel,
        notesText: `${detailItem.noteLabels[0]}：${detailItem.noteValues[0]}；${detailItem.noteLabels[1]}：${detailItem.noteValues[1]}；${detailItem.noteLabels[2]}：${detailItem.noteValues[2]}`,
        quoteText: detailItem.quoteText,
        eventText: detailItem.eventText,
        characters: chars.length > 0 ? chars : [selectedChar],
        pairingHint: pairingInfo ? `${pairingInfo.reason}，配「${pairingInfo.partner.name}」` : undefined,
        apiConfigId: bistroState.preferredAiConfigId,
      });
      if (res.error || !res.text) {
        onNotice(res.error || "生成失败");
        return;
      }
      setBistroState(updateBistroCreation(detailItem.id, {
        characterReview: res.text,
        reviewIsAi: true,
        reviewModel: res.model,
      }));
      onNotice("已更新角色 AI 品鉴评语");
    } finally {
      setAiLoading(false);
    }
  };

  const handleGenerateAiSprite = async () => {
    if (!detailItem || spriteLoading) return;
    setSpriteLoading(true);
    try {
      const res = await generateBistroAiSprite(detailItem);
      if (res.error || !res.dataUrl) {
        onNotice(res.error || "精绘失败，已保留像素图");
        return;
      }
      setBistroState(updateBistroCreation(detailItem.id, {
        spriteDataUrl: res.dataUrl,
        spriteIsAi: true,
      }));
      onNotice("已升级为生图精绘像素图");
    } finally {
      setSpriteLoading(false);
    }
  };

  const handleCopyShare = async () => {
    if (!detailItem) return;
    try {
      await navigator.clipboard.writeText(formatBistroShareText(detailItem));
      onNotice("已复制分享文案");
    } catch {
      onNotice("复制失败");
    }
  };

  const handleSendToGroup = () => {
    if (!detailItem || !sendGroupId) {
      onNotice("请先选择目标群聊");
      return;
    }
    try {
      pushChatMessage({
        sessionId: sendGroupId,
        role: "user",
        content: formatBistroShareText(detailItem),
        origin: "custom_app",
      });
      onNotice("已端进群聊（未自动触发 AI 回复）");
    } catch {
      onNotice("发送失败");
    }
  };

  return (
    <div className="sd-overlay" onClick={onClose}>
      <div className="sd-modal sd-modal-tall" onClick={e => e.stopPropagation()}>
        <div className="sd-modal-head">
          <h3>栖星茶歇</h3>
          <button type="button" className="sd-icon-btn" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="sd-modal-body sd-modal-scroll">
          <div className="sdb-tabs" role="tablist">
            {([
              ["craft", "制作台"],
              ["cabinet", `收藏柜 (${bistroState.items.length})`],
              ["codex", "配方图鉴"],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`sdb-tab${view === id ? " active" : ""}`}
                onClick={() => {
                  setView(id);
                  if (id !== "cabinet") setDetailItemId(null);
                }}
              >
                <span>{label}</span>
              </button>
            ))}
          </div>

          {view === "craft" && (
            <>
              <div className={`sdb-bar-scene is-${weather.condition || "clear"}`}>
                <div className="sdb-bar-window" />
                <div className="sdb-bar-lamps" aria-hidden="true">
                  <span className="sdb-bar-lamp" />
                  <span className="sdb-bar-lamp" />
                  <span className="sdb-bar-lamp" />
                  <span className="sdb-bar-lamp" />
                </div>
                <div className="sdb-bar-shelves" aria-hidden="true">
                  <span className="sdb-bar-bottle"><i /><i /><i /></span>
                  <span className="sdb-bar-bottle"><i /><i /><i /></span>
                </div>
                <div className="sdb-bar-sprite-wrap">
                  {previewSpriteUrl ? (
                    <img src={previewSpriteUrl} alt="预览" className="sd-pixel" style={{ width: 96, height: 96, objectFit: "contain" }} />
                  ) : (
                    <div style={{ width: 96, height: 96 }} />
                  )}
                  <div className="sdb-bar-coaster" />
                </div>
                <div className="sdb-bar-caption">
                  <div className="sdb-detail-sub" style={{ color: "rgba(244, 248, 255, 0.92)" }}>
                    星环夜吧台 · {almanac.solarTerm.name} · {weather.label}
                  </div>
                  {previewSymbols.length > 0 && (
                    <div className="sdb-bar-symbols">
                      {previewSymbols.map(tag => (
                        <span key={tag} className="sdb-bar-sym">{tag}</span>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="sdb-mode-switch">
                <button type="button" className={`sdb-mode-btn${mode === "drink" ? " active" : ""}`} onClick={() => setMode("drink")}>
                  <Wine size={14} />
                  <span>特饮调酒</span>
                </button>
                <button type="button" className={`sdb-mode-btn${mode === "dessert" ? " active" : ""}`} onClick={() => setMode("dessert")}>
                  <CakeSlice size={14} />
                  <span>甜点拼盘</span>
                </button>
              </div>

              {groupSessions.length > 0 && (
                <div className="sdb-block">
                  <div className="sdb-block-head">
                    <span>来源场景（可选群聊共居）</span>
                  </div>
                  <select className="sdb-select" value={sourceGroupId} onChange={e => handleGroupChange(e.target.value)}>
                    <option value="">自由选星（单人 / 混调）</option>
                    {groupSessions.map(g => (
                      <option key={g.id} value={g.id}>
                        群聊：{g.groupName || "未命名群聊"}（{g.participantIds?.length ?? 0} 位成员）
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="sdb-block">
                <div className="sdb-block-head">
                  <span>{mode === "drink" ? "基酒（选 1–3 颗星球）" : "甜点基底（选 1–3 颗星球）"}</span>
                  <span className="sdb-block-note">已选 {selectedCharIds.length}/3</span>
                </div>
                <div className="sdb-chip-grid">
                  {selectableChars.map(char => {
                    const profile = getOrCreatePlanetProfile(stardwellState, char.id);
                    const genome = describePlanetGenome(profile.seed, { paletteSeed: profile.paletteSeed });
                    const baseLabel = mode === "drink" ? DRINK_BASE_MAP[genome.archetype].label : DESSERT_BASE_MAP[genome.archetype].label;
                    const active = selectedCharIds.includes(char.id);
                    return (
                      <button key={char.id} type="button" className={`sdb-chip${active ? " active" : ""}`} onClick={() => handleToggleChar(char.id)}>
                        <span>{char.name} · {baseLabel}</span>
                      </button>
                    );
                  })}
                </div>
                <div className="sdb-block-note">
                  时令辅料已自动带入：{almanac.solarTerm.name} · {weather.label}{almanac.festivalLabel ? ` · ${almanac.festivalLabel}` : ""}
                </div>
              </div>

              <div className="sdb-block">
                <div className="sdb-block-head">
                  <span>制作手法</span>
                </div>
                <div className="sdb-tech-grid">
                  {techniques.map(t => (
                    <button key={t.id} type="button" className={`sdb-tech-btn${techId === t.id ? " active" : ""}`} onClick={() => setTechId(t.id)}>
                      <strong>{t.label}</strong>
                      <span>{t.hint}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="sdb-block">
                <div className="sdb-block-head">
                  <span>{mode === "drink" ? "入酒引子（可选）" : "夹心题词（可选）"}</span>
                  {quoteText && (
                    <button type="button" className="sd-section-note" onClick={() => { setQuoteText(""); setQuoteSource(""); }}>清空</button>
                  )}
                </div>
                <input
                  className="sdb-select"
                  value={quoteText}
                  onChange={e => { setQuoteText(e.target.value); setQuoteSource("手写题词"); }}
                  maxLength={120}
                  placeholder="手动写一句话，或点下方群聊/收藏语录"
                />
                {candidateQuotes.length > 0 && (
                  <div className="sdb-quote-list">
                    {candidateQuotes.map(q => (
                      <button
                        key={q.id}
                        type="button"
                        className={`sdb-quote-opt${quoteText === q.text ? " active" : ""}`}
                        onClick={() => { setQuoteText(q.text); setQuoteSource(q.source); }}
                      >
                        {q.text} <span className="sdb-block-note">({q.source})</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button type="button" className="sdb-craft-btn" onClick={handleCraft}>
                {mode === "drink" ? <Wine size={15} /> : <CakeSlice size={15} />}
                <span>{mode === "drink" ? "开始调制（0 Token）" : "端出甜点（0 Token）"}</span>
              </button>
            </>
          )}

          {view === "cabinet" && !detailItem && (
            <>
              <div className="sdb-actions-row">
                {([["all", "全部"], ["drink", "特饮"], ["dessert", "甜点"], ["pinned", "置顶"]] as const).map(([id, label]) => (
                  <button key={id} type="button" className={`sd-pill${cabinetFilter === id ? " active" : ""}`} onClick={() => setCabinetFilter(id)}>
                    {label}
                  </button>
                ))}
                <button type="button" className="sd-pill" disabled={filteredItems.length === 0} onClick={() => { exportBistroAsMarkdown(filteredItems); onNotice("已导出茶歇 Markdown"); }}>
                  <Download size={11} /><span>MD</span>
                </button>
                <button type="button" className="sd-pill" disabled={filteredItems.length === 0} onClick={() => { exportBistroAsJson(filteredItems); onNotice("已导出茶歇 JSON"); }}>
                  <Download size={11} /><span>JSON</span>
                </button>
              </div>

              {filteredItems.length === 0 ? (
                <div className="sd-empty" style={{ padding: "22px 10px" }}>
                  收藏柜还是空的。<br />去「制作台」用角色星球调一杯特饮或做一份甜点吧。
                </div>
              ) : (
                <div className="sdb-cabinet-grid">
                  {filteredItems.map(item => (
                    <button key={item.id} type="button" className="sdb-item-tile" onClick={() => setDetailItemId(item.id)}>
                      <div className="sdb-item-sprite-box">
                        <img src={item.spriteDataUrl} alt={item.name} className="sd-pixel" style={{ width: 60, height: 60, objectFit: "contain" }} />
                      </div>
                      <div className="sdb-item-name">{item.pinned ? "📌 " : ""}{item.name}</div>
                      <div className="sdb-item-meta">{item.rarityLabel} · {item.mode === "drink" ? "特饮" : "甜点"}</div>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {view === "cabinet" && detailItem && (
            <>
              <div className="sdb-actions-row" style={{ justifyContent: "space-between" }}>
                <button type="button" className="sd-pill" onClick={() => setDetailItemId(null)}>← 返回收藏柜</button>
                <div className="sdb-actions-row">
                  <button type="button" className={`sd-mini-btn${detailItem.pinned ? " active" : ""}`} onClick={() => setBistroState(updateBistroCreation(detailItem.id, { pinned: !detailItem.pinned }))}>
                    <Pin size={12} />
                  </button>
                  <button type="button" className="sd-mini-btn sd-btn-danger" onClick={() => { setBistroState(removeBistroCreation(detailItem.id)); setDetailItemId(null); onNotice("已移除该藏品"); }}>
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>

              <div className={`sdb-bar-scene is-${detailItem.weatherCondition || "clear"}`}>
                <div className="sdb-bar-window" />
                <div className="sdb-bar-lamps" aria-hidden="true">
                  <span className="sdb-bar-lamp" />
                  <span className="sdb-bar-lamp" />
                  <span className="sdb-bar-lamp" />
                  <span className="sdb-bar-lamp" />
                </div>
                <div className="sdb-bar-shelves" aria-hidden="true">
                  <span className="sdb-bar-bottle"><i /><i /><i /></span>
                  <span className="sdb-bar-bottle"><i /><i /><i /></span>
                </div>
                <div className="sdb-bar-sprite-wrap">
                  <img src={detailItem.spriteDataUrl} alt={detailItem.name} className="sd-pixel" style={{ width: 112, height: 112, objectFit: "contain" }} />
                  <div className="sdb-bar-coaster" />
                </div>
                <div className="sdb-bar-caption">
                  <div className="sdb-detail-title">{detailItem.name}</div>
                  <div className="sdb-detail-sub">
                    {detailItem.rarityLabel} · {detailItem.solarTerm} · {detailItem.weatherLabel} · {detailItem.techniqueLabel}
                  </div>
                  <div className="sdb-bar-symbols">
                    {Array.from(new Set(detailItem.ingredients.map(i => i.archetypeLabel))).map(label => (
                      <span key={label} className="sdb-bar-sym">{label}</span>
                    ))}
                    {detailItem.ingredients.some(i => i.hasRing) && <span className="sdb-bar-sym">星环</span>}
                    {detailItem.ingredients.some(i => i.moonCount > 0) && <span className="sdb-bar-sym">卫星×{Math.max(...detailItem.ingredients.map(i => i.moonCount))}</span>}
                    {detailItem.ingredients.some(i => i.hasAurora) && <span className="sdb-bar-sym">极光</span>}
                    {detailItem.ingredients.some(i => i.iridescent) && <span className="sdb-bar-sym">虹彩</span>}
                    {detailItem.ingredients.some(i => i.hasComet) && <span className="sdb-bar-sym">彗星</span>}
                  </div>
                  <div className="sd-swatches" style={{ marginTop: 4 }}>
                    {detailItem.palette.map((hex, i) => (
                      <span key={`${hex}-${i}`} className="sd-swatch" style={{ background: hex }} />
                    ))}
                  </div>
                  <button type="button" className="sdb-ai-btn" style={{ marginTop: 4 }} disabled={spriteLoading} onClick={() => void handleGenerateAiSprite()}>
                    <Sparkles size={12} />
                    <span>{spriteLoading ? "精绘中…" : detailItem.spriteIsAi ? "重绘像素图" : "生图精绘像素画"}</span>
                  </button>
                </div>
              </div>

              <div className="sdb-block">
                <div className="sdb-block-head"><span>风味与过程</span><span className="sdb-block-note">{formatShortTime(detailItem.createdAt)}</span></div>
                <div className="sdb-notes-list">
                  <div><strong>原料：</strong>{detailItem.ingredients.map(i => `${i.characterName}（${i.baseLabel}）`).join(" + ")}</div>
                  <div><strong>配料：</strong>{detailItem.garnishLabel}</div>
                  <div><strong>{detailItem.noteLabels[0]}：</strong>{detailItem.noteValues[0]}</div>
                  <div><strong>{detailItem.noteLabels[1]}：</strong>{detailItem.noteValues[1]}</div>
                  <div><strong>{detailItem.noteLabels[2]}：</strong>{detailItem.noteValues[2]}</div>
                  <div><strong>过程：</strong>{detailItem.processText}</div>
                </div>
              </div>

              {detailItem.eventText && <div className="sdb-event-banner">{detailItem.eventText}</div>}
              {detailItem.quoteText && (
                <div className="sdb-fortune">
                  <div><strong>{detailItem.mode === "drink" ? "杯垫题词：" : "夹心字条："}</strong>「{detailItem.quoteText}」</div>
                  {detailItem.quoteSource && <div className="sdb-block-note">{detailItem.quoteSource}</div>}
                </div>
              )}
              {pairingInfo && (
                <div className="sdb-pairing">
                  <strong>茶歇推荐搭配 · {pairingInfo.reason}</strong>
                  <span>{pairingInfo.comment}</span>
                </div>
              )}

              <div className="sdb-block">
                <div className="sdb-block-head">
                  <span>角色品鉴评语 {detailItem.reviewIsAi ? `（AI · ${detailItem.reviewModel || ""}）` : "（0 Token）"}</span>
                </div>
                <div className="sdb-summary-body">{detailItem.characterReview}</div>
                <div className="sdb-ai-row">
                  {apiOptions.length > 0 && (
                    <select
                      className="sdb-select"
                      style={{ flex: 1, minWidth: 120, height: 28, fontSize: "11px" }}
                      value={bistroState.preferredAiConfigId || ""}
                      onChange={e => setBistroState(setBistroPrefs({ preferredAiConfigId: e.target.value }))}
                    >
                      <option value="">默认跟随角色绑定模型</option>
                      {apiOptions.map(api => (
                        <option key={api.id} value={api.id}>{api.name} ({api.model})</option>
                      ))}
                    </select>
                  )}
                  <button type="button" className="sdb-ai-btn" disabled={aiLoading} onClick={() => void handleGenerateAiReview()}>
                    <Sparkles size={12} />
                    <span>{aiLoading ? "生成中…" : `AI 重写评语（≈${detailReviewEstTokens} tok）`}</span>
                  </button>
                </div>
              </div>

              <div className="sdb-block">
                <div className="sdb-block-head"><span>改名与品鉴笔记</span></div>
                <input className="sdb-select" value={renameDraft} onChange={e => setRenameDraft(e.target.value)} maxLength={28} />
                <textarea
                  style={{ width: "100%", minHeight: 62, borderRadius: 8, border: "1px solid var(--c-card-border)", background: "var(--c-panel)", padding: "7px 9px", fontSize: "12px" }}
                  value={noteDraft}
                  onChange={e => setNoteDraft(e.target.value)}
                  maxLength={400}
                  placeholder="写下此刻喝到或吃到的心情…"
                />
                <button
                  type="button"
                  className="sd-btn sd-btn-compact sd-btn-primary"
                  onClick={() => {
                    setBistroState(updateBistroCreation(detailItem.id, { name: renameDraft, userNote: noteDraft }));
                    onNotice("已保存名称与品鉴笔记");
                  }}
                >
                  保存
                </button>
              </div>

              <div className="sdb-block">
                <div className="sdb-block-head"><span>分享 / 端进群聊（不触发 API）</span></div>
                <div className="sdb-actions-row">
                  <button type="button" className="sd-pill" onClick={() => void handleCopyShare()}>
                    <Copy size={11} /><span>复制文案</span>
                  </button>
                </div>
                {groupSessions.length > 0 && (
                  <div className="sdb-ai-row">
                    <select className="sdb-select" style={{ flex: 1, height: 30 }} value={sendGroupId} onChange={e => setSendGroupId(e.target.value)}>
                      {groupSessions.map(g => (
                        <option key={g.id} value={g.id}>{g.groupName || "群聊"}</option>
                      ))}
                    </select>
                    <button type="button" className="sd-pill active" onClick={handleSendToGroup}>
                      <Send size={11} /><span>端进群聊</span>
                    </button>
                  </div>
                )}
              </div>
            </>
          )}

          {view === "codex" && (
            <div className="sdb-block">
              <div className="sdb-block-head">
                <span><BookOpen size={13} style={{ display: "inline", marginRight: 4 }} />配方图鉴</span>
                <span className="sdb-block-note">{codexCount} / {TOTAL_CODEX_ESTIMATE} ({codexPct}%)</span>
              </div>
              <div className="sdb-codex-bar"><div className="sdb-codex-fill" style={{ width: `${codexPct}%` }} /></div>
              <div className="sdb-block-note">
                每次用不同「原型 × 天气 × 手法 × 品类」制作都会点亮对应条目。
              </div>
              <div className="sdb-chip-grid">
                {bistroState.unlockedCodexKeys.length === 0 ? (
                  <span className="sdb-block-note">还没有点亮图鉴，去制作台调出第一杯特饮或甜点吧。</span>
                ) : (
                  bistroState.unlockedCodexKeys.slice(0, 60).map(k => (
                    <span key={k} className="sd-badge">{k.split("|").join(" · ")}</span>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
