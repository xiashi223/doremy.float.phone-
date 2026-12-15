import { createOrGetSession, loadChatMessages, loadChatSessions, pushChatMessage, type ChatMessage } from "./chat-storage";
import { loadBoxState } from "./question-box-storage";

export type QuestionBoxSnapshot = {
  boxId: string;
  questionId: string;
  ownerName: string;
  question: string;
  answer?: { name: string; original: string; translated?: string };
};

const askedByUser = /^(?:嗯[,，]?|对[,，]?)?(?:(?:这(?:条|个)?(?:问题)?)?是)?我问的$/;
const answeredForCharacter = /^(?:这(?:条|个)?(?:回答)?是)?我(?:回答(?:了)?你(?:问的)?(?:那条|的(?:问题)?)?|回你(?:的|那条))的?$/;
const asksCharacter = /^(?:这(?:条|个)?(?:问题)?是)?你问的(?:吗|嘛|吧)?$/;

function plainLines(text: string): string[] {
  return text.split(/[\n|｜]/).map(line => line.replace(/[\s。！!？?]+$/g, "").trim());
}

/** 扫描私聊记录，核对用户与角色围绕提问箱卡片的“掉马认领”对话 */
export function findQuestionBoxConfirmations(
  messages: ChatMessage[],
  verify: (snapshot: QuestionBoxSnapshot, claim: "user-asked" | "character-asked") => boolean,
): Map<string, string> {
  const confirmsOwn = (line: string) => askedByUser.test(line) || /^(?:是|是的|对|对的|没错|被你猜中了|被你发现了)$/.test(line);
  const confirmations = new Map<string, string>();
  const cards = new Map<string, QuestionBoxSnapshot>();
  let active: QuestionBoxSnapshot | undefined;
  let pending: QuestionBoxSnapshot | undefined;

  const remember = (snapshot: QuestionBoxSnapshot, claim: "user-asked" | "character-asked", timestamp: string) => {
    const key = `${snapshot.boxId}/${snapshot.questionId}`;
    if (!confirmations.has(key) && verify(snapshot, claim)) confirmations.set(key, timestamp);
  };

  for (const message of messages) {
    if (message.isRetracted) continue;
    if (message.role === "user") {
      const snapshot = message.mediaType === "app_card" ? message.mediaData?.questionBoxSnapshot : undefined;
      if (snapshot) {
        cards.set(message.id, snapshot);
        active = snapshot;
        pending = undefined;
        continue;
      }
      const refId = message.mediaData?.quoteMessageId;
      const current = refId ? cards.get(refId) : active;
      active = undefined;
      pending = undefined;
      if (!current || (message.mediaType && message.mediaType !== "quote")) continue;
      const lines = plainLines(message.content);
      if (lines.some(line => askedByUser.test(line) && !/[?？]\s*$/.test(message.content))) {
        remember(current, "user-asked", message.createdAt);
      }
      if (current.answer && lines.some(line => answeredForCharacter.test(line)) && !/[?？]\s*$/.test(message.content)) {
        remember(current, "character-asked", message.createdAt);
      }
      if (lines.some(line => asksCharacter.test(line)) && /[?？吗嘛吧]\s*[?？]?\s*$/.test(message.content)) {
        pending = current;
      }
    } else if (message.role === "assistant") {
      active = undefined;
      const current = pending;
      pending = undefined;
      if (current && (!message.mediaType || message.mediaType === "quote") && plainLines(message.content).some(confirmsOwn) && !/[?？]\s*$/.test(message.content)) {
        remember(current, "character-asked", message.createdAt);
      }
    }
  }
  return confirmations;
}

/** 分享一条提问箱问答卡片到指定角色的私聊（带 questionBoxSnapshot 供掉马认领核验） */
export function shareQuestionBoxToChat(characterId: string, snapshot: QuestionBoxSnapshot): void {
  const session = createOrGetSession(characterId);
  const bodyLines = [
    `匿名提问：${snapshot.question}`,
    snapshot.answer
      ? `${snapshot.answer.name} 回答：${snapshot.answer.original}${snapshot.answer.translated && snapshot.answer.translated !== snapshot.answer.original ? `（${snapshot.answer.translated}）` : ""}`
      : "（暂未回答）",
  ];
  pushChatMessage({
    sessionId: session.id,
    role: "user",
    content: `[匿名提问箱] ${snapshot.question}`,
    mediaType: "app_card",
    mediaData: {
      appName: "匿名提问箱",
      appCardTitle: `${snapshot.ownerName}的提问箱`,
      appCardBody: bodyLines.join("\n"),
      questionBoxSnapshot: snapshot,
    },
  });
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId: session.id } }));
  }
}

export type QuestionBoxProjectionEntry = {
  id: string;
  timestamp: string;
  content: string;
  authorType: "user" | "character" | "npc";
};

const compact = (value: string, limit: number) => value.replace(/\s+/g, " ").trim().slice(0, limit);

/** 防剧透提问箱时间线投影：掉马前匿名，私聊核验认领后写入正式确认记忆 */
export function loadQuestionBoxProjectionEntries(
  characterId: string,
  options?: { afterTimestamp?: string },
): QuestionBoxProjectionEntry[] {
  const events: QuestionBoxProjectionEntry[] = [];
  const sessions = loadBoxState().sessions.filter(box => box.ownerId === "user" || box.ownerId === characterId);
  if (sessions.length === 0) return [];

  const boxes = new Map(sessions.map(box => [box.id, box]));
  const confirmations = new Map<string, string>();
  if (sessions.some(box => box.questions.some(q => q.senderId === (box.ownerId === "user" ? characterId : "user")))) {
    for (const chat of loadChatSessions()) {
      if (chat.isGroup || (chat.contactId !== characterId && chat.characterId !== characterId)) continue;
      const known = findQuestionBoxConfirmations(loadChatMessages(chat.id), (snapshot, claim) => {
        const box = boxes.get(snapshot.boxId);
        const question = box?.questions.find(row => row.id === snapshot.questionId && row.text === snapshot.question);
        if (!question) return false;
        return claim === "user-asked"
          ? box?.ownerId === characterId && question.senderId === "user"
          : box?.ownerId === "user" && question.senderId === characterId;
      });
      for (const [key, timestamp] of known) {
        if (!confirmations.has(key) || timestamp < confirmations.get(key)!) confirmations.set(key, timestamp);
      }
    }
  }

  const add = (id: string, time: number, content: string, authorType: QuestionBoxProjectionEntry["authorType"]) => {
    if (!Number.isFinite(time)) return;
    const timestamp = new Date(time).toISOString();
    if (!options?.afterTimestamp || timestamp > options.afterTimestamp) {
      events.push({ id, timestamp, content, authorType });
    }
  };

  for (const box of sessions) {
    if (box.ownerId === characterId) {
      add(`qbox_open:${box.id}`, box.startsAt, `[提问箱] 你开启了一期匿名提问箱${box.topic ? `，主题「${compact(box.topic, 80)}」` : ""}。`, "character");
    }
    for (const q of box.questions) {
      const confirmedAt = confirmations.get(`${box.id}/${q.id}`);
      if (confirmedAt) {
        const ownBox = box.ownerId === characterId;
        const qText = compact(q.text, 240);
        const aText = q.answer ? compact(q.answer.original, 360) : "";
        add(
          `qbox_confirmed:${q.id}`,
          Date.parse(confirmedAt),
          `[提问箱·已掉马] 你们在私聊确认了匿名提问身份：${ownBox ? "用户向你的提问箱提问" : "你向用户的提问箱提问"}“${qText}”${aText ? `；${ownBox ? "你回答" : "用户回答"}：“${aText}”` : ""}。`,
          ownBox ? "user" : "character",
        );
        continue;
      }
      if (box.ownerId === "user" && q.senderId === characterId) {
        add(`qbox_q:${q.id}`, q.createdAt, `[提问箱] 你匿名向用户的提问箱投了一条问题：“${compact(q.text, 240)}”。`, "character");
        if (q.answer) {
          add(`qbox_a:${q.id}`, q.answer.createdAt, `[提问箱] 用户回答了你匿名问的问题“${compact(q.text, 180)}”：“${compact(q.answer.original, 360)}”。`, "user");
        }
      }
      if (box.ownerId === characterId) {
        // 绝不泄露 senderId 给角色（即便是用户投的也不剧透）
        add(`qbox_q:${q.id}`, q.createdAt, `[提问箱] 你的提问箱收到一条匿名问题：“${compact(q.text, 240)}”（发问者身份未知）。`, "npc");
        if (q.answer) {
          add(`qbox_a:${q.id}`, q.answer.createdAt, `[提问箱] 你在提问箱回答了匿名问题“${compact(q.text, 180)}”：“${compact(q.answer.original, 360)}”。`, "character");
        }
      }
    }
  }
  return events.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}
