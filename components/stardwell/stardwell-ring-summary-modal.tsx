"use client";

import { useEffect, useMemo, useState } from "react";
import { Sparkles, Trash2, X } from "lucide-react";
import type { Character } from "@/lib/character-types";
import type { StardwellChatSummary, StardwellFloorItem } from "@/lib/stardwell-chat-index";
import type { StardwellFavorite } from "@/lib/stardwell-storage";
import {
  estimateRingSummaryTokens,
  generateRingSummaryAi,
  listAvailableStardwellApis,
} from "@/lib/stardwell-ai";
import { buildQuickRingSummary } from "@/lib/stardwell-bistro";
import {
  STARDWELL_BISTRO_UPDATED_EVENT,
  addRingSummaryRecord,
  loadBistroState,
  removeRingSummaryRecord,
  setBistroPrefs,
  type StardwellBistroState,
} from "@/lib/stardwell-bistro-storage";
import "./stardwell-bistro.css";

export function StardwellRingSummaryModal({
  open,
  onClose,
  onNotice,
  character,
  planetName,
  summary,
  floors,
  favorites,
  worldBookHint,
}: {
  open: boolean;
  onClose: () => void;
  onNotice: (msg: string) => void;
  character: Character;
  planetName: string;
  summary: StardwellChatSummary;
  floors: StardwellFloorItem[];
  favorites: StardwellFavorite[];
  worldBookHint?: string;
}) {
  const [bistroState, setBistroState] = useState<StardwellBistroState>(() => loadBistroState());
  const [style, setStyle] = useState<"chronicle" | "tavern">("chronicle");
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open) return;
    const sync = () => setBistroState(loadBistroState());
    sync();
    window.addEventListener(STARDWELL_BISTRO_UPDATED_EVENT, sync);
    return () => window.removeEventListener(STARDWELL_BISTRO_UPDATED_EVENT, sync);
  }, [open]);

  const apiOptions = useMemo(() => (open ? listAvailableStardwellApis() : []), [open]);

  const charSummaries = useMemo(
    () => bistroState.summaries.filter(s => s.characterId === character.id),
    [bistroState.summaries, character.id],
  );

  const charBistroCount = useMemo(
    () => bistroState.items.filter(i => i.ingredients.some(ing => ing.characterId === character.id)).length,
    [bistroState.items, character.id],
  );

  const recentQuotes = useMemo(() => {
    return [...floors]
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
      .slice(0, 6)
      .map(f => `${f.senderName || "角色"}：${f.text.slice(0, 90)}`);
  }, [floors]);

  const recentFavs = useMemo(
    () => favorites.filter(f => f.characterId === character.id).slice(0, 4).map(f => f.content.slice(0, 100)),
    [favorites, character.id],
  );

  const statsText = useMemo(() => {
    const topMedia = summary.mediaCounts.slice(0, 3).map(m => `${m.label} ${m.count}`).join("、") || "文字为主";
    return `总楼层 ${summary.growthMessageCount}，活跃天数 ${summary.activeDays}，私聊 ${summary.directSessionCount} / 群聊 ${summary.groupSessionCount}，主要类型：${topMedia}，茶歇藏品 ${charBistroCount} 件`;
  }, [summary, charBistroCount]);

  const estTokens = useMemo(() => {
    return estimateRingSummaryTokens({
      planetName,
      characterName: character.name,
      characterPersona: character.briefPersona || character.persona,
      style,
      daysLabel: "近 7 日",
      statsText,
      recentQuotes,
      recentFavorites: recentFavs,
      worldBookHint,
    });
  }, [planetName, character.name, character.briefPersona, character.persona, style, statsText, recentQuotes, recentFavs, worldBookHint]);

  if (!open) return null;

  const handleQuickSummary = () => {
    const rec = buildQuickRingSummary({
      characterId: character.id,
      characterName: character.name,
      planetName,
      summary,
      recentFavoriteContents: recentFavs,
      bistroCount: charBistroCount,
    });
    setBistroState(addRingSummaryRecord(rec));
    onNotice("已生成 0 Token 速览纪要");
  };

  const handleAiSummary = async () => {
    if (loading) return;
    setLoading(true);
    try {
      const res = await generateRingSummaryAi({
        characterId: character.id,
        planetName,
        characterName: character.name,
        characterPersona: character.briefPersona || character.persona,
        style,
        daysLabel: "近 7 日",
        statsText,
        recentQuotes,
        recentFavorites: recentFavs,
        worldBookHint,
        apiConfigId: bistroState.preferredAiConfigId,
      });
      if (res.error || !res.text) {
        onNotice(res.error || "生成失败");
        return;
      }
      setBistroState(addRingSummaryRecord({
        id: `sum_ai_${Date.now().toString(36)}`,
        characterId: character.id,
        characterName: character.name,
        planetName,
        mode: style === "tavern" ? "ai_tavern" : "ai_chronicle",
        daysLabel: "近 7 日",
        title: style === "tavern" ? `星环酒馆周报 · ${planetName}` : `星环编年史 · ${planetName}`,
        body: res.text,
        model: res.model,
        createdAt: new Date().toISOString(),
      }));
      onNotice("已生成并永久留档 AI 叙事总结");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="sd-overlay" onClick={onClose}>
      <div className="sd-modal sd-modal-tall" onClick={e => e.stopPropagation()}>
        <div className="sd-modal-head">
          <h3>星环总结</h3>
          <button type="button" className="sd-icon-btn" onClick={onClose} aria-label="关闭">
            <X size={16} />
          </button>
        </div>
        <div className="sd-modal-body sd-modal-scroll">
          <div className="sdb-block">
            <div className="sdb-block-head"><span>速览纪要（0 Token）</span></div>
            <div className="sdb-block-note">按近 7 天私聊+群聊条数、活跃时段、消息类型与最新收藏本地汇总。</div>
            <button type="button" className="sd-btn sd-btn-compact" onClick={handleQuickSummary}>
              生成速览纪要
            </button>
          </div>

          <div className="sdb-block">
            <div className="sdb-block-head"><span>AI 叙事总结（手动点才调 API）</span></div>
            <div className="sdb-mode-switch">
              <button type="button" className={`sdb-mode-btn${style === "chronicle" ? " active" : ""}`} onClick={() => setStyle("chronicle")}>
                城市编年史
              </button>
              <button type="button" className={`sdb-mode-btn${style === "tavern" ? " active" : ""}`} onClick={() => setStyle("tavern")}>
                酒馆评语周报
              </button>
            </div>
            {apiOptions.length > 0 && (
              <select
                className="sdb-select"
                value={bistroState.preferredAiConfigId || ""}
                onChange={e => setBistroState(setBistroPrefs({ preferredAiConfigId: e.target.value }))}
              >
                <option value="">默认跟随角色绑定模型</option>
                {apiOptions.map(api => (
                  <option key={api.id} value={api.id}>{api.name} ({api.model})</option>
                ))}
              </select>
            )}
            <button type="button" className="sdb-craft-btn" disabled={loading} onClick={() => void handleAiSummary()}>
              <Sparkles size={14} />
              <span>{loading ? "撰写中…" : `生成 AI 总结（≈${estTokens} tok）`}</span>
            </button>
          </div>

          {charSummaries.length === 0 ? (
            <div className="sd-empty" style={{ padding: "16px 10px" }}>
              还没有星环总结留档。点上方按钮即可生成第一份。
            </div>
          ) : (
            charSummaries.map(rec => (
              <div key={rec.id} className="sdb-block">
                <div className="sdb-block-head">
                  <span>{rec.title}</span>
                  <button type="button" className="sd-mini-btn sd-btn-danger" onClick={() => setBistroState(removeRingSummaryRecord(rec.id))}>
                    <Trash2 size={11} />
                  </button>
                </div>
                <div className="sdb-block-note">
                  {rec.mode === "quick" ? "0 Token 速览" : `AI 生成 · ${rec.model || ""}`} · {rec.daysLabel}
                </div>
                <div className="sdb-summary-body">{rec.body}</div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
