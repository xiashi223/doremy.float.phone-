"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Minus,
  BookOpen,
  Library,
  Flame,
  Grid2X2,
  UserRound,
  Plus,
  Search,
  RefreshCw,
  Settings,
  ChevronLeft,
  ChevronRight,
  X,
  MoreHorizontal,
  Bookmark,
  MessageCircle,
  Heart,
  Share,
  Languages,
  PenLine,
  Upload,
  LoaderCircle,
} from "lucide-react";
import { loadCharacters } from "@/lib/character-storage";
import { loadWorldBooks } from "@/lib/settings-storage";
import { extractReadableFileText } from "@/lib/file-text";
import { NOVEL_STYLES, NOVEL_TAGS } from "@/lib/novel-styles";
import {
  NOVEL_COMMON_LANGUAGES,
  NOVEL_NPC_AVATAR,
  NOVEL_SNAPSHOT_NAV_EVENT,
  NOVEL_SNAPSHOT_NAV_KEY,
  loadNovel,
  saveNovel,
  addNovelTagGroup,
  removeNovelTagGroup,
  newNovelBook,
  defaultNovelSpec,
  novelId,
  novelWordCount,
  sortedNovelBooks,
  changeNovelOriginLanguage,
  type NovelBook,
  type NovelChapter,
  type NovelComment,
  type NovelCommunityLanguage,
  type NovelPost,
  type NovelSpec,
  type NovelState,
  type NovelZone,
} from "@/lib/novel-storage";
import {
  NOVEL_GROUP_SHARE_PREFIX,
  listNovelShareGroups,
  generateNovelPostReplies,
  generateNovelBooks,
  generateNovelChapterCommentBatch,
  generateNovelChapter,
  generateNovelPosts,
  generateNovelComments,
  novelOutline,
  rewriteNovelChapter,
  translateNovel,
  translateNovelTo,
  shareNovelChapter,
} from "@/lib/novel-engine";
import "./novel.css";

type Page =
  | "shelf"
  | "hot"
  | "zone"
  | "user"
  | "zoneDetail"
  | "book"
  | "reader"
  | "settings"
  | "styles"
  | "savedPosts";
type Sheet =
  | "bookEdit"
  | "chapterEdit"
  | "next"
  | "outline"
  | "generate"
  | "filters"
  | "style"
  | "styleEdit"
  | "zoneEdit"
  | "refresh"
  | "post"
  | "share"
  | "reviews"
  | "comments"
  | "bookMenu"
  | "chapterMenu"
  | "rewrite"
  | "preview"
  | "confirm"
  | null;

const READING_LANGUAGES = ["简中", "繁中（港澳台）", "日文", "韩文", "英文"];
const toggle = (a: string[], v: string) => (a.includes(v) ? a.filter((x) => x !== v) : [...a, v]);

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("文件读取失败"));
    reader.readAsDataURL(file);
  });
}

export function NovelApp({
  onClose,
  onNotice,
}: {
  onClose: () => void;
  onNotice?: (text: string) => void;
}) {
  const [zoneLanguage, setZoneLanguage] = useState<NovelCommunityLanguage | undefined>(undefined);
  const [commentZone, setCommentZone] = useState<string | undefined>(undefined);
  const [s, setS] = useState<NovelState>(loadNovel);
  const [page, setPage] = useState<Page>("shelf");
  const [sheet, setSheet] = useState<Sheet>(null);
  const [shelf, setShelf] = useState<"mine" | "saved">("mine");
  const [zoneTab, setZoneTab] = useState<"novels" | "posts">("novels");
  const [bookId, setBookId] = useState("");
  const [chapterId, setChapterId] = useState("");
  const [zoneId, setZoneId] = useState("");
  const [postId, setPostId] = useState("");
  const [from, setFrom] = useState<Page>("shelf");
  const [spec, setSpec] = useState<NovelSpec>(() => ({
    ...defaultNovelSpec(),
    styleIds: loadNovel().defaultStyleIds,
  }));
  const [bookDraft, setBookDraft] = useState<NovelBook | null>(null);
  const [chapterDraft, setChapterDraft] = useState<NovelChapter | null>(null);
  const [styleDraft, setStyleDraft] = useState({
    id: "",
    name: "",
    content: "",
    worldBookIds: [] as string[],
  });
  const [zoneName, setZoneName] = useState("");
  const [direction, setDirection] = useState("");
  const [count, setCount] = useState(1);
  const [readingLanguage, setReadingLanguage] = useState("简中");
  const [castMode, setCastMode] = useState(false);
  const [genMode, setGenMode] = useState<"hot" | "zone" | "mine" | "posts">("hot");
  const [busy, setBusy] = useState("");
  const [notice, setNotice] = useState("");
  const [translated, setTranslated] = useState<Record<string, boolean>>({});
  const [commentText, setCommentText] = useState("");
  const [rating, setRating] = useState(5);
  const [sharePeople, setSharePeople] = useState<string[]>([]);
  const [newTag, setNewTag] = useState("");
  const [tagGroup, setTagGroup] = useState<string | null>(null);
  const [includeAny, setIncludeAny] = useState(false);
  const [outlineText, setOutlineText] = useState("");
  const [preview, setPreview] = useState<{
    chapter: NovelChapter;
    summary?: string;
    state?: string;
    threads?: string;
    finished?: boolean;
    rewrite?: boolean;
  } | null>(null);
  const [backSheet, setBackSheet] = useState<Sheet>(null);
  const [confirm, setConfirm] = useState<{ title: string; body: string; run: () => void } | null>(null);
  const [relationFrom, setRelationFrom] = useState("");
  const [relationTo, setRelationTo] = useState("");
  const [relationKind, setRelationKind] = useState("爱情");
  const [searchApplied, setSearchApplied] = useState(false);

  const authorFile = useRef<HTMLInputElement>(null);
  const stateRef = useRef(s);
  const busyRef = useRef(false);
  const abort = useRef<AbortController | null>(null);
  const alive = useRef(true);
  const view = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  stateRef.current = s;

  const characters = loadCharacters();
  const shareGroups = listNovelShareGroups();
  const styles = [...NOVEL_STYLES, ...s.styles];
  const books = loadWorldBooks();
  const book = s.books.find((b) => b.id === bookId);
  const currentChapter = book?.chapters.find((c) => c.id === chapterId);
  const zone = s.zones.find((z) => z.id === zoneId);
  const post = s.posts.find((p) => p.id === postId);

  function update(fn: (v: NovelState) => NovelState) {
    setS((v) => {
      const n = fn(v);
      saveNovel(n);
      stateRef.current = n;
      return n;
    });
  }
  function patchBook(id: string, fn: (b: NovelBook) => NovelBook) {
    update((v) => ({
      ...v,
      books: v.books.map((b) => (b.id === id ? { ...fn(b), updatedAt: Date.now() } : b)),
    }));
  }
  function toast(t: string) {
    setNotice(t);
    onNotice?.(t);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setNotice(""), 3600);
  }
  function navigate(p: Page) {
    setTagGroup(null);
    setSheet(null);
    setPage(p);
    view.current?.scrollTo(0, 0);
  }
  function openBook(b: NovelBook) {
    setCommentZone(page === "zoneDetail" ? zoneId : undefined);
    setFrom(page);
    setBookId(b.id);
    navigate("book");
  }
  function openChapter(c: NovelChapter) {
    setReadingLanguage("简中");
    setChapterId(c.id);
    navigate("reader");
  }
  function closeSheet() {
    if (busyRef.current) return;
    if (tagGroup) {
      setTagGroup(null);
      return;
    }
    if (sheet === "bookEdit" && bookDraft) {
      update((v) => {
        let active = v.drafts.active;
        try {
          const saved = JSON.parse(active || "null");
          if (saved?.type === "book" && saved.value?.id === bookDraft.id) active = "";
        } catch {
          // ignore
        }
        return active === v.drafts.active ? v : { ...v, drafts: { ...v.drafts, active } };
      });
    }
    setSheet(null);
    setBackSheet(null);
  }
  function saveBookForLater() {
    if (!bookDraft) return;
    update((v) => ({
      ...v,
      drafts: { ...v.drafts, active: JSON.stringify({ type: "book", value: bookDraft, bookId }) },
    }));
    setSheet(null);
    setBackSheet(null);
  }
  async function run(label: string, fn: (signal: AbortSignal) => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true;
    const a = new AbortController();
    abort.current = a;
    setBusy(label);
    try {
      await fn(a.signal);
    } catch (e) {
      if (alive.current) {
        toast(
          e instanceof Error && e.name === "AbortError"
            ? "已停止，已保存的内容保留"
            : e instanceof Error
              ? e.message
              : "操作失败，请重试"
        );
      }
    } finally {
      busyRef.current = false;
      abort.current = null;
      if (alive.current) setBusy("");
    }
  }

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      abort.current?.abort();
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  // Consume chapter jump intents dispatched from Chat snapshot cards
  useEffect(() => {
    const consume = () => {
      try {
        const raw = sessionStorage.getItem(NOVEL_SNAPSHOT_NAV_KEY);
        if (!raw) return;
        sessionStorage.removeItem(NOVEL_SNAPSHOT_NAV_KEY);
        const target = JSON.parse(raw) as { bookId?: string; chapterId?: string };
        if (!target.bookId || !target.chapterId) return;
        const source = loadNovel().books.find((b) => b.id === target.bookId);
        if (!source?.chapters.some((c) => c.id === target.chapterId)) {
          toast("原章节已删除，已分享的快照仍可查看");
          return;
        }
        setCommentZone(undefined);
        setBookId(source.id);
        setChapterId(target.chapterId);
        setReadingLanguage("简中");
        setSheet(null);
        setPage("reader");
      } catch {
        // ignore
      }
    };
    consume();
    window.addEventListener(NOVEL_SNAPSHOT_NAV_EVENT, consume);
    return () => window.removeEventListener(NOVEL_SNAPSHOT_NAV_EVENT, consume);
  }, []);

  useEffect(() => {
    if (sheet !== "chapterEdit" || !chapterDraft) return;
    const t = setTimeout(
      () =>
        update((v) => ({
          ...v,
          drafts: { ...v.drafts, active: JSON.stringify({ type: "chapter", value: chapterDraft, bookId }) },
        })),
      180
    );
    return () => clearTimeout(t);
  }, [sheet, chapterDraft, bookId]);

  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "Escape") closeSheet();
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  });

  const rangeInvalid = (x: NovelSpec) =>
    !Number.isFinite(x.min) ||
    !Number.isFinite(x.max) ||
    x.min < 100 ||
    x.max < x.min ||
    x.max > 20000 ||
    !Number.isFinite(x.totalMin) ||
    !Number.isFinite(x.totalMax) ||
    x.totalMin < 1 ||
    x.totalMax < x.totalMin;

  function resumeDraft() {
    try {
      const d = JSON.parse(s.drafts.active || "null");
      if (d?.type === "chapter" && s.books.some((b) => b.id === d.bookId) && d.value) {
        setBookId(d.bookId);
        setChapterDraft(d.value);
        setSheet("chapterEdit");
      } else if (d?.type === "book" && d.value) {
        setBookDraft(d.value);
        setSheet("bookEdit");
      } else {
        toast("这份草稿无法打开，已保存作品仍保留");
      }
    } catch {
      toast("这份草稿无法打开，已保存作品仍保留");
    }
  }
  function draftBook() {
    setBookDraft(newNovelBook(s));
    setSheet("bookEdit");
  }
  function editBook() {
    if (book) {
      setBookDraft(structuredClone(book));
      setSheet("bookEdit");
    }
  }
  function editChapter() {
    if (currentChapter) {
      setChapterDraft(structuredClone(currentChapter));
      setSheet("chapterEdit");
    }
  }
  function appendChapter() {
    if (!book) return;
    setChapterDraft({
      id: novelId(),
      title: `第${book.chapters.length + 1}章`,
      text: "",
      comments: [],
      published: false,
      at: Date.now(),
    });
    setSheet("chapterEdit");
  }
  function ask(title: string, body: string, fn: () => void) {
    setConfirm({ title, body, run: fn });
    setSheet("confirm");
  }
  function saveBookDraft() {
    if (!bookDraft) return;
    if (!bookDraft.title.trim()) {
      toast("先填写书名");
      return;
    }
    if (rangeInvalid(bookDraft.spec)) {
      toast("检查章节与全书字数范围，章节支持 100—20,000");
      return;
    }
    const b: NovelBook = {
      ...bookDraft,
      styleSnapshot:
        bookDraft.styleSnapshot?.id === bookDraft.spec.styleIds[0]
          ? bookDraft.styleSnapshot
          : (() => {
              const st = styles.find((x) => x.id === bookDraft.spec.styleIds[0]);
              return st
                ? {
                    ...st,
                    content: [
                      st.content,
                      ...books
                        .filter((w) => st.worldBookIds?.includes(w.id))
                        .flatMap((w) => w.entries.filter((e) => !e.disable).map((e) => e.content)),
                    ].join("\n\n"),
                    worldBookIds: [],
                  }
                : undefined;
            })(),
      spec: {
        ...bookDraft.spec,
        tags: bookDraft.spec.people.length >= 4 ? [...new Set([...bookDraft.spec.tags, "群像"])] : bookDraft.spec.tags,
      },
      updatedAt: Date.now(),
    };
    const existed = s.books.some((x) => x.id === b.id);
    update((v) => ({
      ...v,
      books: existed ? v.books.map((x) => (x.id === b.id ? b : x)) : [...v.books, b],
      drafts: { ...v.drafts, active: "" },
    }));
    setBookId(b.id);
    setPage("book");
    if (!existed) {
      setChapterDraft({ id: novelId(), title: "第一章", text: "", comments: [], published: false, at: Date.now() });
      setSheet("chapterEdit");
      toast("作品已创建，可以直接输入正文");
    } else {
      setSheet(null);
      toast("作品已保存");
    }
  }
  function saveChapterDraft() {
    if (!book || !chapterDraft) return;
    if (!chapterDraft.title.trim() || !chapterDraft.text.trim()) {
      toast("填写章节标题和正文");
      return;
    }
    const old = book.chapters.find((c) => c.id === chapterDraft.id);
    const c: NovelChapter = {
      ...chapterDraft,
      translations: old && old.text !== chapterDraft.text ? {} : chapterDraft.translations,
      zh: old && old.text !== chapterDraft.text && old.zh === chapterDraft.zh ? "" : chapterDraft.zh,
      previous:
        old && (old.title !== chapterDraft.title || old.text !== chapterDraft.text)
          ? old.previous || { title: old.title, text: old.text, zh: old.zh }
          : old?.previous,
    };
    patchBook(book.id, (b) => ({
      ...b,
      contextDirty: true,
      summary: "",
      state: "",
      threads: "",
      chapters: old ? b.chapters.map((x) => (x.id === c.id ? c : x)) : [...b.chapters, c],
    }));
    update((v) => ({ ...v, drafts: { ...v.drafts, active: "" } }));
    setChapterId(c.id);
    setPage("reader");
    setSheet(null);
    toast("章节已保存，作者署名保持不变");
  }
  function pickAuthorAvatar(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast("请选择图片");
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      toast("头像请选择 3MB 以内图片");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (alive.current) update((v) => ({ ...v, avatar: String(reader.result) }));
    };
    reader.onerror = () => toast("图片读取失败，请重试");
    reader.readAsDataURL(file);
  }
  async function uploadCover(file: File | undefined) {
    if (!file || !bookDraft) return;
    const b = bookDraft;
    await run("处理封面", async () => {
      if (!file.type.startsWith("image/")) throw new Error("请选择图片");
      if (file.size > 15 * 1024 * 1024) throw new Error("图片请控制在 15MB 以内");
      const image = await createImageBitmap(file);
      try {
        const scale = Math.min(1, 1000 / image.width, 1400 / image.height);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("无法处理图片");
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        setBookDraft({ ...b, cover: canvas.toDataURL("image/jpeg", 0.85) });
      } finally {
        image.close();
      }
    });
  }
  function commitTag() {
    if (!tagGroup) return;
    const tag = newTag.trim();
    if (!tag) {
      toast("先输入标签名称");
      return;
    }
    if ([...(NOVEL_TAGS[tagGroup] || []), ...(s.tagGroups[tagGroup] || [])].includes(tag)) {
      toast("这个分类里已经有此标签");
      return;
    }
    try {
      update((v) => ({ ...v, tagGroups: addNovelTagGroup(v.tagGroups, tagGroup, tag) }));
      setTagGroup(null);
      setNewTag("");
    } catch (e) {
      toast(e instanceof Error ? e.message : "添加失败");
    }
  }
  function generateOpen(mode: typeof genMode, withCharacters = false) {
    setGenMode(mode);
    setCastMode(withCharacters);
    setCount(mode === "mine" ? 1 : 2);
    if (mode === "hot") setZoneId("");
    setDirection("");
    if (mode === "zone" || mode === "posts") {
      setSpec({
        ...structuredClone(zone?.spec || defaultNovelSpec()),
        styleIds: s.defaultStyleIds,
        min: s.defaultRange[0],
        max: s.defaultRange[1],
      });
    } else if (mode === "mine") {
      setSpec({ ...defaultNovelSpec(), styleIds: s.defaultStyleIds, min: s.defaultRange[0], max: s.defaultRange[1] });
    } else {
      setSpec((v) => ({ ...v, people: [], supportingPeople: [], relations: [], relationNotes: "", referenceRelations: false }));
    }
    setSheet("generate");
  }
  async function generateBatch() {
    if (rangeInvalid(spec)) {
      toast("请检查字数范围");
      return;
    }
    if (genMode === "hot" && castMode && !spec.people.length) {
      toast("先选择至少一位主角");
      return;
    }
    const mode = genMode;
    const zoneTarget = zoneId;
    const copies = mode === "mine" ? 1 : Math.max(1, count);
    const frozen: NovelSpec = {
      ...structuredClone(spec),
      people: mode === "hot" && !castMode ? [] : spec.people,
      supportingPeople: mode === "hot" && !castMode ? [] : spec.supportingPeople,
      relations: mode === "hot" && !castMode ? [] : spec.relations,
      referenceRelations: mode === "hot" && castMode ? spec.referenceRelations : mode === "hot" ? false : spec.referenceRelations,
      requirements: [spec.requirements, direction].filter(Boolean).join("\n"),
    };
    await run("正在生成，完成一本保存一本", async (signal) => {
      if (mode === "posts") {
        const rows = await generateNovelPosts(zoneTarget, frozen, stateRef.current, copies, signal);
        if (!rows.length) throw new Error("本批未生成有效帖文，原内容已保留");
        update((v) => ({ ...v, posts: [...v.posts, ...rows] }));
        setSheet(null);
        setZoneTab("posts");
        toast(`已新增 ${rows.length} 条帖文`);
        return;
      }
      const styleIds = frozen.styleIds.length ? frozen.styleIds : stateRef.current.defaultStyleIds;
      const chosenStyles = Array.from({ length: copies }, (_, i) =>
        styleIds.length ? styleIds[i % styleIds.length] : NOVEL_STYLES[Math.floor(Math.random() * NOVEL_STYLES.length)].id
      );
      const created = await generateNovelBooks(
        frozen,
        chosenStyles,
        stateRef.current,
        mode === "mine",
        mode === "zone" ? zoneTarget : mode === "hot" && zoneTarget ? zoneTarget : undefined,
        signal
      );
      update((v) => ({ ...v, books: [...v.books, ...created] }));
      if (mode === "mine") {
        setBookId(created[0].id);
        setFrom("shelf");
        setPage("book");
      }
      setSheet(null);
      if (mode === "zone") setZoneTab("novels");
      if (mode === "hot") setPage("hot");
      toast(`本次新增 ${created.length} 本${created.length < copies ? `，低于目标 ${copies} 本` : ""}`);
    });
  }
  async function nextChapter() {
    if (!book) return;
    const b = structuredClone(book);
    const d = direction;
    await run("整理前文并续写", async (signal) => {
      const result = await generateNovelChapter(b, stateRef.current, d, signal);
      if (!alive.current) return;
      setPreview(result);
      setSheet("preview");
    });
  }
  function acceptPreview() {
    if (!book || !preview) return;
    const p = preview;
    if (p.rewrite && currentChapter) {
      patchBook(book.id, (b) => ({
        ...b,
        summary: "",
        state: "",
        threads: "",
        contextDirty: true,
        chapters: b.chapters.map((c) =>
          c.id === currentChapter.id
            ? { ...p.chapter, id: c.id, published: c.published, comments: c.comments, translations: {}, previous: { title: c.title, text: c.text, zh: c.zh } }
            : c
        ),
      }));
    } else {
      patchBook(book.id, (b) => ({
        ...b,
        summary: p.summary || "",
        state: p.state || "",
        threads: p.threads || "",
        contextDirty: !p.summary,
        finished: p.finished || b.finished,
        chapters: [...b.chapters, { ...p.chapter, published: !b.mine }],
      }));
      setChapterId(p.chapter.id);
    }
    setPreview(null);
    setSheet(null);
    setPage("reader");
    toast("章节已保存");
    if (!p.rewrite && !book.mine) {
      const id = p.chapter.id;
      const accepted = { ...book, chapters: [...book.chapters, { ...p.chapter, published: true }] };
      void run("生成首批读者评论", async (signal) => {
        try {
          patchBook(book.id, (b) => ({
            ...b,
            chapters: b.chapters.map((c) => (c.id === id ? { ...c, commentsInitialized: true } : c)),
          }));
          const batch = await generateNovelChapterCommentBatch(accepted, [id], signal);
          const rows = batch.get(id) || [];
          patchBook(book.id, (b) => ({
            ...b,
            chapters: b.chapters.map((c) => (c.id === id ? { ...c, comments: [...c.comments, ...rows] } : c)),
          }));
        } catch {
          toast("章节已保存，评论暂未生成，可稍后补充");
        }
      });
    }
  }
  async function translateFields(id: string, texts: string[], patch: (zh: string[]) => void) {
    if (translated[id]) {
      setTranslated((v) => ({ ...v, [id]: false }));
      return;
    }
    await run("翻译中", async (signal) => {
      const result = await translateNovel(texts, signal);
      patch(result);
      setTranslated((v) => ({ ...v, [id]: true }));
    });
  }
  async function selectReadingLanguage(language: string) {
    if (!book || !currentChapter) return;
    if (language === "简中") {
      setReadingLanguage(language);
      return;
    }
    const chapter = currentChapter;
    if (chapter.translations?.[language]) {
      setReadingLanguage(language);
      return;
    }
    await run("翻译章节中", async (signal) => {
      const [title, text] = await translateNovelTo([chapter.title, chapter.text], language, signal);
      patchBook(book.id, (b) => ({
        ...b,
        chapters: b.chapters.map((c) =>
          c.id === chapter.id ? { ...c, translations: { ...c.translations, [language]: { title, text } } } : c
        ),
      }));
      setReadingLanguage(language);
    });
  }
  function translateChapter() {
    if (!book || !currentChapter) return;
    const b = book;
    const c = currentChapter;
    if (c.zh) {
      setTranslated((v) => ({ ...v, [c.id]: !v[c.id] }));
      return;
    }
    void translateFields(c.id, [c.title, c.text], (zh) =>
      patchBook(b.id, (x) => ({
        ...x,
        chapters: x.chapters.map((k) => (k.id === c.id ? { ...k, titleZh: zh[0], zh: zh[1] } : k)),
      }))
    );
  }
  function saveStyle() {
    if (!styleDraft.name.trim() || (!styleDraft.content.trim() && !styleDraft.worldBookIds.length)) {
      toast("填写文风名称和参考内容");
      return;
    }
    const d = { ...styleDraft, id: styleDraft.id || novelId() };
    update((v) => ({
      ...v,
      styles: v.styles.some((x) => x.id === d.id) ? v.styles.map((x) => (x.id === d.id ? d : x)) : [...v.styles, d],
    }));
    setSheet(null);
    toast("文风已保存");
  }
  async function importStyle(file: File | undefined) {
    if (!file) return;
    await run("读取文风文件", async () => {
      const dataUrl = await fileToDataUrl(file);
      const a = await extractReadableFileText(file.name, file.type || "text/plain", dataUrl);
      if (!a?.text.trim()) throw new Error("文件中没有可用文字");
      setStyleDraft((v) => ({
        ...v,
        name: v.name || file.name.replace(/\.[^.]+$/, ""),
        content: v.content ? [v.content, a.text].join("\n\n") : a.text,
      }));
    });
  }
  function saveZone() {
    if (!zoneName.trim()) {
      toast("先填写专区名称");
      return;
    }
    const id = zoneId && s.zones.some((z) => z.id === zoneId) ? zoneId : novelId();
    if (zoneLanguage?.mode === "selected" && !zoneLanguage.languages.length) {
      toast("至少选择一种专区语言");
      return;
    }
    const z: NovelZone = { id, name: zoneName.trim(), spec: structuredClone(spec), language: zoneLanguage };
    update((v) => ({
      ...v,
      zones: v.zones.some((x) => x.id === id) ? v.zones.map((x) => (x.id === id ? z : x)) : [...v.zones, z],
    }));
    setZoneId(id);
    setSheet(null);
    setPage("zoneDetail");
  }
  function makeZone() {
    setZoneLanguage(undefined);
    setZoneId("");
    setSpec(defaultNovelSpec());
    setZoneName("");
    setSheet("zoneEdit");
  }
  function publish(all = false) {
    if (!book) return;
    const target = { ...book, chapters: book.chapters.map((c) => (all || c.id === chapterId ? { ...c, published: true } : c)) };
    const fresh = target.chapters.filter(
      (c) => c.published && !book.chapters.find((old) => old.id === c.id)?.published && !c.comments.length
    );
    patchBook(book.id, () => target);
    setSheet(null);
    toast(target.chapters.length ? "已发布" : "先写一章再发布");
    if (fresh.length) {
      void run("生成首批读者评论", async (signal) => {
        try {
          patchBook(target.id, (b) => ({
            ...b,
            chapters: b.chapters.map((c) => (fresh.some((f) => f.id === c.id) ? { ...c, commentsInitialized: true } : c)),
          }));
          const batch = await generateNovelChapterCommentBatch(target, fresh.map((c) => c.id), signal);
          patchBook(target.id, (b) => ({
            ...b,
            chapters: b.chapters.map((chapter) => ({ ...chapter, comments: [...chapter.comments, ...(batch.get(chapter.id) || [])] })),
          }));
        } catch {
          toast("章节已发布，评论暂未生成，可稍后补充");
        }
      });
    }
  }
  function sendComment(review = false) {
    if (!book || !commentText.trim()) return;
    const c: NovelComment = {
      id: novelId(),
      author: s.pen,
      own: true,
      text: commentText.trim(),
      rating: review ? rating : undefined,
      at: Date.now(),
    };
    patchBook(book.id, (b) => ({
      ...b,
      reviews: review ? [...b.reviews, c] : b.reviews,
      chapters: review ? b.chapters : b.chapters.map((k) => (k.id === chapterId ? { ...k, comments: [...k.comments, c] } : k)),
    }));
    setCommentText("");
  }
  async function fetchPostReplies() {
    if (!post) return;
    const id = post.id;
    await run("生成追加回复", async (signal) => {
      const rows = await generateNovelPostReplies(post, stateRef.current, signal);
      update((v) => ({ ...v, posts: v.posts.map((p) => (p.id === id ? { ...p, comments: [...p.comments, ...rows] } : p)) }));
    });
  }
  async function fetchComments(review = false) {
    if (!book) return;
    const target = book.id;
    const cid = chapterId;
    await run("生成读者互动", async (signal) => {
      patchBook(target, (b) => ({
        ...b,
        reviewsInitialized: review ? true : b.reviewsInitialized,
        chapters: review ? b.chapters : b.chapters.map((c) => (c.id === cid ? { ...c, commentsInitialized: true } : c)),
      }));
      const rows = await generateNovelComments(book, review ? undefined : cid, 5, stateRef.current, signal, commentZone);
      patchBook(target, (b) => ({
        ...b,
        reviews: review ? [...b.reviews, ...rows] : b.reviews,
        chapters: review ? b.chapters : b.chapters.map((c) => (c.id === cid ? { ...c, comments: [...c.comments, ...rows] } : c)),
      }));
    });
  }
  function matches(b: NovelBook) {
    const tags = spec.tags;
    const allowed = includeAny ? tags.some((t) => b.spec.tags.includes(t)) : tags.every((t) => b.spec.tags.includes(t));
    return (
      (!tags.length || allowed) &&
      !spec.exclude.some((t) => b.spec.tags.includes(t)) &&
      (!spec.people.length || spec.people.every((id) => b.spec.people.includes(id)))
    );
  }

  const IconButton = ({ label, children, onClick }: { label: string; children: ReactNode; onClick: () => void }) => (
    <button type="button" className="nn-icon" aria-label={label} onClick={onClick}>
      {children}
    </button>
  );
  const bookRating = (b: NovelBook) => {
    const rows = [...b.reviews, ...b.chapters.filter((c) => c.published).flatMap((c) => c.comments)].filter((c) => c.rating);
    return rows.length ? rows.reduce((sum, c) => sum + (c.rating || 0), 0) / rows.length : null;
  };
  const Button = ({ children, onClick, primary = false, disabled = false }: { children: ReactNode; onClick: () => void; primary?: boolean; disabled?: boolean }) => (
    <button type="button" disabled={disabled || !!busy} className={"nn-btn" + (primary ? " primary" : "")} onClick={onClick}>
      {children}
    </button>
  );
  const Title = ({ children, action }: { children: ReactNode; action?: ReactNode }) => (
    <div className="nn-row nn-section">
      <h3>{children}</h3>
      {action}
    </div>
  );
  const Empty = ({ children }: { children: ReactNode }) => (
    <div className="nn-empty">
      <BookOpen size={30} />
      <p>{children}</p>
    </div>
  );
  const Pills = ({ values, selected, onChange }: { values: string[]; selected: string[]; onChange: (v: string[]) => void }) => (
    <div className="nn-chips">
      {values.map((t) => (
        <button type="button" key={t} className={"nn-pill" + (selected.includes(t) ? " on" : "")} onClick={() => onChange(toggle(selected, t))}>
          {t}
        </button>
      ))}
    </div>
  );
  const styleLabel = (b: NovelBook) => b.styleSnapshot?.name || styles.find((x) => x.id === b.spec.styleIds[0])?.name || "自由叙述";
  const charName = (id: string) => (id === "user" ? "我" : characters.find((c) => c.id === id)?.name || "已移除人物");
  const Cover = ({ b }: { b: NovelBook }) => (
    <div className={"nn-cover c" + (b.title.length % 4)}>
      {b.cover ? <img src={b.cover} alt={`${b.title}封面`} /> : (<><span>{b.title || "未命名"}</span><small>{b.author} / 著</small></>)}
    </div>
  );
  const Tags = ({ tags }: { tags: string[] }) => (
    <div className="nn-tags">{tags.map((t) => <span key={t}>{t}</span>)}</div>
  );
  const BookRow = ({ b }: { b: NovelBook }) => (
    <button type="button" className="nn-bookrow" onClick={() => openBook(b)}>
      <Cover b={b} />
      <div>
        <h3>{translated[b.id] ? b.titleZh || b.title : b.title}</h3>
        <small>{b.author} · {styleLabel(b)}</small>
        <p>{translated[b.id] ? b.descriptionZh || b.description : b.description}</p>
        <Tags tags={b.spec.tags.slice(0, 4)} />
        <small>{b.chapters.length} 章 · {b.finished ? "已完结" : b.chapters.some((c) => c.published) ? "连载中" : "草稿"}</small>
      </div>
    </button>
  );
  const People = ({ ids, onChange, includeUser = true }: { ids: string[]; onChange: (v: string[]) => void; includeUser?: boolean }) => (
    <div className="nn-people">
      {[...(includeUser ? [{ id: "user", name: "我", avatar: s.avatar || null }] : []), ...characters].map((c) => (
        <button type="button" className={"nn-person" + (ids.includes(c.id) ? " selected" : "")} key={c.id} onClick={() => onChange(toggle(ids, c.id))}>
          <span className="nn-avatar">{c.avatar ? <img src={c.avatar} alt="" /> : c.name.slice(0, 1)}</span>
          <span>{c.name}</span>
        </button>
      ))}
    </div>
  );

  function specEditor(value: NovelSpec, change: (v: NovelSpec) => void, multiStyle: boolean, includePeople = true) {
    return (
      <>
        {includePeople && (
          <>
            <div className="nn-field">
              <label>主角 · 四人及以上自动标记群像</label>
              <People
                ids={value.people}
                onChange={(people) =>
                  change({
                    ...value,
                    people,
                    tags: people.length >= 4 ? [...new Set([...value.tags, "群像"])] : value.tags,
                  })
                }
              />
            </div>
            <label className="nn-toggle">
              <span>参考角色页已有关系</span>
              <button
                type="button"
                role="switch"
                aria-checked={value.referenceRelations}
                className={"nn-switch" + (value.referenceRelations ? " on" : "")}
                onClick={() => change({ ...value, referenceRelations: !value.referenceRelations })}
              >
                <b />
              </button>
            </label>
            <details>
              <summary>人物对的关系</summary>
              {value.relations.map((r, i) => (
                <div className="nn-row nn-relation" key={i}>
                  <span>{charName(r.from)} × {charName(r.to)} · {r.kind}</span>
                  <button type="button" onClick={() => change({ ...value, relations: value.relations.filter((_, j) => i !== j) })} aria-label="移除关系"><X size={15} /></button>
                </div>
              ))}
              <div className="nn-split">
                <select aria-label="关系第一人" value={relationFrom} onChange={(e) => setRelationFrom(e.target.value)}>
                  <option value="">选择人物</option>
                  {value.people.map((id) => <option key={id} value={id}>{charName(id)}</option>)}
                </select>
                <select aria-label="关系第二人" value={relationTo} onChange={(e) => setRelationTo(e.target.value)}>
                  <option value="">选择人物</option>
                  {value.people.map((id) => <option key={id} value={id}>{charName(id)}</option>)}
                </select>
              </div>
              <div className="nn-row" style={{ marginTop: 10 }}>
                <input aria-label="关系类型" value={relationKind} onChange={(e) => setRelationKind(e.target.value)} placeholder="爱情 / 友情 / 自定义" />
                <button type="button" className="nn-pill" onClick={() => { if (!relationFrom || !relationTo || relationFrom === relationTo || !relationKind.trim()) { toast("选择两个不同人物并填写关系"); return; } change({ ...value, relations: [...value.relations, { from: relationFrom, to: relationTo, kind: relationKind.trim() }] }); }}>添加关系</button>
              </div>
            </details>
            <div className="nn-field">
              <label>配角 · 可不选</label>
              <People ids={value.supportingPeople || []} includeUser={false} onChange={(ids) => change({ ...value, supportingPeople: ids.filter((id) => !value.people.includes(id)) })} />
            </div>
            <div className="nn-field">
              <label>人物关系 · 可自由描述</label>
              <textarea value={value.relationNotes || ""} onChange={(e) => change({ ...value, relationNotes: e.target.value })} placeholder="例如 A 和 B 相互喜欢，C 和 D 是副 CP；其他人是朋友或路人" />
            </div>
          </>
        )}
        <details>
          <summary>题材、世界设定与结局标签</summary>
          {Object.entries(NOVEL_TAGS).map(([group, builtins]) => (
            <details key={group}>
              <summary>{group}</summary>
              <div className="nn-chips">
                {[...new Set([...builtins, ...(s.tagGroups[group] || [])])].map((tag) => (
                  <span key={tag} className={"nn-tagoption" + (value.tags.includes(tag) ? " on" : "")}>
                    <button type="button" className="nn-tagpick" onClick={() => change({ ...value, tags: toggle(value.tags, tag) })}>{tag}</button>
                    {!builtins.includes(tag) && (
                      <button type="button" className="nn-tagremove" aria-label={`删除${group}标签：${tag}`} title="删除自定义标签" onClick={() => { update((v) => ({ ...v, tagGroups: removeNovelTagGroup(v.tagGroups, group, tag) })); if (!Object.entries(NOVEL_TAGS).some(([g, ts]) => g !== group && (ts.includes(tag) || s.tagGroups[g]?.includes(tag)))) change({ ...value, tags: value.tags.filter((t) => t !== tag) }); }}><Minus size={12} /></button>
                    )}
                  </span>
                ))}
                <button type="button" className="nn-pill nn-tagadd" aria-label={`添加${group}标签`} onClick={() => { setNewTag(""); setTagGroup(group); }}><Plus size={16} /></button>
              </div>
            </details>
          ))}
          <Tags tags={value.tags} />
        </details>
        <div className="nn-field">
          <label>文风{multiStyle ? " · 可多选，每本分配一种" : ""}</label>
          <div className="nn-chips">
            {styles.map((st) => (
              <button type="button" key={st.id} className={"nn-pill" + (value.styleIds.includes(st.id) ? " on" : "")} onClick={() => change({ ...value, styleIds: multiStyle ? toggle(value.styleIds, st.id) : [st.id] })}>{st.name}</button>
            ))}
          </div>
          <p className="nn-tip">未选择时{multiStyle ? "按不同作者分配内置文风" : "由生成器选择一种"}。自定义文风在主页设置中添加。</p>
        </div>
        <details>
          <summary>世界观、视角与基调</summary>
          <div className="nn-field">
            <label>本书世界观 · 优先于手机背景</label>
            <textarea value={value.world} onChange={(e) => change({ ...value, world: e.target.value })} placeholder="不填则参考标签和小手机世界背景" />
          </div>
          <div className="nn-split">
            <div className="nn-field"><label>叙事视角 / 谁的视角</label><input value={value.perspective} onChange={(e) => change({ ...value, perspective: e.target.value })} /></div>
            <div className="nn-field"><label>情感基调</label><input value={value.tone} onChange={(e) => change({ ...value, tone: e.target.value })} placeholder="可自定义" /></div>
          </div>
        </details>
        <details>
          <summary>作品长度与章节字数</summary>
          <div className="nn-field"><label>作品长度</label><Pills values={["一篇完结", "短篇", "中篇", "长篇"]} selected={[value.length]} onChange={(v) => change({ ...value, length: v.at(-1) || "短篇" })} /></div>
          <div className="nn-field">
            <label>{value.length === "一篇完结" ? "整篇" : "每章"}字数范围</label>
            <div className="nn-split">
              <input type="number" aria-label="最少字数" value={value.min} onChange={(e) => change({ ...value, min: Number(e.target.value) })} />
              <input type="number" aria-label="最多字数" value={value.max} onChange={(e) => change({ ...value, max: Number(e.target.value) })} />
            </div>
            <div className="nn-chips" style={{ marginTop: 10 }}>
              {[[1000, 2000], [2000, 3500], [3500, 5000]].map((r) => (
                <button type="button" key={r[0]} className="nn-pill" onClick={() => change({ ...value, min: r[0], max: r[1] })}>{r[0]}—{r[1]}</button>
              ))}
            </div>
          </div>
          {value.length !== "一篇完结" && (
            <div className="nn-field"><label>全书预计总字数</label><div className="nn-split"><input type="number" aria-label="全书最少字数" value={value.totalMin} onChange={(e) => change({ ...value, totalMin: Number(e.target.value) })} /><input type="number" aria-label="全书最多字数" value={value.totalMax} onChange={(e) => change({ ...value, totalMax: Number(e.target.value) })} /></div></div>
          )}
        </details>
        <div className="nn-field"><label>故事大纲 · 可选</label><textarea value={value.outlineHint || ""} onChange={(e) => change({ ...value, outlineHint: e.target.value })} placeholder="留空让作者自行构思；填写后按你的大纲写第一章" /></div>
        <div className="nn-field"><label>补充要求 · 可选</label><textarea value={value.requirements} onChange={(e) => change({ ...value, requirements: e.target.value })} placeholder="例如：这一章不要和好，少写内心独白。" /></div>
      </>
    );
  }

  const Back = ({ title, to }: { title: string; to: Page }) => (
    <div className="nn-heading"><IconButton label="返回" onClick={() => navigate(to)}><ChevronLeft /></IconButton><h2>{title}</h2></div>
  );
  const PostRow = ({ p }: { p: NovelPost }) => (
    <article className="nn-post">
      <div className="nn-row">
        <div className="nn-row"><span className="nn-avatar"><img src={NOVEL_NPC_AVATAR} alt="" /></span><div><strong>{p.author}</strong><small>{new Date(p.at).toLocaleDateString()}</small></div></div>
        <button type="button" className="nn-pill" onClick={() => { if (p.zh) { setTranslated((v) => ({ ...v, [p.id]: !v[p.id] })); return; } void translateFields(p.id, [p.text], (zh) => update((v) => ({ ...v, posts: v.posts.map((x) => (x.id === p.id ? { ...x, zh: zh[0] } : x)) }))); }}>{translated[p.id] ? "原文" : "翻译"}</button>
      </div>
      <p>{translated[p.id] && s.postTranslationView === "replace" ? p.zh || p.text : p.text}</p>
      {translated[p.id] && s.postTranslationView !== "replace" && p.zh && <p className="nn-tip">译文：{p.zh}</p>}
      <div className="nn-postfoot">
        <button type="button" onClick={() => update((v) => ({ ...v, posts: v.posts.map((x) => (x.id === p.id ? { ...x, liked: !x.liked } : x)) }))}><Heart size={16} fill={p.liked ? "currentColor" : "none"} />{p.liked ? "已喜欢" : "喜欢"}</button>
        <button type="button" onClick={() => { setPostId(p.id); setSheet("post"); }}><MessageCircle size={16} />{p.comments.length}</button>
        <button type="button" onClick={() => update((v) => ({ ...v, posts: v.posts.map((x) => (x.id === p.id ? { ...x, saved: !x.saved } : x)) }))}><Bookmark size={16} fill={p.saved ? "currentColor" : "none"} />{p.saved ? "已收藏" : "收藏"}</button>
      </div>
    </article>
  );
  function commentRows(rows: NovelComment[], patch: (id: string, zh: string) => void) {
    return rows.map((c) => (
      <div className="nn-comment" key={c.id}>
        <div className="nn-row">
          <div className="nn-commentauthor"><span className="nn-avatar small">{c.own && !s.avatar ? s.pen.slice(0, 1) : <img src={c.own ? s.avatar : NOVEL_NPC_AVATAR} alt="" />}</span><small>{c.author}{c.rating ? " · " + "★".repeat(c.rating) : ""}</small></div>
          <button type="button" className="nn-textbtn" onClick={() => { if (c.zh) { setTranslated((v) => ({ ...v, [c.id]: !v[c.id] })); return; } void translateFields(c.id, [c.text], (zh) => patch(c.id, zh[0])); }}>{translated[c.id] ? "原文" : "翻译"}</button>
        </div>
        <p>{translated[c.id] ? c.zh || c.text : c.text}</p>
      </div>
    ));
  }
  function patchComment(id: string, zh: string) {
    if (!book) return;
    patchBook(book.id, (b) => ({ ...b, reviews: b.reviews.map((c) => (c.id === id ? { ...c, zh } : c)), chapters: b.chapters.map((c) => ({ ...c, comments: c.comments.map((x) => (x.id === id ? { ...x, zh } : x)) })) }));
  }
  const screenTitle = page === "shelf" ? "书架" : page === "hot" ? "热门" : page === "zone" ? "专区" : page === "user" ? "主页" : "";
  const panelTitles: Partial<Record<Exclude<Sheet, null>, string>> = {
    bookEdit: bookDraft && s.books.some((b) => b.id === bookDraft.id) ? "作品设置" : "新建小说",
    chapterEdit: "编辑本章", next: "下一章", outline: "故事大纲",
    generate: genMode === "posts" ? "刷新帖文" : genMode === "mine" ? "生成我的小说" : "寻找新的故事",
    filters: "按标签寻找故事", style: "选择文风", styleEdit: styleDraft.id ? "编辑文风" : "添加文风",
    zoneEdit: "专区设置", refresh: genMode === "mine" ? "新建小说" : "刷新专区",
    post: "帖文与回复", share: "分享这一章", reviews: "评分与书评", comments: "本章评论",
    bookMenu: "作品菜单", chapterMenu: "章节菜单", rewrite: "重新生成本章", preview: "本章预览", confirm: confirm?.title || "确认",
  };
  return (
    <div className="nn" data-novelnow="true">
      <input type="file" ref={authorFile} accept="image/*" hidden aria-label="选择作者头像图片" onChange={(e) => { pickAuthorAvatar(e.target.files?.[0]); e.target.value = ""; }} />
      <header className="nn-topbar">
        {screenTitle ? (<div><small className="nn-brand">NovelNow</small><h1>{screenTitle}</h1></div>) : page === "zoneDetail" ? (<Back title={zone?.name || "专区"} to="zone" />) : page === "book" ? (<Back title="作品" to={from} />) : page === "reader" ? (<Back title={book?.title || "章节"} to="book" />) : (<Back title={page === "settings" ? "设置" : page === "styles" ? "文风管理" : "收藏的帖文"} to="user" />)}
        <div className="nn-row">
          {page === "hot" && <IconButton label="刷新原创" onClick={() => generateOpen("hot")}><RefreshCw /></IconButton>}
          {page === "zone" && <IconButton label="新建专区" onClick={makeZone}><Plus /></IconButton>}
          {page === "zoneDetail" && <IconButton label="专区设置" onClick={() => { if (zone) { setSpec(structuredClone(zone.spec)); setZoneName(zone.name); setZoneLanguage(zone.language); setSheet("zoneEdit"); } }}><Settings /></IconButton>}
          {page === "user" && <IconButton label="设置" onClick={() => navigate("settings")}><Settings /></IconButton>}
          {page === "styles" && <IconButton label="添加文风" onClick={() => { setStyleDraft({ id: "", name: "", content: "", worldBookIds: [] }); setSheet("styleEdit"); }}><Plus /></IconButton>}
          {page === "book" && <IconButton label="作品菜单" onClick={() => setSheet("bookMenu")}><MoreHorizontal /></IconButton>}
          {page === "reader" && <IconButton label="章节菜单" onClick={() => setSheet("chapterMenu")}><MoreHorizontal /></IconButton>}
          <IconButton label="退出 NovelNow" onClick={onClose}><X size={18} /></IconButton>
        </div>
      </header>
      <main className="nn-main" ref={view}>
        {page === "shelf" && (
          <>
            {s.drafts.active && <button type="button" className="nn-draftresume" onClick={resumeDraft}><PenLine size={15} /><span>继续未完成草稿</span><ChevronRight size={15} /></button>}
            <div className="nn-tabs">
              <button type="button" className={shelf === "mine" ? "active" : ""} onClick={() => setShelf("mine")}>我的原创</button>
              <button type="button" className={shelf === "saved" ? "active" : ""} onClick={() => setShelf("saved")}>我的收藏</button>
            </div>
            {shelf === "mine" && s.books.some((b) => b.mine) && (
              <div className="nn-card soft"><small>最近创作</small><h3 style={{ margin: "10px 0" }}>{sortedNovelBooks(s.books.filter((b) => b.mine))[0].title}</h3><div className="nn-row"><small>手动更新，也可以继续生成</small><button type="button" className="nn-pill outline" onClick={() => openBook(sortedNovelBooks(s.books.filter((b) => b.mine))[0])}>继续创作 →</button></div></div>
            )}
            <Title>{shelf === "mine" ? "我的故事" : "收藏的故事"} <small>{s.books.filter((b) => (shelf === "mine" ? b.mine : b.saved)).length}</small></Title>
            <div className="nn-bookgrid">
              {sortedNovelBooks(s.books.filter((b) => (shelf === "mine" ? b.mine : b.saved))).map((b) => (
                <button type="button" key={b.id} className="nn-booktile" onClick={() => openBook(b)}><Cover b={b} /><h3>{b.title}</h3><small>{b.author} · {b.chapters.length}章</small></button>
              ))}
            </div>
            {!s.books.some((b) => (shelf === "mine" ? b.mine : b.saved)) && <Empty>{shelf === "mine" ? "写下你的第一个故事。" : "在热门和专区收藏喜欢的小说。"}</Empty>}
            {shelf === "mine" && <button type="button" className="nn-addcard" onClick={() => { setGenMode("mine"); setSheet("refresh"); }}><Plus size={18} />新建一本小说</button>}
          </>
        )}
        {page === "hot" && (
          <>
            <div className="nn-search"><button type="button" className="nn-searchbox" onClick={() => generateOpen("hot", true)}>按人物找故事</button></div>
            <div className="nn-row"><button type="button" className="nn-pill" onClick={() => setSheet("style")}>文风 {spec.styleIds.length ? `· ${spec.styleIds.length}` : "不限"}</button><small>原创故事 · 可选偏好</small></div>
            <Title>此刻想读</Title>
            {sortedNovelBooks(s.books.filter((b) => !b.mine)).slice(0, 8).map((b) => <BookRow key={b.id} b={b} />)}
            {!s.books.some((b) => !b.mine) && <Empty>用标签选好方向，生成想读的故事。<br />每本先生成简介与第一章。</Empty>}
          </>
        )}
        {page === "zone" && (
          <>
            <p className="nn-tip">按人物和标签，留一个属于同好的角落。</p>
            {s.zones.map((z) => (
              <button type="button" className="nn-zone" key={z.id} onClick={() => { setZoneId(z.id); setSearchApplied(false); setSpec(structuredClone(z.spec)); navigate("zoneDetail"); }}>
                <div className="nn-row"><span className="nn-symbol">{z.spec.people.length > 1 ? "∞" : "◌"}</span><small>{z.spec.people.length > 1 ? "关系专区" : "主题专区"}</small></div>
                <h2>{z.name}</h2><p>{z.spec.people.map(charName).join(" × ") || "自由主题"}</p><Tags tags={z.spec.tags.slice(0, 6)} />
                <div className="nn-row"><small>小说 · 帖文 · 同好讨论</small><ChevronRight size={18} /></div>
              </button>
            ))}
            {!s.zones.length && <Empty>还没有专区，先创建一个吧。</Empty>}
            <button type="button" className="nn-addcard" onClick={makeZone}><Plus size={18} />建立专区</button>
          </>
        )}
        {page === "zoneDetail" && zone && (
          <>
            <div className="nn-search">
              <button type="button" className="nn-searchbox" onClick={() => setSheet("filters")}>{searchApplied ? [...spec.people.map(charName), ...spec.tags].join(" · ") || "全部内容" : "在这个专区找点什么"}</button>
              <IconButton label="搜索专区" onClick={() => setSheet("filters")}><Search /></IconButton>
              <IconButton label="刷新专区" onClick={() => { setGenMode("zone"); setSheet("refresh"); }}><RefreshCw /></IconButton>
            </div>
            <Tags tags={zone.spec.tags} />
            <div className="nn-tabs">
              <button type="button" className={zoneTab === "novels" ? "active" : ""} onClick={() => setZoneTab("novels")}>小说</button>
              <button type="button" className={zoneTab === "posts" ? "active" : ""} onClick={() => setZoneTab("posts")}>帖文</button>
            </div>
            {zoneTab === "novels" ? (
              <>
                {sortedNovelBooks(s.books.filter((b) => b.zoneIds.includes(zone.id) && b.chapters.some((c) => c.published) && (!searchApplied || matches(b)))).map((b) => <BookRow key={b.id} b={b} />)}
                {!s.books.some((b) => b.zoneIds.includes(zone.id) && b.chapters.some((c) => c.published) && (!searchApplied || matches(b))) && <Empty>{searchApplied ? "没有符合条件的已保存作品。" : "刷新这个专区的第一批小说。"}</Empty>}
              </>
            ) : (
              <>
                {s.posts.filter((p) => p.zoneId === zone.id && (!searchApplied || !spec.tags.length || spec.tags.some((t) => p.text.toLowerCase().includes(t.toLowerCase())))).sort((a, b) => b.at - a.at).map((p) => <PostRow key={p.id} p={p} />)}
                {!s.posts.some((p) => p.zoneId === zone.id) && <Empty>这里还没有帖文。<br />刷新后会附上不同网友的回复。</Empty>}
              </>
            )}
          </>
        )}
        {page === "user" && (
          <>
            <div className="nn-profile">
              <button type="button" className="nn-avatar large nn-avatarpick" aria-label="更换作者头像" onClick={() => authorFile.current?.click()}>{s.avatar ? <img src={s.avatar} alt="作者头像" /> : s.pen.slice(0, 1)}</button>
              <h2>{s.pen}</h2><p>{s.bio || "留一点空白，写自己的故事。"}</p>
              <div className="nn-stats">
                <div><strong>{s.posts.filter((p) => p.author === s.pen && p.liked).length}</strong><small>获赞</small></div>
                <div><strong>{s.books.filter((b) => b.mine).length}</strong><small>作品数</small></div>
                <div><strong>{s.books.filter((b) => b.mine).reduce((n, b) => n + b.chapters.reduce((a, c) => a + novelWordCount(c.text), 0), 0).toLocaleString()}</strong><small>总字数</small></div>
              </div>
            </div>
            <div className="nn-card soft"><small>作品评分</small><h2>{(() => { const scores = s.books.filter((b) => b.mine).map(bookRating).filter((v): v is number => v !== null); return scores.length ? (scores.reduce((sum, v) => sum + v, 0) / scores.length).toFixed(1) : "暂无"; })()} <span className="nn-muted">/ 5</span></h2><p className="nn-tip">每本已发布作品先计算读者评分，再平均为作者评分。</p></div>
            <button type="button" className="nn-menu" onClick={() => navigate("savedPosts")}><Bookmark size={19} />收藏的帖文<ChevronRight /></button>
            <button type="button" className="nn-menu" onClick={() => { const b = s.books.find((x) => x.mine); if (!b) { toast("先创建一本自己的作品"); return; } setBookId(b.id); setSheet("reviews"); }}><MessageCircle size={19} />收到的书评<ChevronRight /></button>
            <button type="button" className="nn-menu" onClick={() => navigate("styles")}><PenLine size={19} />文风管理<ChevronRight /></button>
            <p className="nn-tip" style={{ marginTop: 28 }}>角色不会默认看到这里的作品。<br />只有你主动分享，才会把对应章节交给 TA 阅读。</p>
          </>
        )}
        {page === "savedPosts" && (
          <>
            {s.posts.filter((p) => p.saved).sort((a, b) => b.at - a.at).map((p) => <PostRow key={p.id} p={p} />)}
            {!s.posts.some((p) => p.saved) && <Empty>还没有收藏的帖文。</Empty>}
          </>
        )}
        {page === "settings" && (
          <>
            <Title>作者资料</Title>
            <div className="nn-avatarsettings"><button type="button" className="nn-avatar large nn-avatarpick" aria-label="更换作者头像" onClick={() => authorFile.current?.click()}>{s.avatar ? <img src={s.avatar} alt="作者头像" /> : s.pen.slice(0, 1)}</button><div><h3>作者头像</h3><small>点击头像更换</small></div></div>
            <div className="nn-field"><label>笔名</label><input value={s.pen} onChange={(e) => update((v) => ({ ...v, pen: e.target.value }))} /></div>
            <div className="nn-field"><label>简介</label><textarea value={s.bio} onChange={(e) => update((v) => ({ ...v, bio: e.target.value }))} /></div>
            <div className="nn-field"><label>默认社区帖子/评论语言</label><select value={s.defaultCommunityLanguage?.mode || "chinese"} onChange={(e) => update((v) => ({ ...v, defaultCommunityLanguage: { mode: e.target.value as NovelCommunityLanguage["mode"], languages: v.defaultCommunityLanguage?.languages?.length ? v.defaultCommunityLanguage.languages : ["简体中文"] } }))}><option value="chinese">多中文（默认）</option><option value="global">全球化（随机多语言）</option><option value="selected">指定语言</option></select></div>
            {s.defaultCommunityLanguage?.mode === "selected" && <div className="nn-field"><Pills values={NOVEL_COMMON_LANGUAGES} selected={s.defaultCommunityLanguage.languages} onChange={(langs) => update((v) => ({ ...v, defaultCommunityLanguage: { mode: "selected", languages: langs.length ? langs : ["简体中文"] } }))} /></div>}
            <div className="nn-field"><label>帖子翻译展示</label><select value={s.postTranslationView || "expand"} onChange={(e) => update((v) => ({ ...v, postTranslationView: e.target.value as "replace" | "expand" }))}><option value="expand">在原文下展开译文</option><option value="replace">用译文覆盖显示</option></select></div>
            <Title action={<button type="button" className="nn-textbtn" onClick={() => navigate("styles")}>管理文风 →</button>}>默认文风 · 可多选</Title>
            <Pills values={styles.map((x) => x.name)} selected={styles.filter((x) => s.defaultStyleIds.includes(x.id)).map((x) => x.name)} onChange={(names) => update((v) => ({ ...v, defaultStyleIds: styles.filter((x) => names.includes(x.name)).map((x) => x.id) }))} />
            <Title>默认每章字数</Title>
            <div className="nn-split"><input aria-label="默认最少字数" type="number" value={s.defaultRange[0]} onChange={(e) => update((v) => ({ ...v, defaultRange: [Number(e.target.value), v.defaultRange[1]] }))} /><input aria-label="默认最多字数" type="number" value={s.defaultRange[1]} onChange={(e) => update((v) => ({ ...v, defaultRange: [v.defaultRange[0], Number(e.target.value)] }))} /></div>
          </>
        )}
        {page === "styles" && (
          <>
            <p className="nn-tip">完整文风预设。多选分散给不同作品，同一本不混用。</p>
            <Title>内置文风 <small>{NOVEL_STYLES.length}</small></Title>
            {NOVEL_STYLES.map((st) => (<details className="nn-stylecard" key={st.id}><summary>{st.name}</summary><p>{st.content}</p><button type="button" className="nn-pill" onClick={() => { update((v) => ({ ...v, defaultStyleIds: [st.id] })); toast("已设为默认文风"); }}>设为默认</button></details>))}
            <Title action={<button type="button" className="nn-pill" onClick={() => { setStyleDraft({ id: "", name: "", content: "", worldBookIds: [] }); setSheet("styleEdit"); }}>＋ 添加</button>}>我的文风</Title>
            {s.styles.map((st) => (<button type="button" className="nn-stylecard" key={st.id} onClick={() => { setStyleDraft({ id: st.id, name: st.name, content: st.content, worldBookIds: st.worldBookIds || [] }); setSheet("styleEdit"); }}><h3>{st.name}</h3><p>{st.content.slice(0, 100) || "参考所选文风世界书"}</p></button>))}
            {!s.styles.length && <p className="nn-tip">支持长篇要求、参考文本和文风世界书。</p>}
          </>
        )}
        {page === "book" && book && (
          <>
            <div className="nn-bookhero"><Cover b={book} /><div><h2>{translated[book.id] ? book.titleZh || book.title : book.title}</h2><p className="nn-authorline"><span className="nn-avatar small">{book.mine && !s.avatar ? s.pen.slice(0, 1) : <img src={book.mine ? s.avatar : NOVEL_NPC_AVATAR} alt="" />}</span><span>{book.author} 著</span></p><Tags tags={book.spec.tags.slice(0, 5)} /><small>{styleLabel(book)} · {book.originLanguage && book.originLanguage !== "简中" ? `设定原文语言：${book.originLanguage} · 中文阅读版 · ` : ""}{book.finished ? "已完结" : "连载中"}<br />{book.chapters.length} 章</small></div></div>
            <p className="nn-description">{translated[book.id] ? book.descriptionZh || book.description : book.description || "还没有简介。"}</p>
            <div className="nn-row" style={{ margin: "15px 0" }}>
              <button type="button" className="nn-pill" onClick={() => { if (book.descriptionZh || book.titleZh) { setTranslated((v) => ({ ...v, [book.id]: !v[book.id] })); return; } const id = book.id; void translateFields(id, [book.title, book.description], (zh) => patchBook(id, (b) => ({ ...b, titleZh: zh[0], descriptionZh: zh[1] }))); }}><Languages size={14} />{translated[book.id] ? "原文" : "翻译"}</button>
              <button type="button" className="nn-pill" onClick={() => { patchBook(book.id, (b) => ({ ...b, saved: !b.saved })); toast(book.saved ? "已取消收藏" : "已收藏到书架"); }}><Bookmark size={14} />{book.saved ? "已收藏" : "收藏"}</button>
            </div>
            <div className="nn-tabs"><button type="button" className="active">目录</button><button type="button" onClick={() => setSheet("reviews")}>评分与书评{bookRating(book) !== null ? ` · ${bookRating(book)!.toFixed(1)}` : ""}</button><button type="button" onClick={editBook}>作品设置</button></div>
            {book.chapters.map((c) => (<button type="button" className="nn-chapterrow" key={c.id} onClick={() => openChapter(c)}><div><strong>{c.title}</strong><small>{novelWordCount(c.text).toLocaleString()} 字 · {c.published ? "已发布" : "草稿"}{c.previous ? " · 本章已修改" : ""}</small></div><ChevronRight size={16} /></button>))}
            {!book.chapters.length && <Empty>从第一章开始，慢慢把故事写出来。</Empty>}
            <button type="button" className="nn-addcard" onClick={() => { setDirection(""); setSheet("next"); }}><Plus size={18} />{book.finished ? "续写番外" : book.mine ? "添加 / 续写下一章" : "继续阅读"}</button>
            {book.mine && <div className="nn-row" style={{ marginTop: 16 }}><button type="button" className="nn-pill" onClick={() => { setOutlineText(book.outline); setSheet("outline"); }}>故事大纲</button><button type="button" className="nn-pill on" onClick={() => publish(true)}>发布已保存章节</button></div>}
          </>
        )}
        {page === "reader" && book && currentChapter && (
          <>
            <div className="nn-row"><span className="nn-tag">{styleLabel(book)}</span><select aria-label="阅读语言" value={readingLanguage} onChange={(e) => void selectReadingLanguage(e.target.value)}><option value="简中">中文阅读版</option>{READING_LANGUAGES.filter((l) => l !== "简中").map((l) => <option key={l} value={l}>{l}版</option>)}</select></div>
            <article className="nn-reader">
              <h2>{readingLanguage !== "简中" ? currentChapter.translations?.[readingLanguage]?.title || currentChapter.title : translated[currentChapter.id] ? currentChapter.titleZh || currentChapter.title : currentChapter.title}</h2>
              <small>{book.author} · {novelWordCount(currentChapter.text).toLocaleString()} 字 · {currentChapter.published ? "已发布" : "仅自己可见"}{currentChapter.previous ? " · 本章已修改" : ""}</small>
              {(readingLanguage !== "简中" ? currentChapter.translations?.[readingLanguage]?.text || currentChapter.text : translated[currentChapter.id] ? currentChapter.zh || currentChapter.text : currentChapter.text).split(/\n\s*\n|\n/).filter(Boolean).map((p, i) => <p key={i}>{p}</p>)}
            </article>
            <div className="nn-readingtools">
              <button type="button" className="nn-pill" onClick={editChapter}><PenLine size={15} />编辑本章</button>
              <button type="button" className="nn-pill" onClick={translateChapter}><Languages size={14} />{translated[currentChapter.id] ? "查看原文" : "翻译"}</button>
              <button type="button" className="nn-pill" onClick={() => { setSharePeople([]); setDirection(""); setSheet("share"); }}><Share size={15} />分享</button>
            </div>
            <div className="nn-row" style={{ marginTop: 18 }}>
              <button type="button" className="nn-btn" disabled={book.chapters[0]?.id === chapterId} onClick={() => openChapter(book.chapters[book.chapters.findIndex((c) => c.id === chapterId) - 1])}>上一章</button>
              <button type="button" className="nn-btn primary" onClick={() => { const i = book.chapters.findIndex((c) => c.id === chapterId); if (i < book.chapters.length - 1) openChapter(book.chapters[i + 1]); else { setDirection(""); setSheet("next"); } }}>{book.chapters.at(-1)?.id === chapterId ? "继续下一章" : "下一章"}</button>
            </div>
            <Title action={<button type="button" className="nn-pill" onClick={() => { setCommentText(""); setSheet("comments"); }}>查看评论</button>}>本章评论 <small>{currentChapter.comments.length}</small></Title>
            {!currentChapter.published && <p className="nn-tip">发布后再生成读者评论。</p>}
          </>
        )}
      </main>
      <nav className="nn-nav">
        {([{ id: "shelf", name: "书架", icon: Library }, { id: "hot", name: "热门", icon: Flame }, { id: "zone", name: "专区", icon: Grid2X2 }, { id: "user", name: "主页", icon: UserRound }] as const).map((n) => (
          <button type="button" key={n.id} className={page === n.id || (page === "zoneDetail" && n.id === "zone") || (["settings", "styles", "savedPosts"].includes(page) && n.id === "user") ? "active" : ""} onClick={() => navigate(n.id)}><n.icon size={21} /><span>{n.name}</span></button>
        ))}
      </nav>
      {sheet && (
        <div className="nn-overlay" role="dialog" aria-modal="true" aria-label={panelTitles[sheet] || "弹窗"} onClick={(e) => { if (e.target === e.currentTarget) closeSheet(); }}>
          <div className="nn-modal">
            <div className="nn-modalhead">
              <h2>{panelTitles[sheet]}</h2>
              <button type="button" aria-label="关闭" onClick={closeSheet}><X size={16} /></button>
            </div>
            <div className="nn-modalbody">
              {sheet === "bookEdit" && bookDraft && (
                <>
                  <div className="nn-coveredit">
                    <Cover b={bookDraft} />
                    <div>
                      <label className="nn-textbtn" style={{ cursor: "pointer" }}>
                        <Upload size={13} style={{ display: "inline", verticalAlign: "-2px", marginRight: 4 }} />
                        上传封面
                        <input type="file" accept="image/*" hidden onChange={(e) => { void uploadCover(e.target.files?.[0]); e.target.value = ""; }} />
                      </label>
                      {bookDraft.cover && <button type="button" className="nn-textbtn" onClick={() => setBookDraft({ ...bookDraft, cover: "" })}>恢复文字封面</button>}
                    </div>
                  </div>
                  <div className="nn-field"><label>书名</label><input value={bookDraft.title} onChange={(e) => setBookDraft({ ...bookDraft, title: e.target.value })} placeholder="填写书名" /></div>
                  <div className="nn-field"><label>作者署名</label><input value={bookDraft.author} onChange={(e) => setBookDraft({ ...bookDraft, author: e.target.value })} placeholder={s.pen} /></div>
                  <div className="nn-field"><label>简介</label><textarea value={bookDraft.description} onChange={(e) => setBookDraft({ ...bookDraft, description: e.target.value })} placeholder="写一段故事简介" /></div>
                  <div className="nn-field">
                    <label>设定原文语言</label>
                    <select value={bookDraft.originLanguage || "简中"} onChange={(e) => setBookDraft(changeNovelOriginLanguage(bookDraft, e.target.value))}>
                      {READING_LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
                    </select>
                  </div>
                  <label className="nn-toggle">
                    <span>标记已完结</span>
                    <button type="button" role="switch" aria-checked={bookDraft.finished} className={"nn-switch" + (bookDraft.finished ? " on" : "")} onClick={() => setBookDraft({ ...bookDraft, finished: !bookDraft.finished })}><b /></button>
                  </label>
                  {specEditor(bookDraft.spec, (v) => setBookDraft({ ...bookDraft, spec: v }), false, true)}
                  <div className="nn-actions">
                    <Button onClick={saveBookForLater}>暂存草稿</Button>
                    <Button primary onClick={saveBookDraft}>保存作品</Button>
                  </div>
                </>
              )}
              {sheet === "chapterEdit" && chapterDraft && (
                <>
                  <div className="nn-field"><label>章节标题</label><input value={chapterDraft.title} onChange={(e) => setChapterDraft({ ...chapterDraft, title: e.target.value })} placeholder="例如：第一章" /></div>
                  <div className="nn-field">
                    <label>正文 · {novelWordCount(chapterDraft.text).toLocaleString()} 字</label>
                    <textarea className="nn-manuscript" value={chapterDraft.text} onChange={(e) => setChapterDraft({ ...chapterDraft, text: e.target.value })} placeholder="在这里写下正文…" />
                  </div>
                  <div className="nn-actions">
                    <Button onClick={closeSheet}>取消</Button>
                    <Button primary onClick={saveChapterDraft}>保存章节</Button>
                  </div>
                </>
              )}
              {sheet === "next" && book && (
                <>
                  <p className="nn-notice">{book.finished ? "本书已完结，接下来将续写番外。" : "可填写本章走向与冲突，留空则根据前文自动推进。"}</p>
                  <div className="nn-field"><label>本章方向 · 可选</label><textarea value={direction} onChange={(e) => setDirection(e.target.value)} placeholder="例如：两人在雨夜重逢，但没有说破过去" /></div>
                  <div className="nn-actions">
                    {book.mine && <Button onClick={appendChapter}>手动写一章</Button>}
                    <Button onClick={() => void run("构思本章走向", async (signal) => { const text = await novelOutline(book, stateRef.current, direction, true, signal); if (alive.current) setDirection(text); })}>AI 建议走向</Button>
                    <Button primary onClick={() => void nextChapter()}>生成下一章</Button>
                  </div>
                </>
              )}
              {sheet === "outline" && book && (
                <>
                  <div className="nn-field"><label>故事大纲</label><textarea className="nn-manuscript" value={outlineText} onChange={(e) => setOutlineText(e.target.value)} placeholder="记录已发生的节点与后续计划" /></div>
                  <div className="nn-actions">
                    <Button onClick={() => void run("生成大纲", async (signal) => { const text = await novelOutline(book, stateRef.current, outlineText, false, signal); if (alive.current) setOutlineText(text); })}>AI 整理/生成</Button>
                    <Button primary onClick={() => { patchBook(book.id, (b) => ({ ...b, outline: outlineText })); setSheet(null); toast("大纲已保存"); }}>保存大纲</Button>
                  </div>
                </>
              )}
              {sheet === "generate" && (
                <>
                  {genMode === "hot" && (
                    <label className="nn-toggle">
                      <span>指定人物（同人/梦向）</span>
                      <button type="button" role="switch" aria-checked={castMode} className={"nn-switch" + (castMode ? " on" : "")} onClick={() => setCastMode(!castMode)}><b /></button>
                    </label>
                  )}
                  {genMode !== "mine" && (
                    <div className="nn-field">
                      <label>生成数量</label>
                      <input type="number" min={1} max={genMode === "posts" ? 6 : 4} value={count} onChange={(e) => setCount(Math.max(1, Math.min(genMode === "posts" ? 6 : 4, Number(e.target.value) || 1)))} />
                    </div>
                  )}
                  {genMode === "posts" ? (
                    <div className="nn-field"><label>话题偏好 · 可选</label><textarea value={direction} onChange={(e) => setDirection(e.target.value)} placeholder="例如：讨论最近一章、安利同人梗、吐槽人设" /></div>
                  ) : (
                    specEditor(spec, setSpec, genMode !== "mine", genMode !== "hot" || castMode)
                  )}
                  <div className="nn-actions">
                    <Button onClick={() => { if (backSheet) { setSheet(backSheet); setBackSheet(null); } else closeSheet(); }}>取消</Button>
                    <Button primary onClick={() => void generateBatch()}>{genMode === "posts" ? "生成帖文" : genMode === "mine" ? "开始生成" : "开始寻找"}</Button>
                  </div>
                </>
              )}
              {sheet === "filters" && (
                <>
                  <div className="nn-field">
                    <label>筛选人物</label>
                    <People ids={spec.people} onChange={(people) => setSpec({ ...spec, people })} />
                  </div>
                  <label className="nn-toggle">
                    <span>包含任一标签即可（默认全部满足）</span>
                    <button type="button" role="switch" aria-checked={includeAny} className={"nn-switch" + (includeAny ? " on" : "")} onClick={() => setIncludeAny(!includeAny)}><b /></button>
                  </label>
                  <div className="nn-field">
                    <label>包含标签</label>
                    <Pills values={[...new Set([...Object.values(NOVEL_TAGS).flat(), ...Object.values(s.tagGroups).flat()])]} selected={spec.tags} onChange={(tags) => setSpec({ ...spec, tags })} />
                  </div>
                  <div className="nn-field">
                    <label>排除标签</label>
                    <Pills values={[...new Set([...Object.values(NOVEL_TAGS).flat(), ...Object.values(s.tagGroups).flat()])]} selected={spec.exclude} onChange={(exclude) => setSpec({ ...spec, exclude })} />
                  </div>
                  <div className="nn-actions">
                    <Button onClick={() => { setSpec({ ...spec, people: [], tags: [], exclude: [] }); setSearchApplied(false); setSheet(null); }}>重置</Button>
                    <Button primary onClick={() => { setSearchApplied(true); setSheet(null); }}>应用筛选</Button>
                  </div>
                </>
              )}
              {sheet === "style" && (
                <>
                  <p className="nn-tip">选中文风仅影响下次寻找或生成，不改变已保存作品。</p>
                  {styles.map((st) => (
                    <button type="button" key={st.id} className={"nn-stylecard" + (spec.styleIds.includes(st.id) ? " selected" : "")} onClick={() => setSpec((v) => ({ ...v, styleIds: toggle(v.styleIds, st.id) }))}>
                      <h3>{st.name}</h3>
                      <p>{st.content.slice(0, 90) || "参考所选文风世界书"}</p>
                    </button>
                  ))}
                  <div className="nn-actions">
                    <Button onClick={() => setSpec((v) => ({ ...v, styleIds: [] }))}>不限</Button>
                    <Button primary onClick={closeSheet}>完成</Button>
                  </div>
                </>
              )}
              {sheet === "styleEdit" && (
                <>
                  <div className="nn-field"><label>文风名称</label><input value={styleDraft.name} onChange={(e) => setStyleDraft({ ...styleDraft, name: e.target.value })} placeholder="例如：清淡日常" /></div>
                  <div className="nn-field">
                    <div className="nn-row" style={{ marginBottom: 9 }}>
                      <label style={{ fontWeight: 550, fontSize: "calc(12px * var(--app-text-scale,1))" }}>文风要求 / 参考文本</label>
                      <label className="nn-textbtn" style={{ cursor: "pointer", padding: 0 }}>
                        导入文件
                        <input type="file" accept=".txt,.md,.json,.docx,.pdf" hidden onChange={(e) => { void importStyle(e.target.files?.[0]); e.target.value = ""; }} />
                      </label>
                    </div>
                    <textarea className="nn-manuscript" value={styleDraft.content} onChange={(e) => setStyleDraft({ ...styleDraft, content: e.target.value })} placeholder="描述句式、节奏、叙事距离或粘贴参考文本" />
                  </div>
                  {books.length > 0 && (
                    <div className="nn-field">
                      <label>关联文风世界书</label>
                      <Pills values={books.map((w) => w.name)} selected={books.filter((w) => styleDraft.worldBookIds.includes(w.id)).map((w) => w.name)} onChange={(names) => setStyleDraft({ ...styleDraft, worldBookIds: books.filter((w) => names.includes(w.name)).map((w) => w.id) })} />
                    </div>
                  )}
                  <div className="nn-actions">
                    {styleDraft.id && <Button onClick={() => ask("删除文风", `确定删除「${styleDraft.name}」？已创建作品不受影响。`, () => { update((v) => ({ ...v, styles: v.styles.filter((x) => x.id !== styleDraft.id), defaultStyleIds: v.defaultStyleIds.filter((id) => id !== styleDraft.id) })); setSheet(null); toast("已删除文风"); })}>删除</Button>}
                    <Button primary onClick={saveStyle}>保存文风</Button>
                  </div>
                </>
              )}
              {sheet === "zoneEdit" && (
                <>
                  <div className="nn-field"><label>专区名称</label><input value={zoneName} onChange={(e) => setZoneName(e.target.value)} placeholder="例如：雨夜同好角" /></div>
                  <div className="nn-field">
                    <label>专区社区语言</label>
                    <select value={zoneLanguage?.mode || ""} onChange={(e) => setZoneLanguage(e.target.value ? { mode: e.target.value as NovelCommunityLanguage["mode"], languages: zoneLanguage?.languages?.length ? zoneLanguage.languages : ["简体中文"] } : undefined)}>
                      <option value="">跟随全局设置</option>
                      <option value="chinese">多中文</option>
                      <option value="global">全球化（随机多语言）</option>
                      <option value="selected">指定语言</option>
                    </select>
                  </div>
                  {zoneLanguage?.mode === "selected" && (
                    <div className="nn-field">
                      <Pills values={NOVEL_COMMON_LANGUAGES} selected={zoneLanguage.languages} onChange={(langs) => setZoneLanguage({ mode: "selected", languages: langs })} />
                    </div>
                  )}
                  {specEditor(spec, setSpec, true, true)}
                  <div className="nn-actions">
                    {zoneId && s.zones.some((z) => z.id === zoneId) && <Button onClick={() => ask("删除专区", "确定删除这个专区？已保存小说不会删除。", () => { update((v) => ({ ...v, zones: v.zones.filter((x) => x.id !== zoneId) })); setZoneId(""); navigate("zone"); toast("已删除专区"); })}>删除</Button>}
                    <Button primary onClick={saveZone}>保存专区</Button>
                  </div>
                </>
              )}
              {sheet === "refresh" && (
                genMode === "mine" ? (
                  <>
                    <button type="button" className="nn-menu" onClick={draftBook}><PenLine size={18} />手动新建小说<ChevronRight /></button>
                    <button type="button" className="nn-menu" onClick={() => { setBackSheet("refresh"); generateOpen("mine"); }}><BookOpen size={18} />AI 生成设定与第一章<ChevronRight /></button>
                  </>
                ) : (
                  <>
                    <button type="button" className="nn-menu" onClick={() => { setBackSheet("refresh"); generateOpen("zone"); }}><BookOpen size={18} />刷新专区小说<ChevronRight /></button>
                    <button type="button" className="nn-menu" onClick={() => { setBackSheet("refresh"); generateOpen("posts"); }}><MessageCircle size={18} />刷新专区帖文<ChevronRight /></button>
                  </>
                )
              )}
              {sheet === "post" && post && (
                <>
                  <article className="nn-post" style={{ paddingTop: 0 }}>
                    <div className="nn-row">
                      <div className="nn-commentauthor"><span className="nn-avatar small"><img src={NOVEL_NPC_AVATAR} alt="" /></span><strong>{post.author}</strong></div>
                      <small>{new Date(post.at).toLocaleString()}</small>
                    </div>
                    <p>{translated[post.id] && s.postTranslationView === "replace" ? post.zh || post.text : post.text}</p>
                    {translated[post.id] && s.postTranslationView !== "replace" && post.zh && <p className="nn-tip">译文：{post.zh}</p>}
                  </article>
                  <Title action={<button type="button" className="nn-pill" onClick={() => void fetchPostReplies()}>追加回复</button>}>全部回复 <small>{post.comments.length}</small></Title>
                  {commentRows(post.comments, (id, zh) => update((v) => ({ ...v, posts: v.posts.map((p) => (p.id === post.id ? { ...p, comments: p.comments.map((c) => (c.id === id ? { ...c, zh } : c)) } : p)) })))}
                  {!post.comments.length && <p className="nn-tip">还没有回复。</p>}
                  <div className="nn-field" style={{ marginTop: 18 }}><textarea value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="写下你的回复…" /></div>
                  <div className="nn-actions">
                    <Button primary disabled={!commentText.trim()} onClick={() => { const text = commentText.trim(); if (!text) return; const c: NovelComment = { id: novelId(), author: s.pen, own: true, text, at: Date.now() }; update((v) => ({ ...v, posts: v.posts.map((p) => (p.id === post.id ? { ...p, comments: [...p.comments, c] } : p)) })); setCommentText(""); }}>发送回复</Button>
                  </div>
                </>
              )}
              {sheet === "share" && book && currentChapter && (
                <>
                  <p className="nn-notice">把「{book.title} · {currentChapter.title}」的章节快照分享给角色或群聊，对方只会看到这一章。</p>
                  <div className="nn-field">
                    <label>选择聊天对象</label>
                    <People ids={sharePeople} includeUser={false} onChange={setSharePeople} />
                  </div>
                  {shareGroups.length > 0 && (
                    <div className="nn-field">
                      <label>或选择群聊</label>
                      <div className="nn-share-groups">
                        {shareGroups.map((g) => { const key = NOVEL_GROUP_SHARE_PREFIX + g.id; return (
                          <button type="button" key={g.id} className={"nn-share-group-chip" + (sharePeople.includes(key) ? " on" : "")} onClick={() => setSharePeople((v) => toggle(v, key))}>{g.groupName || "未命名群聊"}</button>
                        ); })}
                      </div>
                    </div>
                  )}
                  <div className="nn-field"><label>附言 · 可选</label><textarea value={direction} onChange={(e) => setDirection(e.target.value)} placeholder="想对 TA 说的话" /></div>
                  <div className="nn-actions">
                    <Button onClick={closeSheet}>取消</Button>
                    <Button primary disabled={!sharePeople.length} onClick={() => { try { sharePeople.forEach((target) => shareNovelChapter(book, currentChapter.id, target, direction)); setSheet(null); toast("已分享章节快照"); } catch (e) { toast(e instanceof Error ? e.message : "分享失败"); } }}>发送分享</Button>
                  </div>
                </>
              )}
              {sheet === "reviews" && book && (
                <>
                  <div className="nn-row" style={{ marginBottom: 12 }}>
                    <small>{bookRating(book) !== null ? `当前评分 ${bookRating(book)!.toFixed(1)} / 5` : "暂无评分"}</small>
                    <button type="button" className="nn-pill" onClick={() => void fetchComments(true)}>生成读者书评</button>
                  </div>
                  {commentRows(book.reviews, patchComment)}
                  {!book.reviews.length && <p className="nn-tip">还没有书评。</p>}
                  <div className="nn-field" style={{ marginTop: 18 }}>
                    <label>我的评分：{rating} 星</label>
                    <div className="nn-chips">{[1, 2, 3, 4, 5].map((n) => <button type="button" key={n} className={"nn-pill" + (rating === n ? " on" : "")} onClick={() => setRating(n)}>{n} 星</button>)}</div>
                  </div>
                  <div className="nn-field"><textarea value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="写下你的书评…" /></div>
                  <div className="nn-actions"><Button primary disabled={!commentText.trim()} onClick={() => sendComment(true)}>发布书评</Button></div>
                </>
              )}
              {sheet === "comments" && book && currentChapter && (
                <>
                  <div className="nn-row" style={{ marginBottom: 12 }}>
                    <small>本章 {currentChapter.comments.length} 条评论</small>
                    <button type="button" className="nn-pill" onClick={() => void fetchComments(false)}>生成读者评论</button>
                  </div>
                  {commentRows(currentChapter.comments, patchComment)}
                  {!currentChapter.comments.length && <p className="nn-tip">还没有评论。</p>}
                  <div className="nn-field" style={{ marginTop: 18 }}><textarea value={commentText} onChange={(e) => setCommentText(e.target.value)} placeholder="写下你的评论…" /></div>
                  <div className="nn-actions"><Button primary disabled={!commentText.trim()} onClick={() => sendComment(false)}>发布评论</Button></div>
                </>
              )}
              {sheet === "bookMenu" && book && (
                <>
                  <button type="button" className="nn-menu" onClick={editBook}><PenLine size={18} />作品设置<ChevronRight /></button>
                  <button type="button" className="nn-menu" onClick={() => { setOutlineText(book.outline); setSheet("outline"); }}><BookOpen size={18} />故事大纲<ChevronRight /></button>
                  <button type="button" className="nn-menu" onClick={appendChapter}><Plus size={18} />手动添加章节<ChevronRight /></button>
                  <button type="button" className="nn-menu" onClick={() => publish(true)}><Share size={18} />发布全部章节<ChevronRight /></button>
                  <button type="button" className="nn-menu" onClick={() => ask("删除作品", `确定删除「${book.title}」？此操作不可撤销。`, () => { update((v) => ({ ...v, books: v.books.filter((x) => x.id !== book.id) })); setBookId(""); navigate(from); toast("已删除作品"); })}><X size={18} />删除作品<ChevronRight /></button>
                </>
              )}
              {sheet === "chapterMenu" && book && currentChapter && (
                <>
                  <button type="button" className="nn-menu" onClick={editChapter}><PenLine size={18} />编辑本章<ChevronRight /></button>
                  <button type="button" className="nn-menu" onClick={() => { setDirection(""); setSheet("rewrite"); }}><RefreshCw size={18} />重新生成本章<ChevronRight /></button>
                  <button type="button" className="nn-menu" onClick={() => { setSharePeople([]); setDirection(""); setSheet("share"); }}><Share size={18} />分享这一章<ChevronRight /></button>
                  {!currentChapter.published && <button type="button" className="nn-menu" onClick={() => publish(false)}><Bookmark size={18} />发布本章<ChevronRight /></button>}
                  {currentChapter.previous && <button type="button" className="nn-menu" onClick={() => { const prev = currentChapter.previous!; patchBook(book.id, (b) => ({ ...b, chapters: b.chapters.map((c) => (c.id === currentChapter.id ? { ...c, title: prev.title, text: prev.text, zh: prev.zh, previous: undefined } : c)) })); setSheet(null); toast("已恢复修改前版本"); }}><ChevronLeft size={18} />恢复上一版<ChevronRight /></button>}
                  <button type="button" className="nn-menu" onClick={() => ask("删除章节", `确定删除「${currentChapter.title}」？`, () => { patchBook(book.id, (b) => ({ ...b, chapters: b.chapters.filter((c) => c.id !== currentChapter.id) })); setChapterId(""); navigate("book"); toast("已删除章节"); })}><X size={18} />删除章节<ChevronRight /></button>
                </>
              )}
              {sheet === "rewrite" && book && currentChapter && (
                <>
                  <div className="nn-field"><label>修改方向</label><textarea value={direction} onChange={(e) => setDirection(e.target.value)} placeholder="例如：加强对话冲突，减少内心独白" /></div>
                  <div className="nn-actions">
                    <Button onClick={closeSheet}>取消</Button>
                    <Button primary onClick={() => void run("正在改写本章", async (signal) => { const chapter = await rewriteNovelChapter(book, currentChapter, stateRef.current, direction, signal); if (!alive.current) return; setPreview({ chapter, rewrite: true }); setSheet("preview"); })}>生成预览</Button>
                  </div>
                </>
              )}
              {sheet === "preview" && preview && (
                <>
                  <article className="nn-reader" style={{ paddingTop: 0 }}>
                    <h2>{preview.chapter.title}</h2>
                    <small>{novelWordCount(preview.chapter.text).toLocaleString()} 字{preview.finished ? " · 预计完结" : ""}</small>
                    {preview.chapter.text.split(/\n\s*\n|\n/).filter(Boolean).map((p, i) => <p key={i}>{p}</p>)}
                  </article>
                  <div className="nn-actions">
                    <Button onClick={() => { setPreview(null); setSheet(preview.rewrite ? "rewrite" : "next"); }}>返回修改</Button>
                    <Button primary onClick={acceptPreview}>采用本章</Button>
                  </div>
                </>
              )}
              {sheet === "confirm" && confirm && (
                <>
                  <p className="nn-description">{confirm.body}</p>
                  <div className="nn-actions">
                    <Button onClick={closeSheet}>取消</Button>
                    <Button primary onClick={() => { const runFn = confirm.run; setConfirm(null); runFn(); }}>确认</Button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
      {tagGroup && (
        <div className="nn-overlay nn-tagoverlay" role="dialog" aria-modal="true" aria-label={`添加${tagGroup}标签`} onClick={(e) => { if (e.target === e.currentTarget) setTagGroup(null); }}>
          <div className="nn-modal nn-tagdialog">
            <div className="nn-modalhead">
              <h2>添加「{tagGroup}」标签</h2>
              <button type="button" aria-label="关闭" onClick={() => setTagGroup(null)}><X size={16} /></button>
            </div>
            <div className="nn-modalbody">
              <div className="nn-field">
                <input value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="输入自定义标签（1—30 字）" onKeyDown={(e) => { if (e.key === "Enter") commitTag(); }} />
              </div>
              <div className="nn-actions">
                <Button onClick={() => setTagGroup(null)}>取消</Button>
                <Button primary onClick={commitTag}>添加</Button>
              </div>
            </div>
          </div>
        </div>
      )}
      {notice && <div className="nn-toast" role="status">{notice}</div>}
      {busy && (
        <div className="nn-busy" role="status">
          <LoaderCircle size={15} className="nn-spin" />
          <span>{busy}</span>
          <button type="button" onClick={() => abort.current?.abort()}>停止</button>
        </div>
      )}
    </div>
  );
}
