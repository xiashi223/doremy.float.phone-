import { kvGet, kvSet, registerKvMigration } from "./kv-db";

const EXCHANGE_KEY = "ai_phone_diary_exchange_books_v1";
registerKvMigration(EXCHANGE_KEY);

export const DIARY_EXCHANGE_UPDATED_EVENT = "diary-exchange-updated";

export type ExchangeDiaryEntry = {
  id: string;
  author: "user" | "character";
  authorName: string;
  dateLabel: string;
  title: string;
  mood?: string;
  weather?: string;
  body: string;
  createdAt: string;
};

export type ExchangeDiaryBook = {
  id: string;
  characterId: string;
  characterName: string;
  title: string;
  description?: string;
  autoReplyEnabled: boolean;
  autoReplyHours: number;
  lastCharacterReplyAt?: string;
  entries: ExchangeDiaryEntry[];
  createdAt: string;
  updatedAt: string;
};

function makeId(prefix: string): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return `${prefix}_${crypto.randomUUID()}`;
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function formatDateLabel(date = new Date()): string {
  return `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, "0")}.${String(date.getDate()).padStart(2, "0")}`;
}

export function loadExchangeDiaryBooks(): ExchangeDiaryBook[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = kvGet(EXCHANGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((row): row is ExchangeDiaryBook => Boolean(row && typeof row === "object" && typeof (row as ExchangeDiaryBook).id === "string"))
      .map((book) => ({
        ...book,
        autoReplyEnabled: book.autoReplyEnabled === true,
        autoReplyHours: Number.isFinite(book.autoReplyHours) ? Math.min(168, Math.max(1, Math.round(book.autoReplyHours))) : 24,
        entries: Array.isArray(book.entries) ? book.entries : [],
      }))
      .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  } catch {
    return [];
  }
}

export function saveExchangeDiaryBooks(books: ExchangeDiaryBook[]): ExchangeDiaryBook[] {
  const sorted = [...books].sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  if (typeof window !== "undefined") {
    kvSet(EXCHANGE_KEY, JSON.stringify(sorted));
    window.dispatchEvent(new Event(DIARY_EXCHANGE_UPDATED_EVENT));
  }
  return sorted;
}

export function createExchangeDiaryBook(input: {
  characterId: string;
  characterName: string;
  title: string;
  description?: string;
  autoReplyEnabled?: boolean;
  autoReplyHours?: number;
}): ExchangeDiaryBook {
  const now = new Date().toISOString();
  const book: ExchangeDiaryBook = {
    id: makeId("exbook"),
    characterId: input.characterId,
    characterName: input.characterName,
    title: input.title.trim().slice(0, 60) || `与 ${input.characterName} 的交换日记`,
    description: (input.description || "").trim().slice(0, 140),
    autoReplyEnabled: input.autoReplyEnabled === true,
    autoReplyHours: Math.min(168, Math.max(1, Math.round(input.autoReplyHours ?? 24))),
    entries: [],
    createdAt: now,
    updatedAt: now,
  };
  saveExchangeDiaryBooks([book, ...loadExchangeDiaryBooks()]);
  return book;
}

export function updateExchangeDiaryBook(
  bookId: string,
  patch: Partial<Pick<ExchangeDiaryBook, "title" | "description" | "autoReplyEnabled" | "autoReplyHours" | "lastCharacterReplyAt">>,
): ExchangeDiaryBook | null {
  const books = loadExchangeDiaryBooks();
  let updated: ExchangeDiaryBook | null = null;
  const next = books.map((book) => {
    if (book.id !== bookId) return book;
    updated = { ...book, ...patch, updatedAt: new Date().toISOString() };
    return updated;
  });
  if (updated) saveExchangeDiaryBooks(next);
  return updated;
}

export function deleteExchangeDiaryBook(bookId: string): void {
  saveExchangeDiaryBooks(loadExchangeDiaryBooks().filter(book => book.id !== bookId));
}

export function appendExchangeDiaryEntry(
  bookId: string,
  input: Omit<ExchangeDiaryEntry, "id" | "dateLabel" | "createdAt"> & { dateLabel?: string },
): ExchangeDiaryEntry | null {
  const now = new Date().toISOString();
  const entry: ExchangeDiaryEntry = {
    id: makeId("exentry"),
    author: input.author,
    authorName: input.authorName,
    dateLabel: input.dateLabel?.trim() || formatDateLabel(),
    title: input.title.trim().slice(0, 80) || "交换的一页",
    mood: input.mood?.trim().slice(0, 30) || "",
    weather: input.weather?.trim().slice(0, 30) || "",
    body: input.body.trim().slice(0, 4000),
    createdAt: now,
  };
  if (!entry.body) return null;
  const books = loadExchangeDiaryBooks();
  let found = false;
  const next = books.map((book) => {
    if (book.id !== bookId) return book;
    found = true;
    return {
      ...book,
      entries: [...book.entries, entry],
      lastCharacterReplyAt: entry.author === "character" ? now : book.lastCharacterReplyAt,
      updatedAt: now,
    };
  });
  if (!found) return null;
  saveExchangeDiaryBooks(next);
  return entry;
}

export function deleteExchangeDiaryEntry(bookId: string, entryId: string): void {
  const next = loadExchangeDiaryBooks().map((book) =>
    book.id === bookId
      ? { ...book, entries: book.entries.filter(item => item.id !== entryId), updatedAt: new Date().toISOString() }
      : book,
  );
  saveExchangeDiaryBooks(next);
}
