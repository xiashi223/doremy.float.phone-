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
  type ExchangeDiaryEntry,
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
  const [viewingEntry, setViewingEntry] = useState<ExchangeDiaryEntry | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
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
      title: draftTitle.trim(),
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
    <section className="diary-app diary-entry-app personal-notes-app personal-diary-app" style={fontStyle}>
      <header className="diary-app-header" inert={composerOpen || Boolean(viewingEntry) || createOpen || settingsOpen || undefined}>
        <button
          type="button"
          className="diary-icon-btn"
          onClick={() => (activeBook ? setActiveBookId(null) : onBack())}
          aria-label="返回"
        >
          <ChevronLeft size={20} />
        </button>
        <div>
          <h1>{activeBook ? activeBook.title : "交换日记"}</h1>
        </div>
        {!activeBook ? (
          <button type="button" className="diary-icon-btn personal-notes-add" onClick={() => setCreateOpen(true)} aria-label="新建交换日记本">
            <Plus size={22} />
          </button>
        ) : (
          <button type="button" className="diary-icon-btn personal-notes-add" onClick={() => setComposerOpen(true)} aria-label="写新一页">
            <Plus size={22} />
          </button>
        )}
      </header>

      <main className="diary-entry-main personal-notes-main" inert={composerOpen || Boolean(viewingEntry) || createOpen || settingsOpen || undefined}>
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
                const preview = last ? last.body.trim().replace(/\s+/g, " ") : (book.description || "点开写下第一页");
                return (
                  <button
                    key={book.id}
                    type="button"
                    className="diary-entry-card"
                    onClick={() => setActiveBookId(book.id)}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 10, width: "100%", marginBottom: 6 }}>
                      <div style={{ width: 32, height: 32, borderRadius: "50%", overflow: "hidden", background: "rgba(120,102,82,0.12)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                        {char?.avatar ? <img src={char.avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : <Bot size={15} />}
                      </div>
                      <strong style={{ flex: 1, minWidth: 0 }}>{book.title}</strong>
                    </div>
                    <span className="diary-entry-card-text">
                      {last ? `${last.authorName}：${preview}` : preview}
                    </span>
                    <span className="diary-entry-card-meta">
                      <span>与 {book.characterName} · 共 {book.entries.length} 页{book.autoReplyEnabled ? ` · 每${book.autoReplyHours}h回写` : ""}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          )
        ) : (
          <>
            <div className="personal-note-list-actions">
              <button type="button" onClick={() => setComposerOpen(true)}>
                <Plus size={16} /> 我来写一页
              </button>
              <button
                type="button"
                disabled={busyBookId === activeBook.id}
                onClick={() => { void requestCharacterTurn(activeBook); }}
              >
                <Sparkles size={15} />
                {busyBookId === activeBook.id ? `${activeBook.characterName} 执笔中…` : `请 ${activeBook.characterName} 接写`}
              </button>
              <button
                type="button"
                style={{ flex: "0 0 auto", padding: "0 12px" }}
                onClick={() => setSettingsOpen(true)}
                aria-label="交换本设置"
                title="定时回写与删除"
              >
                <Clock3 size={15} />
              </button>
            </div>

            {activeBook.entries.length === 0 ? (
              <div className="diary-entry-empty">
                <BookHeart size={34} strokeWidth={1.5} />
                <h2>纸页还是空白的</h2>
                <p>点上方「我来写一页」，或直接请 {activeChar?.name || activeBook.characterName} 写下开篇第一页。</p>
                <button type="button" onClick={() => setComposerOpen(true)}>写下第一页</button>
              </div>
            ) : (
              <div className="diary-entry-list">
                {[...activeBook.entries].reverse().map((entry) => {
                  const hasCustomTitle = Boolean(entry.title && entry.title !== "写给你的这一页" && entry.title !== "交换的一页");
                  const preview = entry.body.trim().replace(/\s+/g, " ");
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      className="diary-entry-card"
                      onClick={() => setViewingEntry(entry)}
                    >
                      {hasCustomTitle && <strong>{entry.title}</strong>}
                      <span className="diary-entry-card-text">{preview}</span>
                      <span className="diary-entry-card-meta">
                        <span>{entry.authorName}{entry.weather ? ` · ${entry.weather}` : ""}{entry.mood ? ` · ${entry.mood}` : ""}</span>
                        <time>{entry.dateLabel}</time>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      {/* 写新一页：沿用「我的日记」纸夹子弹窗样式 */}
      {composerOpen && activeBook && (
        <div className="nw-modal-backdrop personal-note-overlay" onClick={() => setComposerOpen(false)}>
          <div
            className="diary-entry-detail-paper personal-note-editor"
            role="dialog"
            aria-modal="true"
            aria-label="写下交换日记的一页"
            onClick={e => e.stopPropagation()}
          >
            <span className="diary-entry-paper-clip" aria-hidden="true" />
            <div className="diary-entry-detail-scroll">
              <header>
                <div>
                  <div style={{ display: "flex", gap: 10, marginBottom: 4 }}>
                    <input
                      className="personal-note-date"
                      placeholder="天气（选填）"
                      value={draftWeather}
                      onChange={e => setDraftWeather(e.target.value)}
                      style={{ width: 96 }}
                    />
                    <input
                      className="personal-note-date"
                      placeholder="心情（选填）"
                      value={draftMood}
                      onChange={e => setDraftMood(e.target.value)}
                      style={{ width: 96 }}
                    />
                  </div>
                  <input
                    className="personal-note-title"
                    placeholder="标题（选填）"
                    value={draftTitle}
                    onChange={e => setDraftTitle(e.target.value)}
                  />
                </div>
                <button type="button" onClick={() => setComposerOpen(false)} aria-label="关闭">
                  <X size={19} />
                </button>
              </header>
              <textarea
                className="personal-note-writing diary-entry-paragraph"
                placeholder={`写给 ${activeBook.characterName} 的这一页…`}
                value={draftBody}
                onChange={e => setDraftBody(e.target.value)}
              />
            </div>
            <footer className="personal-notes-actions">
              <button
                type="button"
                className="personal-note-delete"
                disabled={!draftBody.trim() || busyBookId === activeBook.id}
                onClick={() => { void handleWriteMyPage(false); }}
              >
                仅存这页
              </button>
              <button
                type="button"
                className="diary-entry-confirm-btn"
                disabled={!draftBody.trim() || busyBookId === activeBook.id}
                onClick={() => { void handleWriteMyPage(true); }}
              >
                <Send size={14} style={{ marginRight: 4 }} />
                写完递给 TA
              </button>
            </footer>
          </div>
        </div>
      )}

      {/* 查看单页详情：沿用「我的日记」纸夹子弹窗样式 */}
      {viewingEntry && activeBook && (
        <div className="nw-modal-backdrop personal-note-overlay" onClick={() => setViewingEntry(null)}>
          <div
            className="diary-entry-detail-paper personal-note-editor"
            role="dialog"
            aria-modal="true"
            aria-label="查看交换日记"
            onClick={e => e.stopPropagation()}
          >
            <span className="diary-entry-paper-clip" aria-hidden="true" />
            <div className="diary-entry-detail-scroll">
              <header>
                <div>
                  <div className="personal-note-date">
                    {viewingEntry.authorName} · {viewingEntry.dateLabel}
                    {viewingEntry.weather ? ` · ${viewingEntry.weather}` : ""}
                    {viewingEntry.mood ? ` · ${viewingEntry.mood}` : ""}
                  </div>
                  {viewingEntry.title && viewingEntry.title !== "写给你的这一页" && viewingEntry.title !== "交换的一页" && (
                    <div className="personal-note-title">{viewingEntry.title}</div>
                  )}
                </div>
                <button type="button" onClick={() => setViewingEntry(null)} aria-label="关闭">
                  <X size={19} />
                </button>
              </header>
              <div className="personal-note-writing diary-entry-paragraph" style={{ whiteSpace: "pre-wrap" }}>
                {viewingEntry.body}
              </div>
              <DiaryTranslateBar
                compact
                entryKey={`exchange:${activeBook.id}:${viewingEntry.id}`}
                title={viewingEntry.title}
                body={viewingEntry.body}
                characterId={activeBook.characterId}
              />
            </div>
            <footer className="personal-notes-actions">
              <button
                type="button"
                className="personal-note-delete"
                onClick={() => {
                  deleteExchangeDiaryEntry(activeBook.id, viewingEntry.id);
                  setViewingEntry(null);
                  refresh();
                }}
              >
                <Trash2 size={15} /> 删除这页
              </button>
              <button type="button" className="diary-entry-confirm-btn" onClick={() => setViewingEntry(null)}>
                合上
              </button>
            </footer>
          </div>
        </div>
      )}

      {/* 交换本定时与删除设置弹窗 */}
      {settingsOpen && activeBook && (
        <div className="nw-modal-backdrop" role="dialog" aria-modal="true" onClick={() => setSettingsOpen(false)}>
          <section className="diary-entry-settings" onClick={e => e.stopPropagation()}>
            <header>
              <div>
                <h2>交换本设置</h2>
                <p>《{activeBook.title}》 · 与 {activeBook.characterName} 合写</p>
              </div>
              <button type="button" className="diary-icon-btn" onClick={() => setSettingsOpen(false)} aria-label="关闭">
                <X size={18} />
              </button>
            </header>
            <div style={{ display: "flex", flexDirection: "column", gap: 14, paddingTop: 8 }}>
              <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13 }}>
                <span>我写完后定时自动回写</span>
                <input
                  type="checkbox"
                  checked={activeBook.autoReplyEnabled}
                  onChange={e => {
                    updateExchangeDiaryBook(activeBook.id, { autoReplyEnabled: e.target.checked });
                    refresh();
                  }}
                />
              </label>
              {activeBook.autoReplyEnabled && (
                <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13 }}>
                  <span>自动回写间隔（小时）</span>
                  <input
                    type="number"
                    min={1}
                    max={168}
                    value={activeBook.autoReplyHours}
                    onChange={e => {
                      updateExchangeDiaryBook(activeBook.id, { autoReplyHours: Math.max(1, Math.min(168, Number(e.target.value) || 24)) });
                      refresh();
                    }}
                    className="ui-input"
                    style={{ width: 88 }}
                  />
                </label>
              )}
              <button
                type="button"
                className="personal-note-delete"
                style={{ justifyContent: "center", padding: "10px 0", color: "#b34a35" }}
                onClick={() => {
                  if (!window.confirm(`确定删除《${activeBook.title}》及全部页面吗？`)) return;
                  deleteExchangeDiaryBook(activeBook.id);
                  setSettingsOpen(false);
                  setActiveBookId(null);
                  refresh();
                }}
              >
                <Trash2 size={15} /> 删除这本交换日记
              </button>
            </div>
          </section>
        </div>
      )}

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
