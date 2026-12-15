"use client";

import { useState, useRef, useEffect } from "react";
import { ChevronLeft, FilePlus2, ImagePlus, ListOrdered, MoreHorizontal, Palette, Pencil, Pin, Settings, Trash2 } from "lucide-react";
import {
    loadBooks,
    addBook,
    updateBook,
    deleteBook,
    saveChapters,
    loadProgress,
    saveRawFile,
    createManualBook,
    countAnnotationsByBook,
    loadReadingInteractionConfig,
} from "@/lib/reading-storage";
import { loadCharacters } from "@/lib/character-storage";
import { decodeTxtArrayBuffer, parseTxtContent, parseEpubFile, PDF_PAGES_PER_CHAPTER } from "@/lib/reading-parser";
import type { Book, BookChapter } from "@/lib/reading-types";
import { loadReadingCover, saveReadingCover, type ReadingAppearance } from "@/lib/reading-appearance";
import { ContentDialog } from "@/components/ui/modal";
import { ReadingAppearanceDialog } from "./reading-appearance-dialog";
import { ReadingInteractionDialog } from "./reading-interaction-dialog";
import { ReadingChapterEditorDialog } from "./reading-chapter-editor";
import { kvGet, kvSet, kvRemove } from "@/lib/kv-db";

type Props = {
    onOpenBook: (book: Book) => void;
    onClose: () => void;
    appearance: ReadingAppearance;
    backgroundUrl: string | null;
    onSaveAppearance: (
        appearance: ReadingAppearance,
        options: { backgroundFile: File | null; clearBackground: boolean; customFontFile: File | null; clearCustomFont: boolean }
    ) => Promise<void>;
};

const IMPORT_DIAG_KEY = "reading-import-diagnostic-v1";

type ImportDiagnostic = {
    status: "running" | "failed";
    stage: string;
    fileName: string;
    fileSize: number;
    format?: Book["format"];
    detail?: string;
    updatedAt: string;
};

function buildImportError(stage: string, err: unknown, format?: Book["format"]): { summary: string; detail?: string } {
    const detail = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
    const lower = detail.toLowerCase();

    if (lower.includes("notfounderror") || lower.includes("object store")) {
        return {
            summary: `导入失败，阶段：${stage}。本地阅读数据库结构异常，刷新页面后重试即可自动修复。`,
            detail,
        };
    }

    if (lower.includes("quotaexceeded")) {
        return {
            summary: `导入失败，阶段：${stage}。当前浏览器可用存储空间不足，原始文件没能保存成功。`,
            detail,
        };
    }

    if (lower.includes("database") || lower.includes("indexeddb") || lower.includes("idbdatabase")) {
        return {
            summary: `导入失败，阶段：${stage}。浏览器本地数据库写入失败。`,
            detail,
        };
    }

    if (lower.includes("out of memory") || lower.includes("memory") || lower.includes("allocation") || lower.includes("unable to allocate")) {
        return {
            summary: `导入失败，阶段：${stage}。当前手机内存不足，这份${format === "pdf" ? " PDF " : ""}文件对浏览器来说太大了。`,
            detail,
        };
    }

    if (lower.includes("abort") || lower.includes("interrupted")) {
        return {
            summary: `导入失败，阶段：${stage}。浏览器中断了这次文件处理，手机上常见于切后台、内存紧张或系统回收。`,
            detail,
        };
    }

    if (lower.includes("failed to load pdf.js") || lower.includes("pdf")) {
        return {
            summary: `导入失败，阶段：${stage}。PDF 引擎没能完成这份文件的读取。`,
            detail,
        };
    }

    return {
        summary: `导入失败，阶段：${stage}。`,
        detail,
    };
}

export function ReadingShelf({ onOpenBook, onClose, appearance, backgroundUrl, onSaveAppearance }: Props) {
    const [books, setBooks] = useState<Book[]>([]);
    const [progressMap, setProgressMap] = useState<Record<string, {
        chapterIndex: number;
        total: number;
        hasProgress: boolean;
        fraction?: number;
        current?: number;
        pageTotal?: number;
        scope?: "book" | "chapter";
    }>>({});
    const [importing, setImporting] = useState(false);
    const [importStatus, setImportStatus] = useState<string | null>(null);
    const [importError, setImportError] = useState<{ summary: string; detail?: string } | null>(null);
    const [search, setSearch] = useState("");
    const [showAppearanceDialog, setShowAppearanceDialog] = useState(false);
    const [showInteractionDialog, setShowInteractionDialog] = useState(false);
    const [coverUrls, setCoverUrls] = useState<Record<string, string>>({});
    const [companionNames, setCompanionNames] = useState<Record<string, string>>({});
    const [annotationCounts, setAnnotationCounts] = useState<Record<string, number>>({});
    const [showCreateDialog, setShowCreateDialog] = useState(false);
    const [newBookTitle, setNewBookTitle] = useState("");
    const [newBookAuthor, setNewBookAuthor] = useState("");
    const [newBookChapterTitle, setNewBookChapterTitle] = useState("第一章");
    const [newBookInitialText, setNewBookInitialText] = useState("");
    const [creatingBook, setCreatingBook] = useState(false);
    const [menuBook, setMenuBook] = useState<Book | null>(null);
    const [editingMetaBook, setEditingMetaBook] = useState<Book | null>(null);
    const [editTitleDraft, setEditTitleDraft] = useState("");
    const [editAuthorDraft, setEditAuthorDraft] = useState("");
    const [chapterEditorBook, setChapterEditorBook] = useState<Book | null>(null);
    const fileRef = useRef<HTMLInputElement>(null);
    const coverInputRef = useRef<HTMLInputElement>(null);
    const coverTargetBookIdRef = useRef<string | null>(null);

    const persistImportDiagnostic = (payload: ImportDiagnostic | null) => {
        if (typeof window === "undefined") return;
        if (!payload) {
            kvRemove(IMPORT_DIAG_KEY);
            return;
        }
        kvSet(IMPORT_DIAG_KEY, JSON.stringify(payload));
    };

    useEffect(() => {
        const allBooks = loadBooks();
        setBooks(allBooks);
        let revoked = false;
        const createdUrls: string[] = [];
        (async () => {
            const map: typeof progressMap = {};
            const companions: Record<string, string> = {};
            const covers: Record<string, string> = {};
            const chars = loadCharacters();
            for (const b of allBooks) {
                const p = await loadProgress(b.id);
                map[b.id] = {
                    chapterIndex: p?.chapterIndex ?? 0,
                    total: b.totalChapters,
                    hasProgress: !!p,
                    fraction: p?.progressFraction,
                    current: p?.progressCurrent,
                    pageTotal: p?.progressTotal,
                    scope: p?.progressScope,
                };
                if (p?.companionCharacterId) {
                    const name = chars.find((c) => c.id === p.companionCharacterId)?.name;
                    if (name) companions[b.id] = name;
                }
                if (b.hasCustomCover) {
                    const blob = await loadReadingCover(b.id);
                    if (blob && !revoked) {
                        const url = URL.createObjectURL(blob);
                        createdUrls.push(url);
                        covers[b.id] = url;
                    }
                }
            }
            if (revoked) return;
            setProgressMap(map);
            setCompanionNames(companions);
            setCoverUrls(covers);
            setAnnotationCounts(await countAnnotationsByBook().catch(() => ({})));
        })();
        return () => {
            revoked = true;
            for (const u of createdUrls) URL.revokeObjectURL(u);
        };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
        if (typeof window === "undefined") return;
        try {
            const raw = kvGet(IMPORT_DIAG_KEY);
            if (!raw) return;
            const saved = JSON.parse(raw) as ImportDiagnostic;
            if (!saved?.stage || !saved?.updatedAt) return;

            const timeLabel = new Date(saved.updatedAt).toLocaleString();
            const sizeLabel = saved.fileSize > 0 ? `，文件大小约 ${(saved.fileSize / 1024 / 1024).toFixed(1)} MB` : "";
            const summary = saved.status === "running"
                ? `上次导入在「${saved.stage}」阶段中断了。文件：${saved.fileName}${sizeLabel}。时间：${timeLabel}。`
                : `上次导入在「${saved.stage}」阶段失败。文件：${saved.fileName}${sizeLabel}。时间：${timeLabel}。`;
            setImportError({ summary, detail: saved.detail });
        } catch {
            // Ignore broken diagnostics.
        }
    }, []);

    // Dismiss must also clear the persisted diagnostic — it's reloaded on every
    // mount, which is what made the old inline banner impossible to get rid of.
    const dismissImportError = () => {
        setImportError(null);
        persistImportDiagnostic(null);
    };

    const sortedBooks = [...books].sort((a, b) => {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
    });
    const filteredBooks = search.trim()
        ? sortedBooks.filter(b => b.title.toLowerCase().includes(search.toLowerCase()) || b.author?.toLowerCase().includes(search.toLowerCase()))
        : sortedBooks;

    const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        e.target.value = "";
        setImporting(true);
        setImportError(null);
        setImportStatus("正在准备导入…");
        let importStage = "准备导入";
        const ext = file.name.split(".").pop()?.toLowerCase();
        const detectedFormat = ext === "pdf" ? "pdf" : ext === "epub" ? "epub" : "txt";
        persistImportDiagnostic({
            status: "running",
            stage: importStage,
            fileName: file.name,
            fileSize: file.size,
            format: detectedFormat,
            updatedAt: new Date().toISOString(),
        });

        try {
            let parsed;
            let format: Book["format"];
            let rawFile: Blob | null = null;

            if (ext === "txt") {
                importStage = "读取 TXT 文件";
                setImportStatus("正在读取 TXT 文件…");
                persistImportDiagnostic({
                    status: "running",
                    stage: importStage,
                    fileName: file.name,
                    fileSize: file.size,
                    format: "txt",
                    updatedAt: new Date().toISOString(),
                });
                const readingConfig = loadReadingInteractionConfig();
                const { text } = decodeTxtArrayBuffer(await file.arrayBuffer(), readingConfig.txtEncoding);
                parsed = parseTxtContent(text, file.name, readingConfig.paragraphMode);
                format = "txt";
            } else if (ext === "epub") {
                importStage = "读取 EPUB 文件";
                setImportStatus("正在读取 EPUB 文件…");
                persistImportDiagnostic({
                    status: "running",
                    stage: importStage,
                    fileName: file.name,
                    fileSize: file.size,
                    format: "epub",
                    updatedAt: new Date().toISOString(),
                });
                const buffer = await file.arrayBuffer();
                importStage = "解析 EPUB 内容";
                setImportStatus("正在解析 EPUB 内容…");
                persistImportDiagnostic({
                    status: "running",
                    stage: importStage,
                    fileName: file.name,
                    fileSize: file.size,
                    format: "epub",
                    updatedAt: new Date().toISOString(),
                });
                parsed = await parseEpubFile(buffer, file.name);
                format = "epub";
            } else if (ext === "pdf") {
                rawFile = file;
                importStage = "创建 PDF 导入记录";
                setImportStatus("正在创建 PDF 导入记录…");
                persistImportDiagnostic({
                    status: "running",
                    stage: importStage,
                    fileName: file.name,
                    fileSize: file.size,
                    format: "pdf",
                    updatedAt: new Date().toISOString(),
                });
                parsed = {
                    title: file.name.replace(/\.[^.]+$/, "") || "未命名",
                    chapters: [{ title: `第1-${PDF_PAGES_PER_CHAPTER}页`, paragraphs: [] }],
                    totalPages: 0,
                };
                format = "pdf";
            } else {
                alert("不支持的格式，请上传 TXT、EPUB 或 PDF 文件");
                persistImportDiagnostic(null);
                return;
            }

            const bookId = `book_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            const book: Book = {
                id: bookId,
                title: parsed.title,
                author: parsed.author,
                format,
                totalChapters: parsed.chapters.length,
                createdAt: new Date().toISOString(),
            };

            const chapters: BookChapter[] = parsed.chapters.map((ch, i) => {
                if (format === "pdf") {
                    const pageStart = i * PDF_PAGES_PER_CHAPTER + 1;
                    const totalPages = "totalPages" in parsed ? (parsed as { totalPages: number }).totalPages : pageStart + PDF_PAGES_PER_CHAPTER - 1;
                    const pageEnd = Math.min(pageStart + PDF_PAGES_PER_CHAPTER - 1, totalPages);
                    return {
                        id: `${bookId}_ch${i}`,
                        bookId,
                        index: i,
                        title: ch.title,
                        paragraphs: [],
                        pageStart,
                        pageEnd,
                    };
                }
                return { id: `${bookId}_ch${i}`, bookId, index: i, title: ch.title, paragraphs: ch.paragraphs };
            });

            importStage = "写入书架数据";
            setImportStatus("正在写入书架数据…");
            persistImportDiagnostic({
                status: "running",
                stage: importStage,
                fileName: file.name,
                fileSize: file.size,
                format,
                updatedAt: new Date().toISOString(),
            });
            await addBook(book);
            await saveChapters(bookId, chapters);
            if (rawFile) {
                try {
                    importStage = format === "pdf" ? "保存原始 PDF 文件" : "保存原始文件";
                    setImportStatus(format === "pdf" ? "正在保存原始 PDF 文件…" : "正在保存原始文件…");
                    persistImportDiagnostic({
                        status: "running",
                        stage: importStage,
                        fileName: file.name,
                        fileSize: file.size,
                        format,
                        updatedAt: new Date().toISOString(),
                    });
                    await saveRawFile(bookId, rawFile);
                } catch (saveErr) {
                    await deleteBook(bookId).catch(() => {});
                    const built = buildImportError(importStage, saveErr, format);
                    setImportError(built);
                    persistImportDiagnostic({
                        status: "failed",
                        stage: importStage,
                        fileName: file.name,
                        fileSize: file.size,
                        format,
                        detail: built.detail || built.summary,
                        updatedAt: new Date().toISOString(),
                    });
                    return;
                }
            }
            setBooks(loadBooks());
            setProgressMap(prev => ({ ...prev, [bookId]: { chapterIndex: 0, total: chapters.length, hasProgress: false } }));
            setImportStatus(null);
            persistImportDiagnostic(null);
        } catch (err) {
            console.error("[Reading] Import failed:", err);
            const format = detectedFormat;
            const built = buildImportError(importStage, err, format);
            setImportError(built);
            persistImportDiagnostic({
                status: "failed",
                stage: importStage,
                fileName: file.name,
                fileSize: file.size,
                format,
                detail: built.detail || built.summary,
                updatedAt: new Date().toISOString(),
            });
        } finally {
            setImporting(false);
            setImportStatus(null);
        }
    };

    const handleDelete = async (bookId: string) => {
        if (!confirm("确定删除这本书吗？")) return;
        await saveReadingCover(bookId, null).catch(() => {});
        await deleteBook(bookId);
        setBooks(loadBooks());
        setCoverUrls((prev) => {
            const next = { ...prev };
            if (next[bookId]) { URL.revokeObjectURL(next[bookId]); delete next[bookId]; }
            return next;
        });
    };

    const handleCreateManualBook = async () => {
        if (creatingBook) return;
        if (!newBookTitle.trim()) {
            alert("请输入书名");
            return;
        }
        setCreatingBook(true);
        try {
            const book = await createManualBook({
                title: newBookTitle,
                author: newBookAuthor,
                initialChapterTitle: newBookChapterTitle,
                initialText: newBookInitialText,
            });
            setBooks(loadBooks());
            setProgressMap((prev) => ({ ...prev, [book.id]: { chapterIndex: 0, total: book.totalChapters, hasProgress: false } }));
            setShowCreateDialog(false);
            setNewBookTitle("");
            setNewBookAuthor("");
            setNewBookChapterTitle("第一章");
            setNewBookInitialText("");
        } finally {
            setCreatingBook(false);
        }
    };

    const handleTogglePin = async (book: Book) => {
        await updateBook({ ...book, pinned: !book.pinned });
        setBooks(loadBooks());
        setMenuBook(null);
    };

    const handleSaveMeta = async () => {
        if (!editingMetaBook) return;
        const nextTitle = editTitleDraft.trim() || editingMetaBook.title;
        const nextAuthor = editAuthorDraft.trim() || undefined;
        await updateBook({ ...editingMetaBook, title: nextTitle, author: nextAuthor });
        setBooks(loadBooks());
        setEditingMetaBook(null);
    };

    const handleCoverFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        const targetId = coverTargetBookIdRef.current;
        coverTargetBookIdRef.current = null;
        if (!file || !targetId) return;
        const target = books.find((b) => b.id === targetId);
        if (!target) return;
        await saveReadingCover(targetId, file);
        await updateBook({ ...target, hasCustomCover: true });
        setBooks(loadBooks());
        const url = URL.createObjectURL(file);
        setCoverUrls((prev) => {
            if (prev[targetId]) URL.revokeObjectURL(prev[targetId]);
            return { ...prev, [targetId]: url };
        });
    };

    const handleClearCover = async (book: Book) => {
        await saveReadingCover(book.id, null);
        await updateBook({ ...book, hasCustomCover: false });
        setBooks(loadBooks());
        setCoverUrls((prev) => {
            const next = { ...prev };
            if (next[book.id]) { URL.revokeObjectURL(next[book.id]); delete next[book.id]; }
            return next;
        });
        setMenuBook(null);
    };

    const formatBadge = (f: string) => f.toUpperCase();

    const coverGradients = ["linen", "mist", "graphite", "sage", "cream", "parchment"] as const;
    const coverLayouts = ["layout-1", "layout-2", "layout-3", "layout-4"] as const;

    return (
        <div className="reading-app-surface absolute inset-0 z-[100] flex flex-col">
            <header className="reading-shelf-header">
                <div className="reading-shelf-appbar">
                    <button className="reading-shelf-back" type="button" onClick={onClose} aria-label="返回">
                        <ChevronLeft size={22} strokeWidth={2.5} />
                    </button>
                    <div className="reading-shelf-actions">
                        <button className="reading-shelf-action-btn" type="button" onClick={() => setShowCreateDialog(true)} aria-label="新建书本" title="新建空白/记忆书本">
                            <FilePlus2 size={16} strokeWidth={1.7} />
                        </button>
                        <button className="reading-shelf-action-btn" type="button" onClick={() => setShowInteractionDialog(true)} aria-label="阅读设置">
                            <Settings size={16} strokeWidth={1.7} />
                        </button>
                        <button className="reading-shelf-action-btn" type="button" onClick={() => setShowAppearanceDialog(true)} aria-label="阅读外观">
                            <Palette size={16} strokeWidth={1.7} />
                        </button>
                        <label className="reading-shelf-action-btn reading-shelf-action-primary" style={{ cursor: "pointer" }} title="导入 TXT / EPUB / PDF">
                            <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 5v14M5 12h14" />
                            </svg>
                            <input ref={fileRef} type="file" accept=".txt,.epub,.pdf" onChange={handleFileUpload} className="hidden" disabled={importing} />
                        </label>
                    </div>
                </div>
                <div className="reading-shelf-title-stack">
                    <h1 className="reading-shelf-title">书架</h1>
                    <span className="reading-shelf-subtitle">{books.length} BOOKS IN YOUR LIBRARY</span>
                </div>
            </header>

            <div className="reading-shelf-body">
                <div className="px-4 pb-3">
                    <div className="reading-search-bar">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                        <input
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder={`搜索 ${books.length} 本书`}
                            className="reading-search-input"
                        />
                    </div>
                </div>

                {importing && (
                    <div className="text-center ts-13 py-2" style={{ color: "var(--reading-warm-brown, #8a5a2b)" }}>
                        {importStatus ? `导入中：${importStatus}` : "导入中..."}
                    </div>
                )}
                {importError && (
                    <div className="modal-overlay" data-ui="modal" onClick={dismissImportError}>
                        <div className="reading-import-error-card reading-import-error-dialog" onClick={(e) => e.stopPropagation()}>
                            <button type="button" className="reading-import-error-close" onClick={dismissImportError} aria-label="关闭">✕</button>
                            <div className="reading-import-error-kicker">IMPORT ERROR</div>
                            <div className="ts-13 font-medium" style={{ color: "#2f261f" }}>导入失败</div>
                            <div className="ts-12 mt-1" style={{ color: "#7f7266" }}>{importError.summary}</div>
                            {importError.detail && (
                                <div className="ts-11 mt-2 break-all reading-import-error-detail" style={{ color: "#a39487" }}>{importError.detail}</div>
                            )}
                            <button type="button" className="reading-import-error-ok" onClick={dismissImportError}>知道了</button>
                        </div>
                    </div>
                )}

                {filteredBooks.length === 0 ? (
                    <div className="py-10 text-center ts-14" style={{ color: "var(--reading-warm-ink-tertiary, #999)" }}>
                        {books.length === 0 ? "还没有书籍，点右上角 + 导入" : "没有匹配的书籍"}
                    </div>
                ) : (
                    <div className="reading-book-list">
                        {filteredBooks.map(book => {
                            const prog = progressMap[book.id];
                            const fallbackFraction = prog?.hasProgress && prog.total > 0
                                ? Math.min(1, Math.max(0, (prog.chapterIndex + 1) / prog.total))
                                : 0;
                            const progressFraction = prog?.hasProgress
                                ? Math.min(1, Math.max(0, prog.fraction ?? fallbackFraction))
                                : 0;
                            const progressPct = Math.round(progressFraction * 100);
                            const progressMeta = !prog?.hasProgress
                                ? null
                                : prog.scope === "book" && prog.current && prog.pageTotal
                                    ? `${prog.current}/${prog.pageTotal}`
                                    : prog.current && prog.pageTotal
                                        ? `第${Math.max(1, prog.chapterIndex + 1)}章 · ${prog.current}/${prog.pageTotal}`
                                        : `第${Math.max(1, prog.chapterIndex + 1)}/${Math.max(1, prog.total)}章`;
                            const gradient = coverGradients[book.title.length % coverGradients.length];
                            const layout = coverLayouts[(book.title.length + (book.author?.length || 0)) % coverLayouts.length];
                            const customCoverUrl = coverUrls[book.id];
                            const companionName = companionNames[book.id];
                            const annotCount = annotationCounts[book.id] || 0;
                            return (
                                <div key={book.id} className="reading-list-item" onClick={() => onOpenBook(book)}>
                                    <div
                                        className={`reading-list-cover reading-list-cover--${gradient} reading-list-cover--${layout}`}
                                        style={customCoverUrl ? { padding: 0, overflow: "hidden" } : undefined}
                                    >
                                        {customCoverUrl ? (
                                            <img src={customCoverUrl} alt={book.title} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
                                        ) : (
                                            <>
                                                <span className="reading-list-cover-author">{book.author || ""}</span>
                                                <span className="reading-list-cover-title">{book.title}</span>
                                            </>
                                        )}
                                    </div>
                                    <div className="reading-list-info">
                                        <span className="reading-list-title flex items-center gap-1">
                                            {book.pinned && <Pin size={12} className="shrink-0" style={{ color: "var(--reading-warm-brown, #8a5a2b)" }} />}
                                            <span className="truncate">{book.title}</span>
                                        </span>
                                        {book.author && <span className="reading-list-author">{book.author}</span>}
                                        <div className="reading-list-meta flex-wrap">
                                            <span className="reading-list-badge">{formatBadge(book.format)}</span>
                                            <span>{book.totalChapters}章</span>
                                            {companionName && <span>· {companionName}伴读</span>}
                                            {annotCount > 0 && <span>· {annotCount}条批注</span>}
                                        </div>
                                        <div className="reading-list-progress-row">
                                            <span className="reading-list-progress-label">
                                                {prog?.hasProgress ? `阅读进度 ${progressPct}%` : "未开始阅读"}
                                            </span>
                                            {progressMeta && (
                                                <span className="reading-list-progress-meta">
                                                    {progressMeta}
                                                </span>
                                            )}
                                        </div>
                                        <div className="reading-list-progress-track" aria-hidden="true">
                                            <div className="reading-list-progress-fill" style={{ width: `${prog?.hasProgress ? progressPct : 0}%` }} />
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        className="reading-list-delete"
                                        aria-label="管理书籍"
                                        title="管理书籍与章节"
                                        onClick={(e) => { e.stopPropagation(); setMenuBook(book); }}
                                    >
                                        <MoreHorizontal size={16} />
                                    </button>
                                </div>
                            );
                        })}
                    </div>
                )}

                <div className="reading-shelf-footer">
                    共 {books.length} 本书籍
                </div>
            </div>

            {showAppearanceDialog && (
                <ReadingAppearanceDialog
                    appearance={appearance}
                    backgroundUrl={backgroundUrl}
                    onClose={() => setShowAppearanceDialog(false)}
                    onSave={onSaveAppearance}
                />
            )}

            {showInteractionDialog && (
                <ReadingInteractionDialog onClose={() => setShowInteractionDialog(false)} />
            )}

            <input
                ref={coverInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => void handleCoverFileSelected(e)}
            />

            {showCreateDialog && (
                <ContentDialog
                    title="新建书本"
                    confirmLabel={creatingBook ? "创建中…" : "创建"}
                    cancelLabel="取消"
                    onConfirm={() => void handleCreateManualBook()}
                    onCancel={() => { if (!creatingBook) setShowCreateDialog(false); }}
                >
                    <div className="flex flex-col gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="ts-12 font-medium text-stone-600">书名（必填）</span>
                            <input
                                className="ui-input"
                                value={newBookTitle}
                                onChange={(e) => setNewBookTitle(e.target.value)}
                                placeholder="例如：跨平台记忆合集"
                                disabled={creatingBook}
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="ts-12 font-medium text-stone-600">作者（可选）</span>
                            <input
                                className="ui-input"
                                value={newBookAuthor}
                                onChange={(e) => setNewBookAuthor(e.target.value)}
                                placeholder="例如：我和TA"
                                disabled={creatingBook}
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="ts-12 font-medium text-stone-600">第一章标题</span>
                            <input
                                className="ui-input"
                                value={newBookChapterTitle}
                                onChange={(e) => setNewBookChapterTitle(e.target.value)}
                                placeholder="第一章"
                                disabled={creatingBook}
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="ts-12 font-medium text-stone-600">初始正文（可留空，以后随时增添章节）</span>
                            <textarea
                                className="ui-textarea"
                                rows={5}
                                value={newBookInitialText}
                                onChange={(e) => setNewBookInitialText(e.target.value)}
                                placeholder="可直接粘贴第一批文本，或留空先建书…"
                                disabled={creatingBook}
                            />
                        </label>
                    </div>
                </ContentDialog>
            )}

            {menuBook && (
                <ContentDialog
                    title={menuBook.title}
                    confirmLabel="关闭"
                    cancelLabel=""
                    onConfirm={() => setMenuBook(null)}
                    onCancel={() => setMenuBook(null)}
                >
                    <div className="flex flex-col gap-2">
                        {menuBook.format !== "pdf" && (
                            <button
                                type="button"
                                className="ui-btn ui-btn-primary w-full justify-start"
                                onClick={() => {
                                    const target = menuBook;
                                    setMenuBook(null);
                                    setChapterEditorBook(target);
                                }}
                            >
                                <ListOrdered size={16} /> 管理 / 增添章节
                            </button>
                        )}
                        <button
                            type="button"
                            className="ui-btn ui-btn-outline w-full justify-start"
                            onClick={() => {
                                const target = menuBook;
                                setMenuBook(null);
                                setEditingMetaBook(target);
                                setEditTitleDraft(target.title);
                                setEditAuthorDraft(target.author || "");
                            }}
                        >
                            <Pencil size={16} /> 修改书名 / 作者
                        </button>
                        <button
                            type="button"
                            className="ui-btn ui-btn-outline w-full justify-start"
                            onClick={() => {
                                coverTargetBookIdRef.current = menuBook.id;
                                setMenuBook(null);
                                coverInputRef.current?.click();
                            }}
                        >
                            <ImagePlus size={16} /> {menuBook.hasCustomCover ? "更换封面图片" : "设置封面图片"}
                        </button>
                        {menuBook.hasCustomCover && (
                            <button
                                type="button"
                                className="ui-btn ui-btn-ghost w-full justify-start"
                                onClick={() => void handleClearCover(menuBook)}
                            >
                                <Trash2 size={16} /> 恢复默认封面
                            </button>
                        )}
                        <button
                            type="button"
                            className="ui-btn ui-btn-outline w-full justify-start"
                            onClick={() => void handleTogglePin(menuBook)}
                        >
                            <Pin size={16} /> {menuBook.pinned ? "取消置顶" : "置顶到书架顶部"}
                        </button>
                        <button
                            type="button"
                            className="ui-btn ui-btn-danger w-full justify-start"
                            onClick={() => {
                                const id = menuBook.id;
                                setMenuBook(null);
                                void handleDelete(id);
                            }}
                        >
                            <Trash2 size={16} /> 删除书籍
                        </button>
                    </div>
                </ContentDialog>
            )}

            {editingMetaBook && (
                <ContentDialog
                    title="修改书籍信息"
                    confirmLabel="保存"
                    cancelLabel="取消"
                    onConfirm={() => void handleSaveMeta()}
                    onCancel={() => setEditingMetaBook(null)}
                >
                    <div className="flex flex-col gap-3">
                        <label className="flex flex-col gap-1">
                            <span className="ts-12 font-medium text-stone-600">书名</span>
                            <input
                                className="ui-input"
                                value={editTitleDraft}
                                onChange={(e) => setEditTitleDraft(e.target.value)}
                            />
                        </label>
                        <label className="flex flex-col gap-1">
                            <span className="ts-12 font-medium text-stone-600">作者</span>
                            <input
                                className="ui-input"
                                value={editAuthorDraft}
                                onChange={(e) => setEditAuthorDraft(e.target.value)}
                                placeholder="可选"
                            />
                        </label>
                    </div>
                </ContentDialog>
            )}

            {chapterEditorBook && (
                <ReadingChapterEditorDialog
                    book={chapterEditorBook}
                    onClose={() => setChapterEditorBook(null)}
                    onChaptersChanged={(next) => {
                        setBooks(loadBooks());
                        setProgressMap((prev) => {
                            const cur = prev[chapterEditorBook.id];
                            return {
                                ...prev,
                                [chapterEditorBook.id]: cur
                                    ? { ...cur, total: next.length }
                                    : { chapterIndex: 0, total: next.length, hasProgress: false },
                            };
                        });
                    }}
                />
            )}
        </div>
    );
}
