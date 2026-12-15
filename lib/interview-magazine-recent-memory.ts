import { kvGet, kvSet, registerKvMigration } from "./kv-db";
import { prepareShortTermContext } from "./short-term-assembler";
import { INTERVIEW_MAGAZINE_APP_ID } from "./interview-magazine-types";

export const INTERVIEW_PER_CHARACTER_IDENTITY_ID = "__per_character__" as const;

const INTERVIEW_OPTIONS_KEY = "ai_phone_interview_magazine_options_v1";
registerKvMigration(INTERVIEW_OPTIONS_KEY);

export type InterviewRuntimeOptions = {
  /** 是否默认接入角色最近短期记忆（默认 true） */
  includeRecentMemory: boolean;
  /** 多人访谈是否启用并行流式同台作答（默认 true） */
  parallelStreaming: boolean;
};

export const DEFAULT_INTERVIEW_RUNTIME_OPTIONS: InterviewRuntimeOptions = {
  includeRecentMemory: true,
  parallelStreaming: true,
};

export function loadInterviewRuntimeOptions(): InterviewRuntimeOptions {
  if (typeof window === "undefined") return { ...DEFAULT_INTERVIEW_RUNTIME_OPTIONS };
  try {
    const raw = kvGet(INTERVIEW_OPTIONS_KEY);
    if (!raw) return { ...DEFAULT_INTERVIEW_RUNTIME_OPTIONS };
    const parsed = JSON.parse(raw) as Partial<InterviewRuntimeOptions>;
    return {
      includeRecentMemory: parsed.includeRecentMemory !== false,
      parallelStreaming: parsed.parallelStreaming !== false,
    };
  } catch {
    return { ...DEFAULT_INTERVIEW_RUNTIME_OPTIONS };
  }
}

export function saveInterviewRuntimeOptions(patch: Partial<InterviewRuntimeOptions>): InterviewRuntimeOptions {
  const next: InterviewRuntimeOptions = {
    ...loadInterviewRuntimeOptions(),
    ...patch,
  };
  kvSet(INTERVIEW_OPTIONS_KEY, JSON.stringify(next));
  return next;
}

export function buildGuestRecentMemorySnippet(
  characterId: string,
  characterName: string,
  userName: string,
  enabled = true,
): string {
  void characterName;
  if (!enabled || typeof window === "undefined") return "";
  try {
    const ctx = prepareShortTermContext(characterId, INTERVIEW_MAGAZINE_APP_ID, {
      userName: userName || "用户",
    });
    const lines = ctx.unifiedRecentItems
      .filter((item): item is Extract<typeof item, { kind: "event" }> => item.kind === "event")
      .map((item) => item.text.trim())
      .filter(Boolean)
      .slice(-18);
    if (lines.length === 0) return "";
    return lines.join("\n").slice(-3600);
  } catch {
    return "";
  }
}
