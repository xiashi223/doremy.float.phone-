"use client";

import { useEffect, useState } from "react";
import { ChevronDown, Globe, MapPin, Plus, RotateCcw, Trash2 } from "lucide-react";
import {
  DEFAULT_SHOPPING_REFRESH_PROMPT,
  DEFAULT_SHOPPING_SEARCH_PROMPT,
  DEFAULT_TAKEOUT_REFRESH_PROMPT,
  DEFAULT_TAKEOUT_SEARCH_PROMPT,
  SHOPPING_RECOMMENDATION_CATEGORIES,
  SHOPPING_REGIONS,
  TAKEOUT_RECOMMENDATION_CATEGORIES,
} from "@/lib/shopping-engine";
import {
  DEFAULT_DELIVERY_MAX_MINUTES,
  DEFAULT_DELIVERY_MIN_MINUTES,
  DEFAULT_TAKEOUT_MAX_MINUTES,
  DEFAULT_TAKEOUT_MIN_MINUTES,
} from "@/lib/shopping-storage";
import type {
  ShoppingCategoryConfig,
  ShoppingMode,
  ShoppingRegionId,
  ShoppingSettings,
} from "@/lib/shopping-types";

type ShoppingSettingsTab = "prompts" | "categories" | "region_shipping";
type PromptItemId = "refresh" | "search" | "takeout_refresh" | "takeout_search";

type ShoppingSettingsModalProps = {
  open: boolean;
  settings: ShoppingSettings;
  addressCount: number;
  onOpenAddressBook: () => void;
  onSave: (nextSettings: ShoppingSettings) => void;
  onClose: () => void;
};

function clampMinutes(value: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(10080, Math.max(1, Math.round(value)));
}

export function ShoppingSettingsModal({
  open,
  settings,
  addressCount,
  onOpenAddressBook,
  onSave,
  onClose,
}: ShoppingSettingsModalProps) {
  const [tab, setTab] = useState<ShoppingSettingsTab>("prompts");
  const [categoryMode, setCategoryMode] = useState<ShoppingMode>(settings.activeMode);
  const [expandedPrompts, setExpandedPrompts] = useState<Set<PromptItemId>>(new Set());
  const [expandedCatId, setExpandedCatId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ShoppingSettings>(settings);
  const [newCatTitle, setNewCatTitle] = useState("");
  const [newCatSubtitle, setNewCatSubtitle] = useState("");
  const [newCatPrompt, setNewCatPrompt] = useState("");

  useEffect(() => {
    if (open) {
      setDraft({
        ...settings,
        mallCategories: settings.mallCategories.map(c => ({ ...c })),
        takeoutCategories: settings.takeoutCategories.map(c => ({ ...c })),
      });
      setCategoryMode(settings.activeMode);
      setExpandedPrompts(new Set());
      setExpandedCatId(null);
      setNewCatTitle("");
      setNewCatSubtitle("");
      setNewCatPrompt("");
    }
  }, [open, settings]);

  if (!open) return null;

  const activeCategoryList = categoryMode === "takeout" ? draft.takeoutCategories : draft.mallCategories;

  function setCategoryList(mode: ShoppingMode, next: ShoppingCategoryConfig[]) {
    setDraft(curr => mode === "takeout"
      ? { ...curr, takeoutCategories: next }
      : { ...curr, mallCategories: next });
  }

  function handleAddCategory() {
    const title = newCatTitle.trim();
    if (!title) return;
    const id = `custom_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    const item: ShoppingCategoryConfig = {
      id,
      title: title.slice(0, 24),
      subtitle: newCatSubtitle.trim().slice(0, 80) || "自定义精选分类",
      customPrompt: newCatPrompt.trim() || undefined,
      isCustom: true,
    };
    setCategoryList(categoryMode, [...activeCategoryList, item]);
    setNewCatTitle("");
    setNewCatSubtitle("");
    setNewCatPrompt("");
    setExpandedCatId(id);
  }

  function handleUpdateCategory(id: string, patch: Partial<ShoppingCategoryConfig>) {
    setCategoryList(
      categoryMode,
      activeCategoryList.map(c => (c.id === id ? { ...c, ...patch } : c)),
    );
  }

  function handleRemoveCategory(id: string) {
    if (activeCategoryList.length <= 1) return;
    setCategoryList(categoryMode, activeCategoryList.filter(c => c.id !== id));
  }

  function handleResetCurrentTab() {
    if (tab === "prompts") {
      setDraft(curr => ({
        ...curr,
        refreshPrompt: DEFAULT_SHOPPING_REFRESH_PROMPT,
        searchPrompt: DEFAULT_SHOPPING_SEARCH_PROMPT,
        takeoutRefreshPrompt: DEFAULT_TAKEOUT_REFRESH_PROMPT,
        takeoutSearchPrompt: DEFAULT_TAKEOUT_SEARCH_PROMPT,
      }));
    } else if (tab === "categories") {
      if (categoryMode === "takeout") {
        setCategoryList("takeout", TAKEOUT_RECOMMENDATION_CATEGORIES.map(c => ({ ...c })));
      } else {
        setCategoryList("mall", SHOPPING_RECOMMENDATION_CATEGORIES.map(c => ({ ...c })));
      }
    } else {
      setDraft(curr => ({
        ...curr,
        deliveryMinMinutes: DEFAULT_DELIVERY_MIN_MINUTES,
        deliveryMaxMinutes: DEFAULT_DELIVERY_MAX_MINUTES,
        takeoutMinMinutes: DEFAULT_TAKEOUT_MIN_MINUTES,
        takeoutMaxMinutes: DEFAULT_TAKEOUT_MAX_MINUTES,
        activeRegionId: "CN",
        customRegionName: "",
        customCurrencySymbol: "¥",
        enableSurpriseAutoNotify: true,
      }));
    }
  }

  function handleSave() {
    const dMin = clampMinutes(draft.deliveryMinMinutes, DEFAULT_DELIVERY_MIN_MINUTES);
    const dMax = clampMinutes(draft.deliveryMaxMinutes, DEFAULT_DELIVERY_MAX_MINUTES);
    const tMin = clampMinutes(draft.takeoutMinMinutes, DEFAULT_TAKEOUT_MIN_MINUTES);
    const tMax = clampMinutes(draft.takeoutMaxMinutes, DEFAULT_TAKEOUT_MAX_MINUTES);
    onSave({
      ...draft,
      refreshPrompt: draft.refreshPrompt.trim() || DEFAULT_SHOPPING_REFRESH_PROMPT,
      searchPrompt: draft.searchPrompt.trim() || DEFAULT_SHOPPING_SEARCH_PROMPT,
      takeoutRefreshPrompt: draft.takeoutRefreshPrompt.trim() || DEFAULT_TAKEOUT_REFRESH_PROMPT,
      takeoutSearchPrompt: draft.takeoutSearchPrompt.trim() || DEFAULT_TAKEOUT_SEARCH_PROMPT,
      deliveryMinMinutes: Math.min(dMin, dMax),
      deliveryMaxMinutes: Math.max(dMin, dMax),
      takeoutMinMinutes: Math.min(tMin, tMax),
      takeoutMaxMinutes: Math.max(tMin, tMax),
      mallCategories: draft.mallCategories.length > 0 ? draft.mallCategories : SHOPPING_RECOMMENDATION_CATEGORIES.map(c => ({ ...c })),
      takeoutCategories: draft.takeoutCategories.length > 0 ? draft.takeoutCategories : TAKEOUT_RECOMMENDATION_CATEGORIES.map(c => ({ ...c })),
    });
    onClose();
  }

  const variableHint = "可用变量：{{region}} 地区、{{currency}} 货币、{{categories}} 分类、{{query}} 搜索词";

  return (
    <div className="cp-shopping-translation-overlay" role="presentation" onClick={onClose}>
      <div
        className="cp-shopping-translation-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="购物设置"
        onClick={event => event.stopPropagation()}
        style={{ maxHeight: "82vh", display: "flex", flexDirection: "column", overflow: "hidden" }}
      >
        <div className="cp-shopping-translation-head" style={{ flexShrink: 0 }}>
          <span>购物与外卖设置</span>
          <button type="button" onClick={onClose}>Close</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "6px", marginBottom: "12px", flexShrink: 0 }}>
          {([
            { id: "prompts" as const, label: "全局提示词" },
            { id: "categories" as const, label: "分类提示词" },
            { id: "region_shipping" as const, label: "地区与物流" },
          ]).map(item => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                style={{
                  border: active ? "1px solid #1c1c1e" : "1px solid #e8e8eb",
                  background: active ? "#1c1c1e" : "#fff",
                  color: active ? "#fff" : "#3f3f46",
                  borderRadius: "14px",
                  padding: "8px 6px",
                  fontSize: "calc(11.5px*var(--app-text-scale,1))",
                  fontWeight: active ? 700 : 500,
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div style={{ overflowY: "auto", flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: "10px", paddingRight: "2px" }}>
          {tab === "prompts" && (
            <div style={{ border: "1px solid #eee", borderRadius: "16px", padding: "12px", background: "#fff" }}>
              <div style={{ marginBottom: "10px" }}>
                <strong style={{ display: "block", fontSize: "calc(12px*var(--app-text-scale,1))", color: "#222" }}>四套场景提示词</strong>
                <span style={{ display: "block", fontSize: "calc(11px*var(--app-text-scale,1))", color: "#888", marginTop: "3px", lineHeight: 1.4 }}>
                  {variableHint}
                </span>
              </div>
              {([
                { id: "refresh" as const, label: "网购 · 首页刷新", value: draft.refreshPrompt, key: "refreshPrompt" as const },
                { id: "search" as const, label: "网购 · 搜索结果", value: draft.searchPrompt, key: "searchPrompt" as const },
                { id: "takeout_refresh" as const, label: "外卖 · 首页刷新", value: draft.takeoutRefreshPrompt, key: "takeoutRefreshPrompt" as const },
                { id: "takeout_search" as const, label: "外卖 · 搜索结果", value: draft.takeoutSearchPrompt, key: "takeoutSearchPrompt" as const },
              ]).map(promptItem => {
                const isOpen = expandedPrompts.has(promptItem.id);
                return (
                  <div key={promptItem.id} className={`cp-shopping-settings-prompt${isOpen ? " is-open" : ""}`}>
                    <button
                      type="button"
                      className="cp-shopping-settings-prompt-head"
                      aria-expanded={isOpen}
                      onClick={() => setExpandedPrompts(curr => {
                        const next = new Set(curr);
                        if (next.has(promptItem.id)) next.delete(promptItem.id);
                        else next.add(promptItem.id);
                        return next;
                      })}
                    >
                      <span>{promptItem.label}</span>
                      <ChevronDown size={15} strokeWidth={2} />
                    </button>
                    {isOpen ? (
                      <textarea
                        className="cp-shopping-settings-prompt-textarea"
                        value={promptItem.value}
                        onChange={e => setDraft(curr => ({ ...curr, [promptItem.key]: e.target.value }))}
                      />
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}

          {tab === "categories" && (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                {([
                  { id: "mall" as const, label: "📦 网购分类" },
                  { id: "takeout" as const, label: "🛵 外卖分类" },
                ]).map(m => {
                  const active = categoryMode === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setCategoryMode(m.id);
                        setExpandedCatId(null);
                      }}
                      style={{
                        border: active ? "1px solid #1c1c1e" : "1px solid #e8e8eb",
                        background: active ? "#f2f2f4" : "#fff",
                        color: active ? "#18181b" : "#666",
                        borderRadius: "12px",
                        padding: "7px 10px",
                        fontSize: "calc(12px*var(--app-text-scale,1))",
                        fontWeight: active ? 700 : 500,
                      }}
                    >
                      {m.label}（{(m.id === "takeout" ? draft.takeoutCategories : draft.mallCategories).length}）
                    </button>
                  );
                })}
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                {activeCategoryList.map(cat => {
                  const isOpen = expandedCatId === cat.id;
                  return (
                    <div key={cat.id} style={{ border: "1px solid #eee", borderRadius: "14px", padding: "10px 12px", background: "#fff" }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "8px" }}>
                        <button
                          type="button"
                          onClick={() => setExpandedCatId(isOpen ? null : cat.id)}
                          style={{ flex: 1, minWidth: 0, border: "none", background: "transparent", textAlign: "left", padding: 0, display: "flex", alignItems: "center", justifyContent: "space-between", gap: "6px" }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <strong style={{ fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#222" }}>{cat.title}</strong>
                            {cat.customPrompt?.trim() && (
                              <span style={{ marginLeft: "6px", fontSize: "calc(10px*var(--app-text-scale,1))", background: "#f2f2f4", color: "#27272a", padding: "1px 6px", borderRadius: "8px", fontWeight: 600 }}>已设专属提示词</span>
                            )}
                            <div style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#888", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cat.subtitle || "无副标题"}</div>
                          </div>
                          <ChevronDown size={15} style={{ transform: isOpen ? "rotate(180deg)" : "none", transition: "transform 150ms" }} />
                        </button>
                        {activeCategoryList.length > 1 && (
                          <button
                            type="button"
                            aria-label="删除分类"
                            onClick={() => handleRemoveCategory(cat.id)}
                            style={{ border: "none", background: "transparent", color: "#dc2626", padding: "4px" }}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </div>

                      {isOpen && (
                        <div style={{ marginTop: "10px", paddingTop: "10px", borderTop: "1px dashed #eee", display: "flex", flexDirection: "column", gap: "8px" }}>
                          <div style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr", gap: "8px" }}>
                            <input
                              value={cat.title}
                              onChange={e => handleUpdateCategory(cat.id, { title: e.target.value })}
                              placeholder="分类名"
                              style={{ height: "32px", border: "1px solid #e8e8e8", borderRadius: "10px", padding: "0 8px", fontSize: "calc(12px*var(--app-text-scale,1))" }}
                            />
                            <input
                              value={cat.subtitle}
                              onChange={e => handleUpdateCategory(cat.id, { subtitle: e.target.value })}
                              placeholder="分类副标题"
                              style={{ height: "32px", border: "1px solid #e8e8e8", borderRadius: "10px", padding: "0 8px", fontSize: "calc(12px*var(--app-text-scale,1))" }}
                            />
                          </div>
                          <textarea
                            rows={3}
                            value={cat.customPrompt ?? ""}
                            onChange={e => handleUpdateCategory(cat.id, { customPrompt: e.target.value })}
                            placeholder="独立分类提示词（选填）：例如“只生成复古胶片相机和中古CCD，价格在500-2000之间”"
                            style={{ border: "1px solid #e8e8e8", borderRadius: "10px", padding: "8px", fontSize: "calc(11.5px*var(--app-text-scale,1))", lineHeight: 1.5, resize: "vertical" }}
                          />
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div style={{ border: "1px dashed #d4d4d8", borderRadius: "14px", padding: "10px 12px", background: "#fafafa", display: "flex", flexDirection: "column", gap: "8px" }}>
                <strong style={{ fontSize: "calc(12px*var(--app-text-scale,1))", color: "#18181b" }}>新增自定义分类</strong>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr", gap: "8px" }}>
                  <input
                    value={newCatTitle}
                    onChange={e => setNewCatTitle(e.target.value)}
                    placeholder="分类名称，如：二次元周边"
                    style={{ height: "32px", border: "1px solid #e4e4e7", borderRadius: "10px", padding: "0 8px", fontSize: "calc(12px*var(--app-text-scale,1))", background: "#fff" }}
                  />
                  <input
                    value={newCatSubtitle}
                    onChange={e => setNewCatSubtitle(e.target.value)}
                    placeholder="副标题说明（选填）"
                    style={{ height: "32px", border: "1px solid #e4e4e7", borderRadius: "10px", padding: "0 8px", fontSize: "calc(12px*var(--app-text-scale,1))", background: "#fff" }}
                  />
                </div>
                <textarea
                  rows={2}
                  value={newCatPrompt}
                  onChange={e => setNewCatPrompt(e.target.value)}
                  placeholder="专属提示词要求（选填），局部刷新本分类时优先遵循"
                  style={{ border: "1px solid #e4e4e7", borderRadius: "10px", padding: "8px", fontSize: "calc(11.5px*var(--app-text-scale,1))", background: "#fff", resize: "vertical" }}
                />
                <button
                  type="button"
                  disabled={!newCatTitle.trim()}
                  onClick={handleAddCategory}
                  style={{ alignSelf: "flex-end", border: "none", background: newCatTitle.trim() ? "#1c1c1e" : "#e4e4e7", color: newCatTitle.trim() ? "#fff" : "#a1a1aa", borderRadius: "12px", padding: "6px 12px", fontSize: "calc(11.5px*var(--app-text-scale,1))", fontWeight: 600, display: "inline-flex", alignItems: "center", gap: "4px" }}
                >
                  <Plus size={13} />
                  <span>添加分类</span>
                </button>
              </div>
            </>
          )}

          {tab === "region_shipping" && (
            <>
              <div style={{ border: "1px solid #eee", borderRadius: "16px", padding: "12px", background: "#fff", display: "flex", flexDirection: "column", gap: "10px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <Globe size={15} color="#18181b" />
                  <strong style={{ fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#222" }}>多地区商城站点</strong>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: "6px" }}>
                  {SHOPPING_REGIONS.map(region => {
                    const active = draft.activeRegionId === region.id;
                    return (
                      <button
                        key={region.id}
                        type="button"
                        onClick={() => setDraft(curr => ({ ...curr, activeRegionId: region.id as ShoppingRegionId }))}
                        style={{
                          border: active ? "1.5px solid #1c1c1e" : "1px solid #e8e8eb",
                          background: active ? "#f2f2f4" : "#fff",
                          color: active ? "#18181b" : "#444",
                          borderRadius: "12px",
                          padding: "7px 6px",
                          fontSize: "calc(11.5px*var(--app-text-scale,1))",
                          fontWeight: active ? 700 : 500,
                        }}
                      >
                        {region.flag} {region.shortLabel}
                      </button>
                    );
                  })}
                </div>
                {draft.activeRegionId === "CUSTOM" && (
                  <div style={{ display: "grid", gridTemplateColumns: "1.5fr 1fr", gap: "8px" }}>
                    <input
                      value={draft.customRegionName}
                      onChange={e => setDraft(curr => ({ ...curr, customRegionName: e.target.value }))}
                      placeholder="自定义地区名（如：星际商业区）"
                      style={{ height: "34px", border: "1px solid #eee", borderRadius: "10px", padding: "0 10px", fontSize: "calc(12px*var(--app-text-scale,1))" }}
                    />
                    <input
                      value={draft.customCurrencySymbol}
                      onChange={e => setDraft(curr => ({ ...curr, customCurrencySymbol: e.target.value }))}
                      placeholder="货币符号（如：¤）"
                      style={{ height: "34px", border: "1px solid #eee", borderRadius: "10px", padding: "0 10px", fontSize: "calc(12px*var(--app-text-scale,1))" }}
                    />
                  </div>
                )}
              </div>

              <div style={{ border: "1px solid #eee", borderRadius: "16px", padding: "12px", background: "#fff", display: "flex", flexDirection: "column", gap: "10px" }}>
                <strong style={{ fontSize: "calc(12.5px*var(--app-text-scale,1))", color: "#222" }}>物流与配送时间模拟（分钟）</strong>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "8px" }}>
                  <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#777" }}>网购最短（同城/境内）</span>
                    <input
                      type="number"
                      min={1}
                      max={10080}
                      value={draft.deliveryMinMinutes}
                      onChange={e => setDraft(curr => ({ ...curr, deliveryMinMinutes: clampMinutes(Number(e.target.value), DEFAULT_DELIVERY_MIN_MINUTES) }))}
                      style={{ height: "34px", border: "1px solid #eee", borderRadius: "10px", padding: "0 10px", fontSize: "calc(12px*var(--app-text-scale,1))" }}
                    />
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#777" }}>网购最长（跨境自动延长）</span>
                    <input
                      type="number"
                      min={1}
                      max={10080}
                      value={draft.deliveryMaxMinutes}
                      onChange={e => setDraft(curr => ({ ...curr, deliveryMaxMinutes: clampMinutes(Number(e.target.value), DEFAULT_DELIVERY_MAX_MINUTES) }))}
                      style={{ height: "34px", border: "1px solid #eee", borderRadius: "10px", padding: "0 10px", fontSize: "calc(12px*var(--app-text-scale,1))" }}
                    />
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#777" }}>外卖最短送达</span>
                    <input
                      type="number"
                      min={1}
                      max={10080}
                      value={draft.takeoutMinMinutes}
                      onChange={e => setDraft(curr => ({ ...curr, takeoutMinMinutes: clampMinutes(Number(e.target.value), DEFAULT_TAKEOUT_MIN_MINUTES) }))}
                      style={{ height: "34px", border: "1px solid #eee", borderRadius: "10px", padding: "0 10px", fontSize: "calc(12px*var(--app-text-scale,1))" }}
                    />
                  </label>
                  <label style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
                    <span style={{ fontSize: "calc(11px*var(--app-text-scale,1))", color: "#777" }}>外卖最长送达</span>
                    <input
                      type="number"
                      min={1}
                      max={10080}
                      value={draft.takeoutMaxMinutes}
                      onChange={e => setDraft(curr => ({ ...curr, takeoutMaxMinutes: clampMinutes(Number(e.target.value), DEFAULT_TAKEOUT_MAX_MINUTES) }))}
                      style={{ height: "34px", border: "1px solid #eee", borderRadius: "10px", padding: "0 10px", fontSize: "calc(12px*var(--app-text-scale,1))" }}
                    />
                  </label>
                </div>
                <label style={{ display: "flex", alignItems: "center", gap: "8px", fontSize: "calc(12px*var(--app-text-scale,1))", color: "#444", cursor: "pointer", paddingTop: "4px" }}>
                  <input
                    type="checkbox"
                    checked={draft.enableSurpriseAutoNotify}
                    onChange={e => setDraft(curr => ({ ...curr, enableSurpriseAutoNotify: e.target.checked }))}
                    style={{ accentColor: "#18181b" }}
                  />
                  <span>惊喜订单到达后自动向角色私聊发送达礼物卡（未送达前严防剧透）</span>
                </label>
              </div>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAddressBook();
                }}
                style={{ border: "1px solid #eee", borderRadius: "16px", padding: "12px 14px", background: "#fff", display: "flex", alignItems: "center", justifyContent: "space-between", color: "#222", fontSize: "calc(12.5px*var(--app-text-scale,1))", fontWeight: 600 }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                  <MapPin size={16} color="#18181b" />
                  <span>管理收货地址簿</span>
                </span>
                <span style={{ fontSize: "calc(11.5px*var(--app-text-scale,1))", color: "#888" }}>{addressCount} 条地址 ›</span>
              </button>
            </>
          )}
        </div>

        <div style={{ display: "flex", gap: "10px", justifyContent: "space-between", marginTop: "12px", flexShrink: 0 }}>
          <button
            type="button"
            onClick={handleResetCurrentTab}
            style={{ border: "1px solid #eee", background: "#fff", color: "#555", borderRadius: "16px", padding: "9px 12px", fontSize: "calc(12px*var(--app-text-scale,1))", display: "inline-flex", alignItems: "center", gap: "5px" }}
          >
            <RotateCcw size={13} />
            <span>恢复本页默认</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            style={{ border: "none", background: "#1c1c1e", color: "#fff", borderRadius: "16px", padding: "9px 20px", fontSize: "calc(12.5px*var(--app-text-scale,1))", fontWeight: 600 }}
          >
            保存设置
          </button>
        </div>
      </div>
    </div>
  );
}
