import { kvGet, kvSet, registerKvMigration } from "./kv-db";

export const NOVEL_NPC_AVATAR = "data:image/svg+xml;utf8," + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="#ececef"/><circle cx="32" cy="25" r="11" fill="#b8b8c0"/><path d="M12 56c2-11 11-18 20-18s18 7 20 18" fill="#b8b8c0"/></svg>`
);

export const NOVEL_KEY = "ai_phone_novelnow_v1";
export const NOVEL_UPDATED_EVENT = "novelnow-updated";
export const NOVEL_SNAPSHOT_NAV_KEY = "ai_phone_novel_snapshot_nav_v1";
export const NOVEL_SNAPSHOT_NAV_EVENT = "novelnow-snapshot-navigate";

registerKvMigration(NOVEL_KEY);

export type NovelLanguageMode = "global" | "chinese" | "selected";
export type NovelCommunityLanguage = {
  mode: NovelLanguageMode;
  languages: string[];
};

export const NOVEL_COMMON_LANGUAGES = [
  "简体中文",
  "繁体中文",
  "日语",
  "韩语",
  "英语",
  "法语",
  "意大利语",
  "泰语",
];

export type NovelChapterSnapshot = {
  bookId: string;
  chapterId: string;
  title: string;
  author: string;
  chapter: string;
  text: string;
  zh?: string;
  at: number;
  note?: string;
  comments?: NovelComment[];
};

export const novelId = (): string => {
  if (typeof globalThis !== "undefined" && globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return "novel_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 10);
};

export type NovelStyle = {
  id: string;
  name: string;
  content: string;
  worldBookIds?: string[];
};

export type NovelRelation = {
  from: string;
  to: string;
  kind: string;
};

export type NovelSpec = {
  tagMatch?: "all" | "any";
  people: string[];
  supportingPeople?: string[];
  relationNotes?: string;
  outlineHint?: string;
  relations: NovelRelation[];
  referenceRelations: boolean;
  tags: string[];
  exclude: string[];
  world: string;
  perspective: string;
  tone: string;
  length: string;
  totalMin: number;
  totalMax: number;
  min: number;
  max: number;
  language: string;
  styleIds: string[];
  requirements: string;
};

export type NovelComment = {
  id: string;
  author: string;
  text: string;
  zh?: string;
  at: number;
  rating?: number;
  own?: boolean;
};

export type NovelChapter = {
  id: string;
  title: string;
  titleZh?: string;
  text: string;
  zh?: string;
  translations?: Record<string, { title: string; text: string }>;
  published: boolean;
  previous?: { title: string; text: string; zh?: string };
  comments: NovelComment[];
  commentsInitialized?: boolean;
  at: number;
};

export type NovelBook = {
  id: string;
  title: string;
  titleZh?: string;
  author: string;
  originLanguage?: string;
  description: string;
  descriptionZh?: string;
  cover: string;
  mine: boolean;
  saved: boolean;
  finished: boolean;
  spec: NovelSpec;
  styleSnapshot?: NovelStyle;
  outline: string;
  summary: string;
  state: string;
  threads: string;
  contextDirty?: boolean;
  chapters: NovelChapter[];
  reviews: NovelComment[];
  reviewsInitialized?: boolean;
  zoneIds: string[];
  at: number;
  updatedAt: number;
};

export type NovelPost = {
  id: string;
  zoneId: string;
  author: string;
  text: string;
  zh?: string;
  comments: NovelComment[];
  saved: boolean;
  liked: boolean;
  at: number;
};

export type NovelZone = {
  id: string;
  name: string;
  spec: NovelSpec;
  language?: NovelCommunityLanguage;
};

export type NovelState = {
  version: 1;
  pen: string;
  bio: string;
  avatar: string;
  langs: string[];
  defaultCommunityLanguage?: NovelCommunityLanguage;
  postTranslationView?: "replace" | "expand";
  tagGroups: Record<string, string[]>;
  styles: NovelStyle[];
  defaultStyleIds: string[];
  defaultRange: [number, number];
  books: NovelBook[];
  posts: NovelPost[];
  zones: NovelZone[];
  drafts: Record<string, string>;
};

export function defaultNovelSpec(): NovelSpec {
  return {
    people: [],
    supportingPeople: [],
    relationNotes: "",
    outlineHint: "",
    relations: [],
    referenceRelations: false,
    tags: [],
    exclude: [],
    world: "",
    perspective: "第三人称",
    tone: "",
    length: "短篇",
    totalMin: 5000,
    totalMax: 15000,
    min: 2000,
    max: 3500,
    language: "跟随系统",
    styleIds: [],
    requirements: "",
  };
}

export function emptyNovelState(): NovelState {
  return {
    version: 1,
    pen: "未命名作者",
    bio: "",
    avatar: "",
    langs: ["简中"],
    defaultCommunityLanguage: { mode: "chinese", languages: ["简体中文"] },
    postTranslationView: "expand",
    tagGroups: {},
    styles: [],
    defaultStyleIds: [],
    defaultRange: [2000, 3500],
    books: [],
    posts: [],
    zones: [],
    drafts: {},
  };
}

export function normalizeNovelTagGroups(input: unknown): Record<string, string[]> {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  return Object.fromEntries(
    Object.entries(input).flatMap(([group, values]) =>
      Array.isArray(values)
        ? [
            [
              group,
              [
                ...new Set(
                  values
                    .filter((v): v is string => typeof v === "string")
                    .map((v) => v.trim())
                    .filter(Boolean)
                ),
              ],
            ],
          ]
        : []
    )
  );
}

export function loadNovel(): NovelState {
  if (typeof window === "undefined") return emptyNovelState();
  try {
    const raw = kvGet(NOVEL_KEY);
    if (raw) {
      const n = JSON.parse(raw) as Partial<NovelState>;
      return {
        ...emptyNovelState(),
        ...n,
        tagGroups: normalizeNovelTagGroups(n.tagGroups),
        books: Array.isArray(n.books) ? n.books : [],
        posts: Array.isArray(n.posts) ? n.posts : [],
        zones: Array.isArray(n.zones) ? n.zones : [],
        drafts: n.drafts && typeof n.drafts === "object" ? n.drafts : {},
      };
    }
  } catch {
    // ignore corrupt storage
  }
  return emptyNovelState();
}

export function saveNovel(s: NovelState): void {
  if (typeof window === "undefined") return;
  kvSet(NOVEL_KEY, JSON.stringify(s));
  window.dispatchEvent(new Event(NOVEL_UPDATED_EVENT));
}

export function newNovelBook(s: NovelState): NovelBook {
  const spec = defaultNovelSpec();
  spec.styleIds = s.defaultStyleIds.slice(0, 1);
  [spec.min, spec.max] = s.defaultRange;
  return {
    id: novelId(),
    title: "",
    author: s.pen,
    description: "",
    cover: "",
    mine: true,
    saved: false,
    finished: false,
    spec,
    outline: "",
    summary: "",
    state: "",
    threads: "",
    chapters: [],
    reviews: [],
    zoneIds: [],
    at: Date.now(),
    updatedAt: Date.now(),
  };
}

export function novelWordCount(text: string): number {
  const compact = text.replace(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g, "");
  const cjk = (text.match(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  return cjk + (compact.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu) || []).length;
}

export function sortedNovelBooks(a: NovelBook[]): NovelBook[] {
  return [...a].sort((x, y) => y.updatedAt - x.updatedAt);
}

export function addNovelTagGroup(
  groups: Record<string, string[]>,
  group: string,
  text: string
): Record<string, string[]> {
  const tag = text.trim();
  if (!tag || tag.length > 30) throw new Error("标签请填写 1—30 个字");
  return { ...groups, [group]: [...new Set([...(groups[group] || []), tag])] };
}

export function removeNovelTagGroup(
  groups: Record<string, string[]>,
  group: string,
  text: string
): Record<string, string[]> {
  return { ...groups, [group]: (groups[group] || []).filter((t) => t !== text) };
}

export function novelCommunityLanguage(s: NovelState, zoneId?: string): NovelCommunityLanguage {
  return (
    s.zones.find((z) => z.id === zoneId)?.language ||
    s.defaultCommunityLanguage || { mode: "chinese", languages: ["简体中文"] }
  );
}

export function changeNovelOriginLanguage(book: NovelBook, language: string): NovelBook {
  return book.originLanguage === language
    ? book
    : {
        ...book,
        originLanguage: language,
        chapters: book.chapters.map((c) => ({ ...c, translations: undefined })),
      };
}

export function navigateToNovelChapter(bookId: string, chapterId: string): void {
  if (typeof window === "undefined") return;
  try {
    sessionStorage.setItem(NOVEL_SNAPSHOT_NAV_KEY, JSON.stringify({ bookId, chapterId }));
  } catch {
    // ignore
  }
  window.dispatchEvent(new CustomEvent("open-app", { detail: { appId: "novel" } }));
  window.setTimeout(() => window.dispatchEvent(new Event(NOVEL_SNAPSHOT_NAV_EVENT)), 30);
}
