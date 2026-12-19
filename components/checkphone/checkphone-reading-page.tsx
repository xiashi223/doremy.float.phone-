"use client";

import { useEffect, useMemo, useState } from "react";
import { useCheckPhoneRefresh } from "@/lib/checkphone-refresh-tracker";
import { BookOpenText, BookmarkPlus, ChevronLeft, Highlighter, LibraryBig, NotebookText, RefreshCw, Send, Trash2 } from "lucide-react";
import { CheckPhoneBilingualText } from "@/components/checkphone/checkphone-bilingual-text";
import { CheckPhoneDebugErrorCard } from "@/components/checkphone/checkphone-debug-error-card";
import { ConfirmDialog } from "@/components/ui";
import type { Character } from "@/lib/character-types";
import type {
  CheckPhoneReadingBook,
  CheckPhoneReadingBookStatus,
  CheckPhoneReadingPayload,
  CheckPhoneSnapshot,
} from "@/lib/checkphone-config";
import { generateCheckPhoneReading } from "@/lib/checkphone-engine";
import {
  CHECKPHONE_SNAPSHOT_UPDATED_EVENT,
  clearPhoneSnapshot,
  loadPhoneSnapshot,
  recordCheckPhoneProjectionEntry,
  savePhoneSnapshot,
} from "@/lib/checkphone-storage";
import { loadCheckPhoneSettings } from "@/lib/checkphone-settings";
import { appendCheckPhoneActionLog } from "@/lib/checkphone-action-log";
import { formatPromptTimestamp } from "@/lib/prompt-time";

type CheckPhoneReadingPageProps = {
  character: Character;
  onBack: () => void;
};

type ReadingTabId = "current" | "highlights" | "library" | "notes";

const READING_TABS: Array<{ id: ReadingTabId; label: string; icon: typeof BookOpenText }> = [
  { id: "current", label: "在读", icon: BookOpenText },
  { id: "highlights", label: "书摘", icon: Highlighter },
  { id: "library", label: "书架", icon: LibraryBig },
  { id: "notes", label: "笔记", icon: NotebookText },
];

const READING_HEADER_COPY: Record<ReadingTabId, { title: string; subtitle: string }> = {
  current: { title: "Reading", subtitle: "CURRENT BOOKS" },
  highlights: { title: "Highlights", subtitle: "SAVED LINES" },
  library: { title: "Bookshelf", subtitle: "WISHLIST AND SHELF" },
  notes: { title: "Notes", subtitle: "READING NOTES" },
};

function getCoverLayout(id: string) {
  const hash = Array.from(id).reduce((total, char) => total + char.charCodeAt(0), 0);
  return `layout-${(hash % 4) + 1}`;
}

function ReadingCover({
  book,
  large = false,
}: {
  book: CheckPhoneReadingBook;
  large?: boolean;
}) {
  const layout = getCoverLayout(book.id);
  return (
    <div className={`cp-reading-cover cp-reading-cover--${book.tone} cp-reading-cover--${layout} ${large ? "cp-reading-cover--large" : ""}`}>
      <span className="cp-reading-cover-author">{book.author}</span>
      <strong className="cp-reading-cover-title">{book.title}</strong>
      <span className={`cp-reading-cover-icon ${large ? "cp-reading-cover-icon--large" : ""}`}>{book.coverIcon}</span>
    </div>
  );
}

function ReadingBookCard({
  book,
  onOpen,
  shelf = false,
}: {
  book: CheckPhoneReadingBook;
  onOpen: () => void;
  shelf?: boolean;
}) {
  return (
    <button
      type="button"
      className={`cp-reading-book-card ${shelf ? "cp-reading-book-card--shelf" : ""}`}
      onClick={onOpen}
    >
      <ReadingCover book={book} />
      <div className="cp-reading-book-body">
        <strong><CheckPhoneBilingualText text={book.title} tone="reading" /></strong>
        <span>{book.author}</span>
        <p><CheckPhoneBilingualText text={book.summary} tone="reading" /></p>
        <em>{book.progressLabel}</em>
      </div>
    </button>
  );
}

export function CheckPhoneReadingPage({ character, onBack }: CheckPhoneReadingPageProps) {
  const [snapshot, setSnapshot] = useState<CheckPhoneSnapshot<CheckPhoneReadingPayload> | null>(null);
  const [selectedTab, setSelectedTab] = useState<ReadingTabId>("current");
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loading, setLoading] = useCheckPhoneRefresh(character.id, "reading", setSnapshot);
  const [error, setError] = useState<string | null>(null);
  const [debugRawOutput, setDebugRawOutput] = useState<string | null>(null);
  const [debugSanitizedOutput, setDebugSanitizedOutput] = useState<string | null>(null);
  const [debugParseError, setDebugParseError] = useState<string | null>(null);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [bookmarkDraft, setBookmarkDraft] = useState("");
  const [activeAnnotateKey, setActiveAnnotateKey] = useState<string | null>(null);
  const [annotateDraft, setAnnotateDraft] = useState("");
  const [readingNotice, setReadingNotice] = useState<string | null>(null);

  useEffect(() => {
    const onSnapshotUpdated = (event: Event) => {
      const detail = (event as CustomEvent<{ characterId?: string; appId?: string }>).detail;
      if (detail?.characterId !== character.id || detail?.appId !== "reading") return;
      void loadPhoneSnapshot<CheckPhoneReadingPayload>(character.id, "reading").then((cached) => {
        setSnapshot(cached);
      });
    };
    window.addEventListener(CHECKPHONE_SNAPSHOT_UPDATED_EVENT, onSnapshotUpdated);
    return () => window.removeEventListener(CHECKPHONE_SNAPSHOT_UPDATED_EVENT, onSnapshotUpdated);
  }, [character.id]);

  const showReadingNotice = (msg: string) => {
    setReadingNotice(msg);
    window.setTimeout(() => setReadingNotice(null), 2400);
  };

  async function handleSaveBookmarkNote(book: CheckPhoneReadingBook) {
    const text = bookmarkDraft.trim();
    if (!text || !snapshot?.payload) return;
    const nowIso = new Date().toISOString();
    const prevBookmarkNote = book.userBookmarkNote || "";
    const updateBook = (item: CheckPhoneReadingBook) =>
      item.id === book.id ? { ...item, userBookmarkNote: text } : item;
    const nextPayload: CheckPhoneReadingPayload = {
      ...snapshot.payload,
      currentBooks: snapshot.payload.currentBooks.map(updateBook),
      libraryBooks: snapshot.payload.libraryBooks.map(updateBook),
    };
    const nextSnapshot: CheckPhoneSnapshot<CheckPhoneReadingPayload> = {
      ...snapshot,
      updatedAt: nowIso,
      payload: nextPayload,
    };
    await savePhoneSnapshot(nextSnapshot, { skipProjectionEvent: true });
    setSnapshot(nextSnapshot);
    setBookmarkDraft("");

    const cpSettings = loadCheckPhoneSettings();
    let projectionEntryId: string | null = null;
    if (cpSettings.substituteReplyRecordMemory) {
      const formattedTime = formatPromptTimestamp(nowIso);
      projectionEntryId = recordCheckPhoneProjectionEntry(
        character.id,
        "reading",
        `${formattedTime ? `[书页便签 ${formattedTime}]` : "[书页便签]"} {{user}}在{{char}}书架的《${book.title}》里夹了书签留言：「${text.slice(0, 80)}」。`,
        { timestamp: nowIso },
      );
    }
    appendCheckPhoneActionLog({
      kind: "substitute_reply",
      characterId: character.id,
      characterName: character.name || "未知角色",
      appId: "reading",
      title: `书架夹书签 · 《${book.title}》`,
      detail: text.slice(0, 120),
      createdAt: nowIso,
      undoSubstitute: {
        appId: "reading",
        targetKind: "reading_book_bookmark",
        targetId: book.id,
        targetName: book.title,
        messageId: "",
        prevPreview: "",
        prevTimeLabel: "",
        sentText: text,
        prevBookmarkNote,
        projectionEntryId,
      },
    });
    showReadingNotice("已夹进书签纸条（可在操作日志还原）");
  }

  async function handleCycleBookStatus(book: CheckPhoneReadingBook, nextStatus: CheckPhoneReadingBookStatus) {
    if (!snapshot?.payload || book.status === nextStatus) return;
    const nowIso = new Date().toISOString();
    const prevStatus = book.status;
    const updateBook = (item: CheckPhoneReadingBook) =>
      item.id === book.id ? { ...item, status: nextStatus } : item;
    const nextPayload: CheckPhoneReadingPayload = {
      ...snapshot.payload,
      currentBooks: snapshot.payload.currentBooks.map(updateBook),
      libraryBooks: snapshot.payload.libraryBooks.map(updateBook),
    };
    const nextSnapshot: CheckPhoneSnapshot<CheckPhoneReadingPayload> = {
      ...snapshot,
      updatedAt: nowIso,
      payload: nextPayload,
    };
    await savePhoneSnapshot(nextSnapshot, { skipProjectionEvent: true });
    setSnapshot(nextSnapshot);
    appendCheckPhoneActionLog({
      kind: "substitute_reply",
      characterId: character.id,
      characterName: character.name || "未知角色",
      appId: "reading",
      title: `改动阅读状态 · 《${book.title}》`,
      detail: `${prevStatus} → ${nextStatus}`,
      createdAt: nowIso,
      undoSubstitute: {
        appId: "reading",
        targetKind: "reading_book_status",
        targetId: book.id,
        targetName: book.title,
        messageId: "",
        prevPreview: "",
        prevTimeLabel: "",
        sentText: nextStatus,
        prevStatus,
      },
    });
    showReadingNotice(`状态已改为 ${nextStatus}（可一键还原）`);
  }

  async function handleAddReadingAnnotation(kind: "highlight" | "note", targetId: string, targetTitle: string) {
    const text = annotateDraft.trim();
    if (!text || !snapshot?.payload) return;
    const nowIso = new Date().toISOString();
    const annId = `cp_read_ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextPayload: CheckPhoneReadingPayload = kind === "highlight"
      ? {
          ...snapshot.payload,
          highlights: snapshot.payload.highlights.map((h) =>
            h.id === targetId
              ? { ...h, userAnnotations: [...(h.userAnnotations ?? []), { id: annId, text, createdAt: nowIso, kind: "note" }] }
              : h,
          ),
        }
      : {
          ...snapshot.payload,
          notes: snapshot.payload.notes.map((n) =>
            n.id === targetId
              ? { ...n, userAnnotations: [...(n.userAnnotations ?? []), { id: annId, text, createdAt: nowIso, kind: "note" }] }
              : n,
          ),
        };
    const nextSnapshot: CheckPhoneSnapshot<CheckPhoneReadingPayload> = {
      ...snapshot,
      updatedAt: nowIso,
      payload: nextPayload,
    };
    await savePhoneSnapshot(nextSnapshot, { skipProjectionEvent: true });
    setSnapshot(nextSnapshot);
    setAnnotateDraft("");
    setActiveAnnotateKey(null);

    const cpSettings = loadCheckPhoneSettings();
    let projectionEntryId: string | null = null;
    if (cpSettings.substituteReplyRecordMemory) {
      const formattedTime = formatPromptTimestamp(nowIso);
      projectionEntryId = recordCheckPhoneProjectionEntry(
        character.id,
        "reading",
        `${formattedTime ? `[书页批注 ${formattedTime}]` : "[书页批注]"} {{user}}在{{char}}的阅读${kind === "highlight" ? "书摘" : "笔记"}「${targetTitle.slice(0, 24)}」旁留了批注：「${text.slice(0, 80)}」。`,
        { timestamp: nowIso },
      );
    }
    appendCheckPhoneActionLog({
      kind: "substitute_reply",
      characterId: character.id,
      characterName: character.name || "未知角色",
      appId: "reading",
      title: `${kind === "highlight" ? "书摘" : "读书笔记"}批注 · ${targetTitle.slice(0, 18)}`,
      detail: text.slice(0, 120),
      createdAt: nowIso,
      undoSubstitute: {
        appId: "reading",
        targetKind: kind === "highlight" ? "reading_highlight_annotation" : "reading_note_annotation",
        targetId,
        targetName: targetTitle.slice(0, 24),
        messageId: annId,
        prevPreview: "",
        prevTimeLabel: "",
        sentText: text,
        projectionEntryId,
      },
    });
    showReadingNotice("已留下书页批注（可在操作日志还原）");
  }

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    setError(null);
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseError(null);
    setSnapshot(null);
    setSelectedTab("current");
    setSelectedBookId(null);
    (async () => {
      const cached = await loadPhoneSnapshot<CheckPhoneReadingPayload>(character.id, "reading");
      if (cancelled) return;
      setSnapshot(cached);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [character.id]);

  async function handleRefresh() {
    if (loading) return;
    setLoading(true);
    setError(null);
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseError(null);
    const {
      payload,
      summary,
      error: nextError,
      debugRawOutput: nextDebugRawOutput,
      debugSanitizedOutput: nextDebugSanitizedOutput,
      debugParseError: nextDebugParseError,
    } = await generateCheckPhoneReading(
      character.id,
      snapshot?.payload ?? null,
      snapshot?.updatedAt,
    );
    if (payload) {
      const now = new Date().toISOString();
      const nextSnapshot: CheckPhoneSnapshot<CheckPhoneReadingPayload> = {
        id: `${character.id}:reading`,
        characterId: character.id,
        appId: "reading",
        generatedAt: snapshot?.generatedAt ?? now,
        updatedAt: now,
        summary,
        payload,
      };
      await savePhoneSnapshot(nextSnapshot);
      setSnapshot(nextSnapshot);
      setSelectedBookId(null);
    }
    setError(nextError ?? null);
    setDebugRawOutput(nextDebugRawOutput ?? null);
    setDebugSanitizedOutput(nextDebugSanitizedOutput ?? null);
    setDebugParseError(nextDebugParseError ?? null);
    setLoading(false);
    setLoaded(true);
  }

  async function handleClear() {
    if (loading) return;
    await clearPhoneSnapshot(character.id, "reading");
    setSnapshot(null);
    setSelectedTab("current");
    setSelectedBookId(null);
    setError(null);
    setDebugRawOutput(null);
    setDebugSanitizedOutput(null);
    setDebugParseError(null);
    setLoaded(true);
    setConfirmClearOpen(false);
  }

  const payload = snapshot?.payload ?? null;
  const allBooks = useMemo(() => {
    const seen = new Set<string>();
    const books = [...(payload?.currentBooks ?? []), ...(payload?.libraryBooks ?? [])];
    return books.filter((book) => {
      if (seen.has(book.id)) return false;
      seen.add(book.id);
      return true;
    });
  }, [payload]);
  const activeBook = useMemo(
    () => allBooks.find((book) => book.id === selectedBookId) ?? null,
    [allBooks, selectedBookId],
  );
  const activeBookHighlights = useMemo(
    () => activeBook && payload ? payload.highlights.filter((item) => item.bookId === activeBook.id).slice(0, 2) : [],
    [activeBook, payload],
  );
  const activeBookNotes = useMemo(
    () => activeBook && payload ? payload.notes.filter((item) => item.bookId === activeBook.id).slice(0, 2) : [],
    [activeBook, payload],
  );

  const headerCopy = READING_HEADER_COPY[selectedTab];

  const backAction = activeBook
    ? () => setSelectedBookId(null)
    : onBack;

  return (
    <div className="cp-reading-module">
      <header className="cp-reading-appbar">
        <button type="button" className="cp-float-back" onClick={backAction} aria-label="Back">
          <ChevronLeft size={22} strokeWidth={2.5} />
        </button>
        <div className="cp-appbar-actions">
          <button type="button" className="cp-float-refresh" onClick={handleRefresh} disabled={loading} aria-label="Refresh">
            <RefreshCw size={18} strokeWidth={2.5} className={loading ? "cp-spin" : ""} />
          </button>
          <button
            type="button"
            className="cp-float-clear"
            onClick={() => setConfirmClearOpen(true)}
            disabled={loading || !snapshot}
            aria-label="Clear reading snapshot"
          >
            <Trash2 size={17} strokeWidth={2.25} />
          </button>
        </div>
      </header>

      {loading && (
        <div className="cp-refresh-indicator cp-refresh-indicator--floating" aria-live="polite">
          <span className="cp-refresh-indicator-text">正在刷新阅读</span>
          <span className="cp-refresh-indicator-dots" aria-hidden="true">
            <i></i><i></i><i></i>
          </span>
        </div>
      )}

      <div className="cp-reading-body">
        {!loaded && <div className="cp-reading-status">Syncing shelf...</div>}

        {loaded && !payload && !loading && (
          <div className="cp-reading-status cp-empty-copy">
            <p>暂无阅读内容</p>
            <span className="cp-reading-hint">点刷新同步在读书摘书架和笔记</span>
          </div>
        )}

        {error ? (
          <CheckPhoneDebugErrorCard
            error={error}
            debugRawOutput={debugRawOutput}
            debugSanitizedOutput={debugSanitizedOutput}
            debugParseError={debugParseError}
          />
        ) : null}

        {readingNotice && (
          <div style={{ margin: "8px 16px 0", padding: "6px 12px", borderRadius: "10px", background: "rgba(87,83,78,0.12)", color: "#44403c", fontSize: "12px", textAlign: "center" }}>
            {readingNotice}
          </div>
        )}
        {payload && (
          <>
            <div key={selectedTab} className="cp-reading-scroll">
              <div className="cp-reading-header-stack">
                <div className="cp-reading-header-title">{headerCopy.title}</div>
                <div className="cp-reading-header-subtitle">{headerCopy.subtitle}</div>
              </div>

              {selectedTab === "current" && (
                <section className="cp-reading-stage">
                  <div className="cp-reading-profile-card">
                    <p><CheckPhoneBilingualText text={payload.profile.status || payload.profile.summary || "最近的阅读痕迹"} tone="reading" /></p>
                    <time>{[character.name, payload.profile.updatedLabel].filter(Boolean).join(" · ")}</time>
                  </div>
                  <div className="cp-reading-book-stack">
                    {payload.currentBooks.map((book) => (
                      <ReadingBookCard key={book.id} book={book} shelf onOpen={() => setSelectedBookId(book.id)} />
                    ))}
                  </div>
                </section>
              )}

              {selectedTab === "highlights" && (
                <section className="cp-reading-list">
                  {payload.highlights.map((item) => {
                    const book = allBooks.find((entry) => entry.id === item.bookId);
                    return (
                      <article
                        key={item.id}
                        className="cp-reading-highlight-card"
                      >
                        <strong><CheckPhoneBilingualText text={item.quote} tone="reading" /></strong>
                        <p><CheckPhoneBilingualText text={item.note} tone="reading" /></p>
                        <div className="cp-reading-meta-row">
                          <span><CheckPhoneBilingualText text={book?.title || "未知书籍"} tone="reading" /></span>
                          <em>{item.chapterLabel}</em>
                        </div>
                        {(item.userAnnotations ?? []).length > 0 && (
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "8px" }}>
                            {(item.userAnnotations ?? []).map((ann) => (
                              <div key={ann.id} style={{ padding: "5px 8px", borderRadius: "6px", background: "rgba(120,113,108,0.1)", fontSize: "11px", color: "#44403c" }}>
                                <b>批注：</b>{ann.text}
                              </div>
                            ))}
                          </div>
                        )}
                        <div style={{ marginTop: "8px" }}>
                          {activeAnnotateKey === `h:${item.id}` ? (
                            <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                              <input
                                type="text"
                                value={annotateDraft}
                                onChange={(e) => setAnnotateDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                                    e.preventDefault();
                                    void handleAddReadingAnnotation("highlight", item.id, book?.title || item.quote);
                                  }
                                }}
                                placeholder="在旁边写句批注…"
                                style={{ flex: 1, minWidth: 0, height: "28px", borderRadius: "14px", border: "1px solid rgba(120,113,108,0.3)", padding: "0 10px", fontSize: "11px", background: "#fff" }}
                              />
                              <button type="button" onClick={() => { void handleAddReadingAnnotation("highlight", item.id, book?.title || item.quote); }} disabled={!annotateDraft.trim()} style={{ border: "none", borderRadius: "999px", padding: "5px 10px", fontSize: "11px", background: "#57534e", color: "#fff", cursor: "pointer" }}>写入</button>
                              <button type="button" onClick={() => { setActiveAnnotateKey(null); setAnnotateDraft(""); }} style={{ border: "none", background: "transparent", fontSize: "11px", color: "#78716c", cursor: "pointer" }}>取消</button>
                            </div>
                          ) : (
                            <button type="button" onClick={() => { setActiveAnnotateKey(`h:${item.id}`); setAnnotateDraft(""); }} style={{ border: "1px dashed rgba(120,113,108,0.35)", background: "transparent", color: "#57534e", fontSize: "11px", padding: "3px 9px", borderRadius: "999px", cursor: "pointer" }}>+ 写批注</button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </section>
              )}

              {selectedTab === "library" && (
                <section className="cp-reading-library-grid">
                  {payload.libraryBooks.map((book) => (
                    <ReadingBookCard key={book.id} book={book} shelf onOpen={() => setSelectedBookId(book.id)} />
                  ))}
                </section>
              )}

              {selectedTab === "notes" && (
                <section className="cp-reading-list">
                  {payload.notes.map((item) => {
                    const book = allBooks.find((entry) => entry.id === item.bookId);
                    return (
                      <article
                        key={item.id}
                        className="cp-reading-note-card"
                      >
                        <strong><CheckPhoneBilingualText text={item.title} tone="reading" /></strong>
                        <p><CheckPhoneBilingualText text={item.body} tone="reading" /></p>
                        <div className="cp-reading-meta-row">
                          <span><CheckPhoneBilingualText text={book?.title || "未知书籍"} tone="reading" /></span>
                          <em>{item.updatedLabel}</em>
                        </div>
                        {(item.userAnnotations ?? []).length > 0 && (
                          <div style={{ display: "flex", flexDirection: "column", gap: "4px", marginTop: "8px" }}>
                            {(item.userAnnotations ?? []).map((ann) => (
                              <div key={ann.id} style={{ padding: "5px 8px", borderRadius: "6px", background: "rgba(120,113,108,0.1)", fontSize: "11px", color: "#44403c" }}>
                                <b>批注：</b>{ann.text}
                              </div>
                            ))}
                          </div>
                        )}
                        <div style={{ marginTop: "8px" }}>
                          {activeAnnotateKey === `n:${item.id}` ? (
                            <div style={{ display: "flex", gap: "6px", alignItems: "center" }}>
                              <input
                                type="text"
                                value={annotateDraft}
                                onChange={(e) => setAnnotateDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                                    e.preventDefault();
                                    void handleAddReadingAnnotation("note", item.id, item.title);
                                  }
                                }}
                                placeholder="在旁边写句批注…"
                                style={{ flex: 1, minWidth: 0, height: "28px", borderRadius: "14px", border: "1px solid rgba(120,113,108,0.3)", padding: "0 10px", fontSize: "11px", background: "#fff" }}
                              />
                              <button type="button" onClick={() => { void handleAddReadingAnnotation("note", item.id, item.title); }} disabled={!annotateDraft.trim()} style={{ border: "none", borderRadius: "999px", padding: "5px 10px", fontSize: "11px", background: "#57534e", color: "#fff", cursor: "pointer" }}>写入</button>
                              <button type="button" onClick={() => { setActiveAnnotateKey(null); setAnnotateDraft(""); }} style={{ border: "none", background: "transparent", fontSize: "11px", color: "#78716c", cursor: "pointer" }}>取消</button>
                            </div>
                          ) : (
                            <button type="button" onClick={() => { setActiveAnnotateKey(`n:${item.id}`); setAnnotateDraft(""); }} style={{ border: "1px dashed rgba(120,113,108,0.35)", background: "transparent", color: "#57534e", fontSize: "11px", padding: "3px 9px", borderRadius: "999px", cursor: "pointer" }}>+ 写批注</button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </section>
              )}
            </div>

            <nav className="cp-reading-tabbar" aria-label="阅读导航">
              {READING_TABS.map((tab) => {
                const Icon = tab.icon;
                const active = selectedTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    className={`cp-reading-tab ${active ? "is-active" : ""}`}
                    onClick={() => setSelectedTab(tab.id)}
                  >
                    <Icon size={16} strokeWidth={2.1} />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </nav>
          </>
        )}

      </div>

      {payload && activeBook && (
        <div
          className="cp-reading-book-modal-backdrop"
          role="presentation"
          onClick={() => setSelectedBookId(null)}
        >
          <article
            className="cp-reading-book-modal"
            role="dialog"
            aria-modal="true"
            aria-label={`${activeBook.title} 详情`}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="cp-reading-book-modal-close"
              onClick={() => setSelectedBookId(null)}
              aria-label="Close book details"
            >
              ×
            </button>
            <div className="cp-reading-book-modal-scroll">
              <div className="cp-reading-book-modal-head">
                <ReadingCover book={activeBook} large />
                <div className="cp-reading-book-modal-title">
                  <span>{activeBook.author}</span>
                  <h3><CheckPhoneBilingualText text={activeBook.title} tone="reading" /></h3>
                  <div className="cp-reading-meta-row cp-reading-book-modal-meta">
                    <span>{activeBook.progressLabel}</span>
                    <em>{activeBook.status}</em>
                  </div>
                </div>
              </div>
              <div className="cp-reading-tag-row">
                {activeBook.tags.map((tag) => <em key={tag}>#{tag}</em>)}
              </div>
              <p className="cp-reading-detail-body"><CheckPhoneBilingualText text={activeBook.summary} tone="reading" /></p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", margin: "10px 0" }}>
                {(["reading", "finished", "wishlist", "paused"] as CheckPhoneReadingBookStatus[]).map((st) => {
                  const labelMap: Record<CheckPhoneReadingBookStatus, string> = {
                    reading: "在读",
                    finished: "读完",
                    wishlist: "想读",
                    paused: "搁置",
                  };
                  const isActive = activeBook.status === st;
                  return (
                    <button
                      key={st}
                      type="button"
                      onClick={() => { void handleCycleBookStatus(activeBook, st); }}
                      style={{
                        padding: "4px 10px",
                        borderRadius: "999px",
                        fontSize: "11px",
                        border: isActive ? "1px solid #44403c" : "1px solid rgba(120,113,108,0.3)",
                        background: isActive ? "#44403c" : "transparent",
                        color: isActive ? "#fff" : "#57534e",
                        cursor: "pointer",
                      }}
                    >
                      {labelMap[st]}
                    </button>
                  );
                })}
              </div>
              {activeBook.userBookmarkNote && (
                <div style={{ padding: "8px 10px", borderRadius: "8px", background: "rgba(217,119,6,0.12)", borderLeft: "3px solid #d97706", fontSize: "12px", color: "#78350f", marginBottom: "10px" }}>
                  <b>书签纸条：</b>{activeBook.userBookmarkNote}
                </div>
              )}
              <div style={{ display: "flex", gap: "6px", alignItems: "center", marginBottom: "12px" }}>
                <input
                  type="text"
                  value={bookmarkDraft}
                  onChange={(e) => setBookmarkDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleSaveBookmarkNote(activeBook);
                    }
                  }}
                  placeholder="在这本书里夹一张书签留言…"
                  style={{ flex: 1, minWidth: 0, height: "32px", borderRadius: "16px", border: "1px solid rgba(120,113,108,0.3)", padding: "0 12px", fontSize: "12px", background: "#fff" }}
                />
                <button
                  type="button"
                  onClick={() => { void handleSaveBookmarkNote(activeBook); }}
                  disabled={!bookmarkDraft.trim()}
                  aria-label="夹书签"
                  style={{ display: "inline-flex", alignItems: "center", gap: "4px", border: "none", borderRadius: "999px", padding: "6px 12px", fontSize: "12px", background: bookmarkDraft.trim() ? "#57534e" : "rgba(120,113,108,0.3)", color: "#fff", cursor: bookmarkDraft.trim() ? "pointer" : "default" }}
                >
                  <BookmarkPlus size={13} /><Send size={12} />
                </button>
              </div>
              {(activeBookHighlights.length > 0 || activeBookNotes.length > 0) && (
                <div className="cp-reading-related cp-reading-book-modal-related">
                  {activeBookHighlights.length > 0 && (
                    <>
                      <div className="cp-reading-section-head">相关书摘</div>
                      {activeBookHighlights.map((item) => (
                        <div key={item.id} className="cp-reading-related-card">
                          <strong><CheckPhoneBilingualText text={item.quote} tone="reading" /></strong>
                          <p><CheckPhoneBilingualText text={item.note} tone="reading" /></p>
                        </div>
                      ))}
                    </>
                  )}
                  {activeBookNotes.length > 0 && (
                    <>
                      <div className="cp-reading-section-head">相关笔记</div>
                      {activeBookNotes.map((item) => (
                        <div key={item.id} className="cp-reading-related-card">
                          <strong><CheckPhoneBilingualText text={item.title} tone="reading" /></strong>
                          <p><CheckPhoneBilingualText text={item.body} tone="reading" /></p>
                        </div>
                      ))}
                    </>
                  )}
                </div>
              )}
            </div>
          </article>
        </div>
      )}

      {confirmClearOpen && (
        <ConfirmDialog
          title="清空阅读内容？"
          message="确认后会清空当前阅读缓存。之后重新刷新时，不会再带入旧阅读内容。"
          variant="danger"
          confirmLabel="确认清空"
          cancelLabel="取消"
          onConfirm={handleClear}
          onCancel={() => setConfirmClearOpen(false)}
        />
      )}
    </div>
  );
}
