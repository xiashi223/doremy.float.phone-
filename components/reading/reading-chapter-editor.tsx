"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileUp, Pencil, Plus, Trash2 } from "lucide-react";
import { ContentDialog } from "@/components/ui/modal";
import {
    appendBookChapters,
    deleteBookChapter,
    loadChapters,
    loadReadingInteractionConfig,
    splitTextToParagraphs,
    updateBookChapter,
} from "@/lib/reading-storage";
import { decodeTxtArrayBuffer, parseTxtContent } from "@/lib/reading-parser";
import type { Book, BookChapter } from "@/lib/reading-types";

type Props = {
    book: Book;
    onClose: () => void;
    /** 章节变更后回调（返回最新章节列表） */
    onChaptersChanged?: (chapters: BookChapter[]) => void;
    /** 可选：点击某章节直接跳去阅读 */
    onJumpToChapter?: (chapterIndex: number) => void;
};

type EditMode =
    | { kind: "list" }
    | { kind: "add" }
    | { kind: "edit"; chapter: BookChapter };

export function ReadingChapterEditorDialog({ book, onClose, onChaptersChanged, onJumpToChapter }: Props) {
    const [chapters, setChapters] = useState<BookChapter[]>([]);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [mode, setMode] = useState<EditMode>({ kind: "list" });
    const [titleDraft, setTitleDraft] = useState("");
    const [bodyDraft, setBodyDraft] = useState("");
    const [autoSplitChapters, setAutoSplitChapters] = useState(false);
    const [statusNote, setStatusNote] = useState<string | null>(null);
    const txtImportRef = useRef<HTMLInputElement>(null);

    const reload = useCallback(async () => {
        setLoading(true);
        try {
            const list = await loadChapters(book.id);
            setChapters(list);
        } finally {
            setLoading(false);
        }
    }, [book.id]);

    useEffect(() => {
        void reload();
    }, [reload]);

    const openAdd = () => {
        setStatusNote(null);
        setTitleDraft(`第${chapters.length + 1}章`);
        setBodyDraft("");
        setAutoSplitChapters(false);
        setMode({ kind: "add" });
    };

    const openEdit = (chapter: BookChapter) => {
        setStatusNote(null);
        setTitleDraft(chapter.title);
        setBodyDraft(chapter.paragraphs.join("\n\n"));
        setMode({ kind: "edit", chapter });
    };

    const handleSaveEditor = async () => {
        if (saving) return;
        const trimmedBody = bodyDraft.trim();
        if (!trimmedBody) {
            setStatusNote("请输入章节正文内容");
            return;
        }
        setSaving(true);
        setStatusNote(null);
        try {
            let next: BookChapter[];
            if (mode.kind === "add") {
                if (autoSplitChapters) {
                    const cfg = loadReadingInteractionConfig();
                    const parsed = parseTxtContent(trimmedBody, `${titleDraft || book.title}.txt`, cfg.paragraphMode);
                    next = await appendBookChapters(
                        book.id,
                        parsed.chapters.map((ch) => ({ title: ch.title, paragraphs: ch.paragraphs })),
                    );
                    setStatusNote(`已智能拆分并追加 ${parsed.chapters.length} 章`);
                } else {
                    next = await appendBookChapters(book.id, [
                        {
                            title: titleDraft.trim() || `第${chapters.length + 1}章`,
                            paragraphs: splitTextToParagraphs(trimmedBody),
                        },
                    ]);
                    setStatusNote("已追加新章节");
                }
            } else if (mode.kind === "edit") {
                next = await updateBookChapter(book.id, mode.chapter.id, {
                    title: titleDraft.trim() || mode.chapter.title,
                    paragraphs: splitTextToParagraphs(trimmedBody),
                });
                setStatusNote("章节修改已保存");
            } else {
                return;
            }
            setChapters(next);
            onChaptersChanged?.(next);
            setMode({ kind: "list" });
        } catch (err) {
            setStatusNote(err instanceof Error ? err.message : "保存失败");
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteChapter = async (chapter: BookChapter) => {
        if (saving) return;
        if (chapters.length <= 1) {
            setStatusNote("书本至少需要保留 1 个章节，如需替换请直接编辑该章");
            return;
        }
        if (!confirm(`确定删除章节「${chapter.title}」吗？该章批注也会一并移除。`)) return;
        setSaving(true);
        setStatusNote(null);
        try {
            const next = await deleteBookChapter(book.id, chapter.id);
            setChapters(next);
            onChaptersChanged?.(next);
            setStatusNote(`已删除「${chapter.title}」`);
        } finally {
            setSaving(false);
        }
    };

    const handleImportTxtAppend = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = "";
        if (!file || saving) return;
        setSaving(true);
        setStatusNote(null);
        try {
            const cfg = loadReadingInteractionConfig();
            const { text } = decodeTxtArrayBuffer(await file.arrayBuffer(), cfg.txtEncoding);
            const parsed = parseTxtContent(text, file.name, cfg.paragraphMode);
            const next = await appendBookChapters(
                book.id,
                parsed.chapters.map((ch) => ({ title: ch.title, paragraphs: ch.paragraphs })),
            );
            setChapters(next);
            onChaptersChanged?.(next);
            setStatusNote(`已从 ${file.name} 追加 ${parsed.chapters.length} 章`);
        } catch (err) {
            setStatusNote(err instanceof Error ? err.message : "导入 TXT 追加失败");
        } finally {
            setSaving(false);
        }
    };

    if (mode.kind === "add" || mode.kind === "edit") {
        return (
            <ContentDialog
                title={mode.kind === "add" ? `新增章节 · ${book.title}` : `编辑章节 · ${mode.chapter.title}`}
                confirmLabel={saving ? "保存中…" : "保存"}
                cancelLabel="返回列表"
                onConfirm={() => void handleSaveEditor()}
                onCancel={() => { if (!saving) setMode({ kind: "list" }); }}
            >
                <div className="flex flex-col gap-3">
                    <label className="flex flex-col gap-1">
                        <span className="ts-12 font-medium text-stone-600">章节标题</span>
                        <input
                            className="ui-input"
                            value={titleDraft}
                            onChange={(e) => setTitleDraft(e.target.value)}
                            placeholder={`例如：第${chapters.length + 1}章 记忆归档`}
                            disabled={saving || (mode.kind === "add" && autoSplitChapters)}
                        />
                    </label>
                    {mode.kind === "add" && (
                        <label className="flex items-center gap-2 ts-12 text-stone-600 cursor-pointer select-none">
                            <input
                                type="checkbox"
                                checked={autoSplitChapters}
                                onChange={(e) => setAutoSplitChapters(e.target.checked)}
                                disabled={saving}
                            />
                            <span>按正文中的「第X章 / Chapter」标题自动拆成多章追加</span>
                        </label>
                    )}
                    <label className="flex flex-col gap-1">
                        <span className="ts-12 font-medium text-stone-600">章节正文（换行自动分段，可直接粘贴其他平台记录）</span>
                        <textarea
                            className="ui-textarea"
                            rows={10}
                            value={bodyDraft}
                            onChange={(e) => setBodyDraft(e.target.value)}
                            placeholder="粘贴或输入正文内容…"
                            disabled={saving}
                        />
                    </label>
                    {statusNote && <p className="m-0 ts-12 text-amber-700">{statusNote}</p>}
                </div>
            </ContentDialog>
        );
    }

    return (
        <ContentDialog
            title={`章节管理 · ${book.title}`}
            confirmLabel="完成"
            cancelLabel=""
            onConfirm={onClose}
            onCancel={onClose}
        >
            <div className="flex flex-col gap-3">
                <div className="flex gap-2">
                    <button
                        type="button"
                        className="ui-btn ui-btn-primary flex-1"
                        onClick={openAdd}
                        disabled={saving}
                    >
                        <Plus size={15} /> 新增章节
                    </button>
                    <button
                        type="button"
                        className="ui-btn ui-btn-outline flex-1"
                        onClick={() => txtImportRef.current?.click()}
                        disabled={saving}
                    >
                        <FileUp size={15} /> 导入TXT追加
                    </button>
                    <input
                        ref={txtImportRef}
                        type="file"
                        accept=".txt,text/plain"
                        className="hidden"
                        onChange={(e) => void handleImportTxtAppend(e)}
                    />
                </div>
                {statusNote && (
                    <div className="rounded-lg bg-amber-50 px-3 py-1.5 ts-12 text-amber-800">{statusNote}</div>
                )}
                <div className="flex flex-col gap-1.5 max-h-[46vh] overflow-y-auto pr-1">
                    {loading ? (
                        <div className="py-6 text-center ts-12 text-stone-400">加载章节中…</div>
                    ) : chapters.length === 0 ? (
                        <div className="py-6 text-center ts-12 text-stone-400">还没有章节，点击上方「新增章节」开始</div>
                    ) : (
                        chapters.map((chapter, idx) => {
                            const chars = chapter.paragraphs.reduce((sum, p) => sum + p.replace(/\s+/g, "").length, 0);
                            return (
                                <div
                                    key={chapter.id}
                                    className="flex items-center justify-between gap-2 rounded-xl border border-stone-200/80 bg-white/70 px-3 py-2"
                                >
                                    <button
                                        type="button"
                                        className="min-w-0 flex-1 text-left"
                                        onClick={() => {
                                            if (onJumpToChapter) {
                                                onJumpToChapter(idx);
                                                onClose();
                                            } else {
                                                openEdit(chapter);
                                            }
                                        }}
                                    >
                                        <div className="truncate ts-13 font-medium text-stone-800">
                                            {chapter.title || `第${idx + 1}章`}
                                        </div>
                                        <div className="ts-11 text-stone-400">
                                            第 {idx + 1} 章 · {chapter.paragraphs.length} 段 · {chars.toLocaleString()} 字
                                        </div>
                                    </button>
                                    <div className="flex items-center gap-1 shrink-0">
                                        <button
                                            type="button"
                                            className="ui-link-btn"
                                            aria-label="编辑章节"
                                            title="编辑章节"
                                            onClick={() => openEdit(chapter)}
                                            disabled={saving}
                                        >
                                            <Pencil size={15} />
                                        </button>
                                        <button
                                            type="button"
                                            className="ui-link-btn"
                                            data-variant="danger"
                                            aria-label="删除章节"
                                            title="删除章节"
                                            onClick={() => void handleDeleteChapter(chapter)}
                                            disabled={saving}
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                </div>
                            );
                        })
                    )}
                </div>
            </div>
        </ContentDialog>
    );
}
