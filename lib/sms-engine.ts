import { loadCharacters } from "./character-storage";
import { sendLLMRequest } from "./chat-engine";
import { assemblePromptPayload, type LLMMessage } from "./llm-prompt-assembler";
import { loadApiConfigs, loadBindingConfig, loadPresets, loadRegexes, loadWorldBooks, resolveBinding, resolveUserIdentity } from "./settings-storage";
import type { RegexConfig, WorldBookConfig } from "./settings-types";
import type { ChatMessage } from "./chat-storage";
import { buildCharacterTimeContext } from "./character-time";
import { loadMemoryConfig } from "./memory-storage";
import { retrieveCoreMemoriesForPrompt, retrieveMemoriesForPrompt } from "./memory-service";
import { formatCoreMemories, formatLongTermMemories } from "./memory-injector";
import { prepareShortTermContext } from "./short-term-assembler";
import { getChatBlacklistStatus, type SmsAwareness, type SmsState, type SmsThread } from "./sms-storage";

const compact = (text: string, limit = 160) => text.replace(/\s+/g, " ").trim().slice(0, limit);

export type GeneratedSmsReply = {
  messages: Array<{ original: string; translated?: string }>;
  reactions?: Array<{ messageId: string; emoji: string }>;
  awareness?: SmsAwareness;
  suspicion?: string;
  block?: boolean;
  summary?: string;
};

export async function generateSmsReply(
  thread: SmsThread,
  state: SmsState,
  mode: "reply" | "summon" | "regenerate" = "reply",
  single = false,
): Promise<GeneratedSmsReply> {
  const character = loadCharacters().find(c => c.id === thread.characterId);
  if (!character) throw new Error("角色已不存在");

  const slot = resolveBinding(loadBindingConfig(), character.id, "chat");
  const apiConfigs = loadApiConfigs();
  const api = apiConfigs.find(x => x.id === slot.apiConfigId) ?? apiConfigs.find(x => x.apiKey?.trim()) ?? apiConfigs[0];
  if (!api) throw new Error("请先在「设置 → API 设置」中配置文字 API");

  const presets = loadPresets();
  const preset = (slot.presetId ? presets.find(x => x.id === slot.presetId) : null) ?? presets.find(x => x.builtIn) ?? null;
  const allWorldBooks = loadWorldBooks();
  const worldBooks = (slot.worldBookIds ?? []).map(id => allWorldBooks.find(x => x.id === id)).filter(Boolean) as WorldBookConfig[];
  const allRegexes = loadRegexes();
  const regexes = (slot.regexIds ?? []).map(id => allRegexes.find(x => x.id === id)).filter(Boolean) as RegexConfig[];

  const recent = state.messages.filter(m => m.threadId === thread.id && m.delivered);
  const isReal = thread.identityId === "real";
  const userIdentity = isReal ? resolveUserIdentity(character.id, "chat") : null;
  const userName = userIdentity?.name || "用户";
  const chatStat = isReal && mode !== "regenerate" ? getChatBlacklistStatus(character.id) : null;

  const historyMessages: ChatMessage[] = recent.slice(-24).map(m => ({
    id: m.id,
    sessionId: thread.id,
    role: m.direction === "outgoing" ? "user" : "assistant",
    status: "sent",
    content: `${m.direction === "outgoing" ? `来信[${m.id}]` : "我"}：${m.original}`,
    createdAt: new Date(m.createdAt).toISOString(),
  }));

  const memConfig = loadMemoryConfig();
  const prepared = prepareShortTermContext(character.id, "chat", {
    userName: isReal ? userName : "陌生号码",
    history: historyMessages,
  });
  const [longTerm, core] = await Promise.all([
    retrieveMemoriesForPrompt(character.id, prepared.wbActivationContext || character.name, memConfig).catch(() => []),
    retrieveCoreMemoriesForPrompt(character.id, memConfig).catch(() => []),
  ]);

  const prompt = assemblePromptPayload({
    character,
    userIdentity: isReal ? userIdentity : null,
    userName: isReal ? userName : "陌生号码",
    history: prepared.truncatedHistory,
    preset,
    worldBooks,
    regexes,
    appId: "chat",
    appTags: ["chat", "sms"],
    longTermMemories: formatLongTermMemories(longTerm),
    coreMemories: formatCoreMemories(core),
    worldBookActivationContext: prepared.wbActivationContext,
    recentBlocks: prepared.recentBlocks,
    unifiedRecentItems: prepared.unifiedRecentItems,
    timeContext: buildCharacterTimeContext(character.timeZone),
  });

  const knowledge = isReal
    ? `这是你已知的用户真实号码（用户称呼：${userName}）。${chatStat ? `主聊天室当前${chatStat.blocked ? "你已被用户拉黑，在主聊天室发消息会被拒收" : "可以正常联系"}。` : "重写仅依据当时的短信记录。"}`
    : `这是一个陌生/虚拟来信号码（${thread.number || "未知号码"}）。系统知道实际操作者，但你绝不知道！不要从系统的人设、共享记忆或数据库推断它必然属于用户。你目前的身份认知状态：${
        thread.awareness === "confirmed"
          ? "你已有充分证据确认是用户"
          : thread.awareness === "suspected"
            ? `你怀疑可能是用户但未确认（依据：${compact(thread.suspicion || "近期措辞", 80)}）`
            : "完全陌生（unknown）"
      }。只有本会话里的短信内容与你已知事实可作为线索；你可以试探、怀疑、误判、敷衍或直接屏蔽该号码。`;

  const modeInstruction = mode === "summon"
    ? "用户点击了召唤回复。通常请回复 1–3 条短信；如果本会话还没有新来信，就按人设与当前状态主动发一条短信开话题。"
    : mode === "regenerate"
      ? `你正在重写此前${single ? "单条" : "这一轮"}短信回复，仅依据截断到当时的记录。${single ? "只输出 1 条短信。" : "输出 1–3 条短信。"}`
      : "仅针对当前来信回复，可分成 1–3 条自然短消息；不想回也可令 send=false。";

  const instruction: LLMMessage = {
    role: "system",
    content: [
      "你正在虚拟手机的 SMS 信息 App 里收发普通短信。请完全按角色人设自由决定回复、沉默、试探或屏蔽当前号码。",
      knowledge,
      "防剧透铁律：记忆是你本人知道的事，不是当前陌生号码的身份凭证；在你自己凭借可见证据确认前，绝不可对陌生号码透漏用户的秘密或直接喊出用户身份。",
      `你的短信号码：${thread.characterNumber || "未设定"}。对方号码：${thread.number || "未知"}。`,
      `本号码你已知的关系摘要：${compact(thread.summary || "暂无", 300)}。`,
      modeInstruction,
      "只输出严格 JSON（不要 Markdown 代码块、不要动作描写或旁白）：",
      '{"send":true,"messages":[{"original":"角色原话","translated":"若原文非中文则附自然简体中文译文，中文则省略或留空"}],"reactions":[{"messageId":"来信方括号里的ID","emoji":"单个表情"}],"awareness":"unknown|suspected|confirmed","suspicion":"你怀疑或确认的可见线索(简短)","block":false,"summary":"仅基于你已知事实的短信关系摘要(150字内)"}',
      "reactions 可省略，偶尔对刚收到的用户短信贴 1 个合适表情即可，不要每次都贴。",
    ].join("\n"),
  };

  const raw = await sendLLMRequest(
    api,
    preset,
    [...prompt, instruction, { role: "user", content: mode === "regenerate" ? "重写刚才这次短信回复。" : "请生成这条短信的回应 JSON。" }],
    regexes,
    { characterName: character.name, userName: isReal ? userName : "陌生号码" },
    { appId: "chat", appTags: ["chat", "sms"], skipOutputRegex: true },
  );

  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) throw new Error("短信回复格式无效，请重试");
  const data = JSON.parse(match[0]) as Record<string, unknown>;

  const rawMsgs = data.send === false ? [] : (Array.isArray(data.messages) ? data.messages : []);
  const messages = rawMsgs
    .slice(0, single ? 1 : 3)
    .map((row: unknown) => {
      const r = (row && typeof row === "object" ? row : {}) as Record<string, unknown>;
      const original = String(r.original ?? "").trim().slice(0, 800);
      const translatedRaw = String(r.translated ?? "").trim().slice(0, 800);
      return {
        original,
        translated: translatedRaw && translatedRaw !== original ? translatedRaw : undefined,
      };
    })
    .filter(item => item.original.length > 0);

  const validTargets = new Set(recent.filter(m => m.direction === "outgoing").map(m => m.id));
  const reactions = (Array.isArray(data.reactions) ? data.reactions : [])
    .slice(0, 2)
    .map((row: unknown) => (row && typeof row === "object" ? row : {}) as Record<string, unknown>)
    .filter(r => validTargets.has(String(r.messageId)) && typeof r.emoji === "string" && r.emoji.trim().length > 0 && r.emoji.length < 16)
    .map(r => ({ messageId: String(r.messageId), emoji: String(r.emoji).trim() }));

  const awarenessRaw = String(data.awareness || "");
  const awareness: SmsAwareness | undefined =
    awarenessRaw === "unknown" || awarenessRaw === "suspected" || awarenessRaw === "confirmed"
      ? awarenessRaw
      : undefined;

  return {
    messages,
    reactions: reactions.length ? reactions : undefined,
    awareness,
    suspicion: typeof data.suspicion === "string" ? data.suspicion.trim().slice(0, 120) : undefined,
    block: data.block === true,
    summary: typeof data.summary === "string" ? data.summary.trim().slice(0, 350) : undefined,
  };
}
