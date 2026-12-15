"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookHeart, Bot, ChevronLeft, Clock3, Plus, Send, Sparkles, Trash2, X } from "lucide-react";
import { loadCharacters } from "@/lib/character-storage";
import type { Character } from "@/lib/character-types";
import { resolveUserIdentity } from "@/lib/settings-storage";
import { loadDiaryEntryFontAssetId, loadDiaryEntryFontScale } from "@/lib/diary-entry-storage";
import { getThemeAssetDataUrl } from "@/lib/theme-storage";
import {
  appendExchangeDiaryEntry,
  createExchangeDiaryBook,
  deleteExchangeDiaryBook,
  deleteExchangeDiaryEntry,
  DIARY_EXCHANGE_UPDATED_EVENT,
  loadExchangeDiaryBooks,
  updateExchangeDiaryBook,
  type ExchangeDiaryBook,
} from "@/lib/diary-exchange-storage";
import { generateExchangeDiaryTurn } from "@/lib/diary-exchange-engine";
import { DiaryTranslateBar } from "./diary-translate-bar";
import { useDiaryPaperFont } from "./use-diary-paper-font";

export function DiaryExchangePage({
  onBack,
  onNotice,
}: {
  onBack: () => void;
  onNotice?: (message: string) => void;
}) {
  const [books, setBooks] = useState<ExchangeDiaryBook[]>(() => loadExchangeDiaryBooks());
  const [characters, setCharacters] = useState<Character[]>(() => loadCharacters());
  const [activeBookId, setActiveBookId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newCharId, setNewCharId] = useState<string>(() => loadCharacters()[0]?.id || "");
  const [newTitle, setNewTitle] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newAutoReply, setNewAutoReply] = useState(false);
  const [newAutoHours, setNewAutoHours] = useState(24);

  const [draftTitle, setDraftTitle] = useState("");
  const [draftMood, setDraftMood] = useState("");
  const [draftWeather, setDraftWeather] = useState("");
  const [draftBody, setDraftBody] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);
  const [busyBookId, setBusyBookId] = useState<string | null>(null);
  const [fontDataUrl, setFontDataUrl] = useState<string | null>(null);
  const fontStyle = useDiaryPaperFont(fontDataUrl, loadDiaryEntryFontScale());
  const autoTriggeredRef = useRef<Set<string>>(new Set());

  const refresh = useCallback(() => {
    setBooks(loadExchangeDiaryBooks());
    setCharacters(loadCharacters());
  }, []);

  useEffect(() => {
    const assetId = loadDiaryEntryFontAssetId();
    if (!assetId) return;
    let active = true;
    void getThemeAssetDataUrl(assetId).then(url => { if (active) setFontDataUrl(url); }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    window.addEventListener(DIARY_EXCHANGE_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(DIARY_EXCHANGE_UPDATED_EVENT, refresh);
  }, [refresh]);

  const activeBook = useMemo(
    () => books.find(item => item.id === activeBookId) ?? null,
    [books, activeBookId],
  );
  const activeChar = useMemo(
    () => (activeBook ? characters.find(c => c.id === activeBook.characterId) ?? null : null),
    [activeBook, characters],
  );

  const requestCharacterTurn = useCallback(async (book: ExchangeDiaryBook, silent = false) => {
    if (busyBookId) return;
    setBusyBookId(book.id);
    try {
      const generated = await generateExchangeDiaryTurn(book);
      appendExchangeDiaryEntry(book.id, {
        author: "character",
        authorName: book.characterName,
        title: generated.title,
        mood: generated.mood,
        weather: generated.weather,
        body: generated.body,
      });
      refresh();
      if (!silent) onNotice?.(`${book.characterName} 写下了交换日记的新一页`);
    } catch (err) {
      if (!silent) onNotice?.(err instanceof Error ? err.message : "角色回写失败，请重试");
    } finally {
      setBusyBookId(null);
    }
  }, [busyBookId, onNotice, refresh]);

  // 打开交换日记时，如开启了定时自动回写且最新一页是我写的且已到时间，自动补写一页。
  useEffect(() => {
    const now = Date.now();
    for (const book of books) {
      if (!book.autoReplyEnabled || autoTriggeredRef.current.has(book.id)) continue;
      const last = book.entries[book.entries.length - 1];
      if (!last || last.author !== "user") continue;
      const elapsed = now - Date.parse(last.createdAt);
      if (Number.isFinite(elapsed) && elapsed >= book.autoReplyHours * 3600_000) {
        autoTriggeredRef.current.add(book.id);
        void requestCharacterTurn(book, true);
        break;
      }
    }
  }, [books, requestCharacterTurn]);

  const handleCreateBook = () => {
    const char = characters.find(c => c.id === newCharId);
    if (!char) { onNotice?.("请先选择一位角色"); return; }
    const book = createExchangeDiaryBook({
      characterId: char.id,
      characterName: char.name,
      title: newTitle.trim() || `与 ${char.name} 的交换日记`,
      description: newDesc.trim(),
      autoReplyEnabled: newAutoReply,
      autoReplyHours: newAutoHours,
    });
    setCreateOpen(false);
    setNewTitle("");
    setNewDesc("");
    refresh();
    setActiveBookId(book.id);
  };

  const handleWriteMyPage = async (alsoTriggerReply: boolean) => {
    if (!activeBook || !draftBody.trim()) return;
    const userName = resolveUserIdentity(activeBook.characterId, "diary")?.name || "我";
    appendExchangeDiaryEntry(activeBook.id, {
      author: "user",
      authorName: userName,
      title: draftTitle.trim() || "写给你的这一页",
      mood: draftMood.trim(),
      weather: draftWeather.trim(),
      body: draftBody.trim(),
    });
    setDraftTitle("");
    setDraftMood("");
    setDraftWeather("");
    setDraftBody("");
    setComposerOpen(false);
    refresh();
    if (alsoTriggerReply) {
      const latestBook = loadExchangeDiaryBooks().find(b => b.id === activeBook.id);
      if (latestBook) await requestCharacterTurn(latestBook);
    } else {
      onNotice?.("已写下交换日记的一页");
    }
  };

  return (
    <section className="diary-entry-app" style={fontStyle}>
      <header className="diary-entry-header">
        <button
          type="button"
          className="diary-icon-btn"
          onClick={() => (activeBook ? setActiveBookId(null) : onBack())}
          aria-label="返回"
        >
          <ChevronLeft size={21} />
        </button>
        <div className="diary-entry-header-title">
          <h1>{activeBook ? activeBook.title : "交换日记"}</h1>
          <span>{activeBook ? `与 ${activeBook.characterName} 合写 · 共 ${activeBook.entries.length} 页` : "与角色轮流书写的纸质交换本"}</span>
        </div>
        {!activeBook ? (
          <button type="button" className="diary-icon-btn" onClick={() => setCreateOpen(true)} aria-label="新建交换日记本">
            <Plus size={19} />
          </button>
        ) : (
          <button type="button" className="diary-icon-btn" onClick={() => setComposerOpen(v => !v)} aria-label="写新一页">
            <Plus size={19} />
          </button>
        )}
      </header>

      <main className="diary-entry-main" style={{ padding: "14px 16px 32px" }}>
        {!activeBook ? (
          books.length === 0 ? (
            <div className="diary-entry-empty">
              <BookHeart size={34} strokeWidth={1.5} />
              <h2>还没有交换日记本</h2>
              <p>挑一位角色开一本合写本，你写一页，再递给 TA 接写下一页。</p>
              <button type="button" onClick={() => setCreateOpen(true)}>开一本交换日记</button>
            </div>
          ) : (
            <div className="diary-entry-list">
              {books.map((book) => {
                const char = characters.find(c => c.id === book.characterId);
                const last = book.entries[book.entries.length - 1];
                return (
                  <button
                    key={book.id}
                    type="button"
                    className="diary-entry-card"
                    onClick={() => setActiveBookId(book.id)}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10, width: "100%" }}>
                      <div style={{ width: 36, height: 36, borderRadius: "50%", overflow: "hidden", background: "rgba(120,102,82,0.12)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                        {char?.avatar ? <img src={char.avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <Bot size={16} />}
                      </div>
                      <div style={{ minWidth: 0, flex: 1, textAlign: "left" }}>
                        <strong style={{ display: "block" }}>{book.title}</strong>
                        <span className="diary-entry-card-meta">
                          与 {book.characterName} · {book.entries.length} 页{book.autoReplyEnabled ? ` · 每 ${book.autoReplyHours}h 自动回写` : ""}
                        </span>
                      </div>
                    </div>
                    {last && (
                      <span className="diary-entry-card-text">
                        {last.authorName}：{last.title} — {last.body.replace(/\s+/g, " ").slice(0, 72)}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            {/* 顶部操作与定时回写栏 */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 8,
                padding: "10px 12px",
                borderRadius: 14,
                background: "rgba(255,252,245,0.86)",
                border: "1px solid rgba(120,102,82,0.18)",
              }}
            >
              <button type="button" className="diary-entry-confirm-btn" style={{ margin: 0, width: "auto", padding: "7px 14px", fontSize: 12.5 }} onClick={() => setComposerOpen(v => !v)}>
                {composerOpen ? "收起写字板" : "我来写一页"}
              </button>
              <button
                type="button"
                disabled={busyBookId === activeBook.id}
                onClick={() => { void requestCharacterTurn(activeBook); }}
                style={{
                  border: "1px solid rgba(120,102,82,0.28)",
                  borderRadius: 999,
                  background: "#fff",
                  padding: "6px 12px",
                  fontSize: 12,
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 5,
                  cursor: "pointer",
                }}
              >
                <Sparkles size={13} />
                <span>{busyBookId === activeBook.id ? `${activeBook.characterName} 正在提笔…` : `请 ${activeBook.characterName} 接写一页`}</span>
              </button>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5, marginLeft: "auto", opacity: 0.8 }}>
                <Clock3 size={12} />
                <input
                  type="checkbox"
                  checked={activeBook.autoReplyEnabled}
                  onChange={(e) => {
                    updateExchangeDiaryBook(activeBook.id, { autoReplyEnabled: e.target.checked });
                    refresh();
                  }}
                />
                <span>定时回写</span>
                {activeBook.autoReplyEnabled && (
                  <input
                    type="number"
                    min={1}
                    max={168}
                    value={activeBook.autoReplyHours}
                    onChange={(e) => {
                      updateExchangeDiaryBook(activeBook.id, { autoReplyHours: Math.max(1, Math.min(168, Number(e.target.value) || 24)) });
                      refresh();
                    }}
                    style={{ width: 46, border: "1px solid rgba(120,102,82,0.25)", borderRadius: 6, padding: "1px 4px", fontSize: 11.5 }}
                  />
                )}
                {activeBook.autoReplyEnabled && <span>h</span>}
              </label>
              <button
                type="button"
                title="删除这本交换日记"
                onClick={() => {
                  if (!window.confirm(`确定删除《${activeBook.title}》及全部页面吗？`)) return;
                  deleteExchangeDiaryBook(activeBook.id);
                  setActiveBookId(null);
                  refresh();
                }}
                style={{ border: 0, background: "transparent", color: "#b34a35", padding: 4, cursor: "pointer" }}
              >
                <Trash2 size={14} />
              </button>
            </div>

            {composerOpen && (
              <div className="diary-entry-detail-paper" style={{ position: "relative", padding: "16px 14px" }}>
                <div style={{ display: "grid", gridTemplateColumns: "1fr 84px 84px", gap: 6, marginBottom: 8 }}>
                  <input value={draftTitle} onChange={e => setDraftTitle(e.target.value)} placeholder="这一页的标题（选填）" style={{ border: "1px solid rgba(120,102,82,0.22)", borderRadius: 8, padding: "6px 9px", fontSize: 13 }} />
                  <input value={draftWeather} onChange={e => setDraftWeather(e.target.value)} placeholder="天气" style={{ border: "1px solid rgba(120,102,82,0.22)", borderRadius: 8, padding: "6px 8px", fontSize: 12 }} />
                  <input value={draftMood} onChange={e => setDraftMood(e.target.value)} placeholder="心情" style={{ border: "1px solid rgba(120,102,82,0.22)", borderRadius: 8, padding: "6px 8px", fontSize: 12 }} />
                </div>
                <textarea
                  rows={5}
                  value={draftBody}
                  onChange={e => setDraftBody(e.target.value)}
                  placeholder={`写给 ${activeBook.characterName} 的这一页…`}
                  style={{ width: "100%", border: "1px solid rgba(120,102,82,0.22)", borderRadius: 10, padding: 10, fontSize: 13.5, lineHeight: 1.7, resize: "vertical" }}
                />
                <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", marginTop: 10 }}>
                  <button type="button" disabled={!draftBody.trim() || busyBookId === activeBook.id} onClick={() => { void handleWriteMyPage(false); }} style={{ border: "1px solid rgba(120,102,82,0.28)", borderRadius: 999, background: "#fff", padding: "6px 14px", fontSize: 12.5, cursor: "pointer" }}>仅保存这页</button>
                  <button type="button" disabled={!draftBody.trim() || busyBookId === activeBook.id} onClick={() => { void handleWriteMyPage(true); }} className="diary-entry-confirm-btn" style={{ margin: 0, width: "auto", padding: "6px 14px", fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Send size={12} />
                    <span>写完并递给 TA</span>
                  </button>
                </div>
              </div>
            )}

            {activeBook.entries.length === 0 ? (
              <div className="diary-entry-empty" style={{ padding: "36px 12px" }}>
                <p>纸页还是空白的。点上方「我来写一页」或直接请 {activeChar?.name || activeBook.characterName} 开篇。</p>
              </div>
            ) : (
              [...activeBook.entries].reverse().map((entry) => (
                <article
                  key={entry.id}
                  className="diary-entry-detail-paper"
                  style={{ position: "relative", padding: "16px 16px 14px" }}
                >
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 6 }}>
                    <div style={{ fontSize: 11.5, opacity: 0.7 }}>
                      <strong>{entry.authorName}</strong> · {entry.dateLabel}{entry.weather ? ` · ${entry.weather}` : ""}{entry.mood ? ` · ${entry.mood}` : ""}
                    </div>
                    <button
                      type="button"
                      aria-label="删除这页"
                      onClick={() => {
                        deleteExchangeDiaryEntry(activeBook.id, entry.id);
                        refresh();
                      }}
                      style={{ border: 0, background: "transparent", opacity: 0.5, cursor: "pointer" }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                  <h3 style={{ margin: "0 0 8px", fontSize: 16, fontWeight: 700 }}>{entry.title}</h3>
                  <div className="diary-entry-paragraph" style={{ whiteSpace: "pre-wrap", lineHeight: 1.75 }}>{entry.body}</div>
                  <DiaryTranslateBar
                    compact
                    entryKey={`exchange:${activeBook.id}:${entry.id}`}
                    title={entry.title}
                    body={entry.body}
                    characterId={activeBook.characterId}
                  />
                </article>
              ))
            )}
          </div>
        )}
      </main>

      {createOpen && (
        <div className="nw-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setCreateOpen(false)}>
          <section className="diary-entry-settings" onClick={e => e.stopPropagation()}>
            <header>
              <div>
                <h2>新建交换日记本</h2>
                <p>和一位角色合写纸质交换本，支持手动接写与定时回写。</p>
              </div>
              <button type="button" className="diary-icon-btn" onClick={() => setCreateOpen(false)} aria-label="关闭">
                <X size={18} />
              </button>
            </header>
            <div style={{ display: "flex", flexDirection: "column", gap: 12, paddingTop: 6 }}>
              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5 }}>
                <span>合写角色</span>
                <select value={newCharId} onChange={e => setNewCharId(e.target.value)} className="ui-select">
                  {characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5 }}>
                <span>日记本名称</span>
                <input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="例如：我们的交换笔记本" className="ui-input" maxLength={60} />
              </label>
              <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5 }}>
                <span>本子简介 / 约定（选填）</span>
                <input value={newDesc} onChange={e => setNewDesc(e.target.value)} placeholder="例如：每天睡前交换一件小事" className="ui-input" maxLength={140} />
              </label>
              <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12.5 }}>
                <span>我写完后超过指定小时自动回写</span>
                <input type="checkbox" checked={newAutoReply} onChange={e => setNewAutoReply(e.target.checked)} />
              </label>
              {newAutoReply && (
                <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12.5 }}>
                  <span>自动回写间隔（小时）</span>
                  <input type="number" min={1} max={168} value={newAutoHours} onChange={e => setNewAutoHours(Math.max(1, Math.min(168, Number(e.target.value) || 24)))} className="ui-input" style={{ width: 90 }} />
                </label>
              )}
              <button type="button" className="diary-entry-confirm-btn" onClick={handleCreateBook}>创建交换本</button>
            </div>
          </section>
        </div>
      )}
    </section>
  );
}
