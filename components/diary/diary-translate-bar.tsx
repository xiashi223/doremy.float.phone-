"use client";

import { useEffect, useState } from "react";
import { Languages, RefreshCw } from "lucide-react";
import {
  DIARY_PREFS_UPDATED_EVENT,
  DIARY_TRANSLATE_PRESETS,
  getCachedDiaryTranslation,
  loadDiaryTranslatePrefs,
  resolveTargetSpec,
  translateDiaryContent,
  type DiaryTranslationResult,
} from "@/lib/diary-translation";

export type DiaryTranslateViewMode = "original" | "translated" | "bilingual";

export function DiaryTranslateBar({
  entryKey,
  title,
  body,
  characterId,
  compact = false,
}: {
  entryKey: string;
  title?: string;
  body: string;
  characterId?: string;
  compact?: boolean;
}) {
  const [presetId, setPresetId] = useState<string>(() => loadDiaryTranslatePrefs().defaultPresetId);
  const [customTarget, setCustomTarget] = useState<string>(() => loadDiaryTranslatePrefs().customTargetLabel);
  const [viewMode, setViewMode] = useState<DiaryTranslateViewMode>("bilingual");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<DiaryTranslationResult | null>(null);

  useEffect(() => {
    const sync = () => {
      const prefs = loadDiaryTranslatePrefs();
      setPresetId(prefs.defaultPresetId);
      setCustomTarget(prefs.customTargetLabel);
    };
    window.addEventListener(DIARY_PREFS_UPDATED_EVENT, sync);
    return () => window.removeEventListener(DIARY_PREFS_UPDATED_EVENT, sync);
  }, []);

  const spec = resolveTargetSpec(presetId, customTarget);

  useEffect(() => {
    const cached = getCachedDiaryTranslation(entryKey, spec.cacheKey);
    setResult(cached);
    setError("");
  }, [entryKey, spec.cacheKey]);

  const runTranslate = async (force = false) => {
    if (busy || !body.trim()) return;
    setBusy(true);
    setError("");
    try {
      const res = await translateDiaryContent({
        entryKey,
        title,
        body,
        presetId,
        customTargetLabel: customTarget,
        characterId,
        force,
      });
      setResult(res);
      setOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "翻译失败，请重试。");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        margin: compact ? "8px 0 6px" : "10px 0 14px",
        padding: "8px 10px",
        borderRadius: 12,
        border: "1px dashed rgba(120, 102, 82, 0.28)",
        background: "rgba(255, 252, 245, 0.72)",
        fontSize: 12,
      }}
    >
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <Languages size={14} style={{ opacity: 0.72, flexShrink: 0 }} />
        <select
          aria-label="选择翻译目标语种"
          value={presetId}
          disabled={busy}
          onChange={(e) => setPresetId(e.target.value)}
          style={{
            border: "1px solid rgba(120,102,82,0.22)",
            borderRadius: 8,
            background: "#fff",
            padding: "3px 8px",
            fontSize: 12,
            color: "inherit",
            maxWidth: 155,
          }}
        >
          {DIARY_TRANSLATE_PRESETS.map((item) => (
            <option key={item.id} value={item.id}>{item.label}</option>
          ))}
          <option value="custom">自定义语种/腔调…</option>
        </select>
        {presetId === "custom" && (
          <input
            type="text"
            value={customTarget}
            disabled={busy}
            placeholder="如：火星文 / 中二翻译腔"
            maxLength={40}
            onChange={(e) => setCustomTarget(e.target.value)}
            style={{
              border: "1px solid rgba(120,102,82,0.22)",
              borderRadius: 8,
              background: "#fff",
              padding: "3px 8px",
              fontSize: 12,
              width: 135,
              color: "inherit",
            }}
          />
        )}
        <button
          type="button"
          disabled={busy || !body.trim()}
          onClick={() => {
            if (result && !open) { setOpen(true); return; }
            if (result && open) { setOpen(false); return; }
            void runTranslate(false);
          }}
          style={{
            border: "1px solid rgba(120,102,82,0.28)",
            borderRadius: 999,
            background: open && result ? "rgba(120,102,82,0.14)" : "#fff",
            padding: "3px 10px",
            fontSize: 11.5,
            fontWeight: 600,
            color: "inherit",
            cursor: "pointer",
          }}
        >
          {busy ? "翻译中…" : result ? (open ? "收起译文" : `查看${result.targetLabel}译文`) : "翻译本篇"}
        </button>
        {result && open && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => setViewMode(m => m === "bilingual" ? "translated" : "bilingual")}
              style={{
                border: 0,
                background: "transparent",
                fontSize: 11,
                textDecoration: "underline",
                opacity: 0.75,
                cursor: "pointer",
                color: "inherit",
              }}
            >
              {viewMode === "bilingual" ? "仅看译文卡片" : "双语对照模式"}
            </button>
            <button
              type="button"
              disabled={busy}
              title="重新翻译（覆盖本地缓存）"
              onClick={() => { void runTranslate(true); }}
              style={{
                marginLeft: "auto",
                border: 0,
                background: "transparent",
                display: "inline-flex",
                alignItems: "center",
                gap: 3,
                fontSize: 11,
                opacity: 0.72,
                cursor: "pointer",
                color: "inherit",
              }}
            >
              <RefreshCw size={12} />
              <span>重译</span>
            </button>
          </>
        )}
      </div>

      {error && (
        <p style={{ margin: "6px 0 0", color: "#b33a3a", fontSize: 11.5 }}>{error}</p>
      )}

      {result && open && (
        <div
          style={{
            marginTop: 8,
            paddingTop: 8,
            borderTop: "1px dashed rgba(120,102,82,0.22)",
            lineHeight: 1.7,
            whiteSpace: "pre-wrap",
          }}
        >
          <div style={{ fontSize: 11, opacity: 0.62, marginBottom: 4 }}>
            译文 · {result.targetLabel}{viewMode === "bilingual" ? "（对照）" : ""}
          </div>
          {result.title && (
            <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 4 }}>{result.title}</div>
          )}
          <div style={{ fontSize: 13 }}>{result.body}</div>
        </div>
      )}
    </div>
  );
}
