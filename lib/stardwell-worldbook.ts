// 栖星「世界书勾选」读取器：0 Token 本地抽取已勾选世界书中的地名、器物与风味句段。

import { loadWorldBooks } from "./settings-storage";

export type WorldBookOption = {
  id: string;
  name: string;
  entryCount: number;
};

export type WorldBookFlavor = {
  bookNames: string[];
  terms: string[];
  snippets: string[];
};

export function listAvailableWorldBooks(): WorldBookOption[] {
  if (typeof window === "undefined") return [];
  try {
    return loadWorldBooks().map(book => ({
      id: book.id,
      name: book.name || "未命名世界书",
      entryCount: Array.isArray(book.entries) ? book.entries.filter(e => !e.disable).length : 0,
    }));
  } catch {
    return [];
  }
}

function cleanSnippet(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\{\{[^}]+\}\}/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractShortSnippet(text: string): string {
  const cleaned = cleanSnippet(text);
  if (!cleaned) return "";
  const sentences = cleaned
    .split(/[。！？；\n]+/)
    .map(s => s.trim())
    .filter(s => s.length >= 10 && s.length <= 72);
  if (sentences.length > 0) {
    return sentences[0] ?? "";
  }
  return cleaned.length > 64 ? `${cleaned.slice(0, 62)}…` : cleaned;
}

export function extractWorldBookFlavor(selectedBookIds?: string[]): WorldBookFlavor {
  const empty: WorldBookFlavor = { bookNames: [], terms: [], snippets: [] };
  if (typeof window === "undefined" || !selectedBookIds || selectedBookIds.length === 0) return empty;
  try {
    const idSet = new Set(selectedBookIds);
    const books = loadWorldBooks().filter(book => idSet.has(book.id));
    if (books.length === 0) return empty;

    const bookNames: string[] = [];
    const terms: string[] = [];
    const snippets: string[] = [];
    const seenTerms = new Set<string>();

    for (const book of books) {
      if (book.name?.trim()) bookNames.push(book.name.trim());
      const activeEntries = (book.entries ?? []).filter(e => !e.disable);
      for (const entry of activeEntries) {
        const rawKeys = [entry.key, entry.comment]
          .filter(Boolean)
          .join(",")
          .split(/[,，、/|\n]+/)
          .map(s => s.trim())
          .filter(s => s.length >= 2 && s.length <= 16 && !/^\d+$/.test(s));
        for (const t of rawKeys) {
          if (!seenTerms.has(t) && terms.length < 32) {
            seenTerms.add(t);
            terms.push(t);
          }
        }
        if (snippets.length < 24 && entry.content) {
          const snip = extractShortSnippet(entry.content);
          if (snip && !snippets.includes(snip)) snippets.push(snip);
        }
      }
    }

    return { bookNames, terms, snippets };
  } catch {
    return empty;
  }
}

export function pickFlavorItems(flavor: WorldBookFlavor, seed: number): {
  bookLabel: string;
  primaryTerm: string;
  secondaryTerm: string;
  snippet: string;
} {
  const n = Math.abs(Math.floor(seed));
  const bookLabel = flavor.bookNames.length > 0 ? flavor.bookNames[n % flavor.bookNames.length] ?? "" : "";
  const primaryTerm = flavor.terms.length > 0 ? flavor.terms[n % flavor.terms.length] ?? "" : "";
  const secondaryTerm = flavor.terms.length > 1 ? flavor.terms[(n + 3) % flavor.terms.length] ?? primaryTerm : primaryTerm;
  const snippet = flavor.snippets.length > 0 ? flavor.snippets[n % flavor.snippets.length] ?? "" : "";
  return { bookLabel, primaryTerm, secondaryTerm, snippet };
}
