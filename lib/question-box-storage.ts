import { kvGet, kvSet, registerKvMigration } from "./kv-db";

const KEY = "ai_phone_question_box_v2";
registerKvMigration(KEY);

export const QUESTION_BOX_UPDATED_EVENT = "question-box-updated";

export type BoxQuestion = {
  id: string;
  recipientId: string;
  /** 仅后台留存用于私聊掉马认领核验，前端和角色提示词绝不透传 */
  senderId?: string;
  senderName: string;
  text: string;
  createdAt: number;
  answer?: {
    original: string;
    translated?: string;
    createdAt: number;
  };
};

export type BoxProfile = {
  nickname?: string;
  avatarUrl?: string;
  coverUrl?: string;
};

export type BoxTopicMode = "custom" | "persona" | "free";

export type BoxSession = {
  id: string;
  ownerId: string; // "user" | characterId
  startsAt: number;
  endsAt: number;
  topicMode: BoxTopicMode;
  topic: string;
  maxQuestions: number;
  participantIds?: string[];
  lastArrivalAt: number;
  questions: BoxQuestion[];
  profileSnapshot: BoxProfile;
};

export type BoxState = {
  sessions: BoxSession[];
  profiles: Record<string, BoxProfile>;
};

export const newBoxId = () => `qb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
export const emptyBoxState = (): BoxState => ({ sessions: [], profiles: {} });

export function loadBoxState(): BoxState {
  if (typeof window === "undefined") return emptyBoxState();
  try {
    const raw = kvGet(KEY);
    if (!raw) return emptyBoxState();
    const parsed = JSON.parse(raw) as Partial<BoxState>;
    return {
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      profiles: parsed.profiles && typeof parsed.profiles === "object" && !Array.isArray(parsed.profiles) ? parsed.profiles : {},
    };
  } catch {
    return emptyBoxState();
  }
}

export function saveBoxState(state: BoxState): void {
  if (typeof window === "undefined") return;
  kvSet(KEY, JSON.stringify(state));
  window.dispatchEvent(new Event(QUESTION_BOX_UPDATED_EVENT));
}
