"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { BookOpenText, ChevronLeft, Eye, Plus, Send, Trash2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ui/modal";
import { loadDiaryEntryFontAssetId, loadDiaryEntryFontScale } from "@/lib/diary-entry-storage";
import {
  deletePersonalNote,
  loadPersonalNotes,
  savePersonalNote,
  type PersonalNote,
} from "@/lib/personal-notes-storage";
import { getThemeAssetDataUrl } from "@/lib/theme-storage";
import { PersonalNoteActionDialog, type NoteAction } from "./personal-note-actions";
import { useDiaryPaperFont } from "./use-diary-paper-font";
import { DiaryTranslateBar } from "./diary-translate-bar";

type Draft = Omit<PersonalNote, "updatedAt">;

function formatLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function PersonalNotesPage({
  identityId,
  onBack,
  onNotice,
}: {
  identityId: string | null;
  onBack: () => void;
  onNotice?: (notice: string) => void;
}) {
  const [fontDataUrl, setFontDataUrl] = useState<string | null>(null);
  const fontStyle = useDiaryPaperFont(fontDataUrl, loadDiaryEntryFontScale());
  const [notes, setNotes] = useState<PersonalNote[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [action, setAction] = useState<NoteAction | null>(null);
  const [confirm, setConfirm] = useState<"delete" | "discard" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const saving = useRef(false);
  const overlay = useRef<HTMLDivElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const editorOpen = Boolean(draft);

  useEffect(() => {
    try {
      setNotes(loadPersonalNotes(identityId));
      setLoaded(true);
    } catch {
      setError("日记读取失败，请退出后重试。");
    }
  }, [identityId]);

  useEffect(() => {
    const assetId = loadDiaryEntryFontAssetId();
    if (!assetId) return;
    let active = true;
    void getThemeAssetDataUrl(assetId).then(url => {
      if (active) setFontDataUrl(url);
    }).catch(() => {});
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!editorOpen) {
      returnFocus.current?.focus({ preventScroll: true });
      returnFocus.current = null;
      return;
    }
    closeButton.current?.focus({ preventScroll: true });
    const node = overlay.current;
    const viewport = window.visualViewport;
    const shell = node?.parentElement;
    if (!node || !viewport || !shell) return;
    const fitViewport = () => {
      const rect = shell.getBoundingClientRect();
      const scale = rect.height / (shell.offsetHeight || 1) || 1;
      const top = Math.max(0, (viewport.offsetTop - rect.top) / scale);
      const bottom = Math.max(0, (rect.bottom - viewport.offsetTop - viewport.height) / scale);
      node.style.top = `${top}px`;
      node.style.bottom = `${bottom}px`;
    };
    fitViewport();
    viewport.addEventListener("resize", fitViewport);
    viewport.addEventListener("scroll", fitViewport);
    return () => {
      viewport.removeEventListener("resize", fitViewport);
      viewport.removeEventListener("scroll", fitViewport);
    };
  }, [editorOpen]);

  const existing = notes.find(note => note.id === draft?.id);
  const hasEdits = draft && (
    draft.title !== (existing?.title ?? "")
    || draft.body !== (existing?.body ?? "")
    || (existing && draft.date !== existing.date)
  );
  const back = () => {
    if (saving.current || confirm) return;
    if (!draft) {
      onBack();
      return;
    }
    if (hasEdits) {
      setConfirm("discard");
      return;
    }
    setDraft(null);
    setError("");
  };

  const open = (note: Draft) => {
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setError("");
    setDraft(note);
  };

  const create = () => open({
    id: globalThis.crypto?.randomUUID?.() ?? `note_${Date.now()}_${Math.random().toString(36).slice(2)}`,
    identityId,
    kind: "diary",
    title: "",
    body: "",
    date: formatLocalIsoDate(new Date()),
  });

  const finish = async (operation: () => Promise<void>, errorMessage: string) => {
    if (saving.current) return;
    saving.current = true;
    setBusy(true);
    setError("");
    try {
      await operation();
      setNotes(loadPersonalNotes(identityId));
      setDraft(null);
    } catch {
      setError(errorMessage);
    } finally {
      saving.current = false;
      setBusy(false);
    }
  };

  const canSave = draft && (draft.title.trim() || draft.body.trim()) && Boolean(draft.date);
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!draft || !canSave) return;
    void finish(() => savePersonalNote(draft), "保存失败，内容仍在编辑框里，请重试。");
  };

  return (
    <section className="diary-app diary-entry-app personal-notes-app personal-diary-app" style={fontStyle}>
      <header className="diary-app-header" inert={editorOpen || Boolean(action) || undefined}>
        <button type="button" className="diary-icon-btn" onClick={onBack} aria-label="返回">
          <ChevronLeft size={20} />
        </button>
        <div><h1>我的日记</h1></div>
        {loaded ? (
          <button type="button" className="diary-icon-btn personal-notes-add" onClick={create} aria-label="新建日记">
            <Plus size={22} />
          </button>
        ) : <span className="diary-header-spacer" />}
      </header>

      <main className="diary-entry-main personal-notes-main" inert={editorOpen || Boolean(action) || undefined}>
        {!draft && error ? (
          <p className="personal-notes-error" role="alert">{error}</p>
        ) : loaded && (
          notes.length ? (
            <>
              <div className="personal-note-list-actions">
                <button type="button" onClick={() => setAction({ mode: "share" })}><Send size={15} /> 发给角色</button>
                <button type="button" onClick={() => setAction({ mode: "peek" })}><Eye size={17} /> 让角色偷看</button>
              </div>
              <div className="diary-entry-list">
                {notes.map(note => {
                  const preview = note.body.trim().replace(/\s+/g, " ");
                  return (
                    <button type="button" key={note.id} className="diary-entry-card" onClick={() => open(note)}>
                      <strong>{note.title || preview.slice(0, 32)}</strong>
                      {preview && <span className="diary-entry-card-text">{preview}</span>}
                      <span className="diary-entry-card-meta">
                        <time dateTime={note.date}>{note.date}</time>
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          ) : (
            <div className="diary-entry-empty">
              <BookOpenText size={34} strokeWidth={1.5} />
              <h2>还没有日记</h2>
              <button type="button" onClick={create}>新建日记</button>
            </div>
          )
        )}
      </main>

      {draft && (
        <div ref={overlay} className="nw-modal-backdrop personal-note-overlay" onClick={back}>
          <form
            className="diary-entry-detail-paper personal-note-editor"
            role="dialog"
            aria-modal="true"
            aria-label={`${existing ? "编辑" : "新建"}日记`}
            onClick={event => event.stopPropagation()}
            onSubmit={save}
            inert={Boolean(confirm || action) || undefined}
            onKeyDown={event => {
              if (event.key === "Escape" && !event.nativeEvent.isComposing) {
                event.stopPropagation();
                back();
              }
            }}
          >
            <span className="diary-entry-paper-clip" aria-hidden="true" />
            <div className="diary-entry-detail-scroll">
              <header>
                <div>
                  <input
                    className="personal-note-date"
                    type="date"
                    aria-label="日期"
                    required
                    value={draft.date}
                    disabled={busy}
                    onChange={event => setDraft({ ...draft, date: event.target.value })}
                  />
                  <input
                    className="personal-note-title"
                    aria-label="标题"
                    placeholder="标题（选填）"
                    value={draft.title}
                    disabled={busy}
                    onChange={event => setDraft({ ...draft, title: event.target.value })}
                  />
                </div>
                <button ref={closeButton} type="button" onClick={back} disabled={busy} aria-label="关闭">
                  <X size={19} />
                </button>
              </header>
              <textarea
                className="personal-note-writing diary-entry-paragraph"
                aria-label="正文"
                value={draft.body}
                disabled={busy}
                placeholder="写下今天的事…"
                onChange={event => setDraft({ ...draft, body: event.target.value })}
              />
              {draft.body.trim() && (
                <DiaryTranslateBar
                  compact
                  entryKey={`my_diary:${draft.id}`}
                  title={draft.title}
                  body={draft.body}
                />
              )}
              {error && <p className="personal-notes-error" role="alert">{error}</p>}
            </div>
            {existing && (
              <div className="personal-note-list-actions personal-note-editor-actions">
                <button type="button" onClick={() => setAction({ mode: "share", selectedId: existing.id })} disabled={busy || Boolean(hasEdits)}>
                  <Send size={15} /> 发给角色
                </button>
                <button type="button" onClick={() => setAction({ mode: "peek", selectedId: existing.id })} disabled={busy || Boolean(hasEdits)}>
                  <Eye size={17} /> 让角色偷看
                </button>
                {hasEdits && <small>保存后可发送或生成心声</small>}
              </div>
            )}
            <footer className="personal-notes-actions">
              {existing && (
                <button type="button" className="personal-note-delete" onClick={() => setConfirm("delete")} disabled={busy}>
                  <Trash2 size={15} /> 删除
                </button>
              )}
              <button type="submit" className="diary-entry-confirm-btn" disabled={busy || !canSave}>
                {busy ? "处理中…" : "保存"}
              </button>
            </footer>
          </form>
        </div>
      )}

      {action && (
        <PersonalNoteActionDialog
          action={action}
          identityId={identityId}
          onClose={() => {
            setAction(null);
            if (editorOpen) requestAnimationFrame(() => closeButton.current?.focus({ preventScroll: true }));
          }}
          onNotice={onNotice}
        />
      )}

      {confirm && (
        <ConfirmDialog
          title={confirm === "delete" ? "删除这条日记？" : "放弃本次编辑？"}
          message={confirm === "delete" ? "删除后无法恢复。" : "未保存的改动会丢失。"}
          variant="danger"
          confirmLabel={confirm === "delete" ? "删除" : "放弃"}
          onCancel={() => {
            setConfirm(null);
            requestAnimationFrame(() => closeButton.current?.focus({ preventScroll: true }));
          }}
          onConfirm={() => {
            setConfirm(null);
            if (confirm === "delete" && existing) {
              void finish(() => deletePersonalNote(existing.id, identityId), "删除失败，请重试。");
            } else {
              setDraft(null);
              setError("");
            }
          }}
        />
      )}
    </section>
  );
}
