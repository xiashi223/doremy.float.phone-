import { loadCharacters } from "./character-storage";
import { ChatEngineError, sendLLMRequest } from "./chat-engine";
import { assemblePromptPayload, type LLMMessage } from "./llm-prompt-assembler";
import { loadApiConfigs, loadBindingConfig, loadPresets, loadRegexes, loadWorldBooks, resolveBinding, resolveUserIdentity } from "./settings-storage";
import type { RegexConfig, WorldBookConfig } from "./settings-types";
import { loadMemoryConfig } from "./memory-storage";
import { retrieveCoreMemoriesForPrompt, retrieveMemoriesForPrompt } from "./memory-service";
import { formatCoreMemories, formatLongTermMemories } from "./memory-injector";
import { prepareShortTermContext } from "./short-term-assembler";
import { loadCharacterDiaryStyle } from "./diary-translation";
import type { ExchangeDiaryBook } from "./diary-exchange-storage";

export type GeneratedExchangeTurn = {
  title: string;
  mood: string;
  weather: string;
  body: string;
};

export async function generateExchangeDiaryTurn(book: ExchangeDiaryBook): Promise<GeneratedExchangeTurn> {
  const character = loadCharacters().find(item => item.id === book.characterId);
  if (!character) throw new ChatEngineError("找不到交换日记对应的角色。");

  const bindings = loadBindingConfig();
  const slot = resolveBinding(bindings, character.id, "diary");
  const apiConfigs = loadApiConfigs();
  const apiConfig = apiConfigs.find(item => item.id === slot.apiConfigId) ?? apiConfigs.find(item => item.apiKey?.trim()) ?? apiConfigs[0];
  if (!apiConfig) throw new ChatEngineError("请先配置可用的文字 API。");

  const presets = loadPresets();
  const preset = (slot.presetId ? presets.find(item => item.id === slot.presetId) : null) ?? presets.find(item => item.builtIn) ?? null;
  const allWorldBooks = loadWorldBooks();
  const worldBooks = (slot.worldBookIds || []).map(id => allWorldBooks.find(item => item.id === id)).filter(Boolean) as WorldBookConfig[];
  const allRegexes = loadRegexes();
  const regexes = (slot.regexIds || []).map(id => allRegexes.find(item => item.id === id)).filter(Boolean) as RegexConfig[];

  const userIdentity = resolveUserIdentity(character.id, "diary");
  const userName = userIdentity?.name ?? "用户";
  const memConfig = loadMemoryConfig();
  const prepared = prepareShortTermContext(character.id, "diary", { history: [] });
  const [memories, coreMemories] = await Promise.all([
    retrieveMemoriesForPrompt(character.id, prepared.wbActivationContext, memConfig).catch(() => []),
    retrieveCoreMemoriesForPrompt(character.id, memConfig).catch(() => []),
  ]);

  const baseMessages = assemblePromptPayload({
    character,
    history: [],
    preset,
    worldBooks,
    regexes,
    userIdentity,
    appId: "diary",
    appTags: ["diary", "entries"],
    longTermMemories: formatLongTermMemories(memories),
    coreMemories: formatCoreMemories(coreMemories),
    worldBookActivationContext: prepared.wbActivationContext,
    recentBlocks: prepared.recentBlocks,
    unifiedRecentItems: prepared.unifiedRecentItems,
  });

  const styleHint = loadCharacterDiaryStyle(character.id);
  const recentEntries = book.entries.slice(-8).map((entry, idx) => [
    `第 ${book.entries.length - Math.min(8, book.entries.length) + idx + 1} 篇（${entry.dateLabel} · ${entry.author === "user" ? userName : character.name}）`,
    entry.title ? `标题：${entry.title}` : "",
    entry.body,
  ].filter(Boolean).join("\n")).join("\n\n---\n\n");

  const instruction = [
    `你正在和${userName}合写一本纸质交换日记《${book.title}》${book.description ? `（${book.description}）` : ""}。`,
    styleHint ? `【角色专属日记风格】${styleHint}` : "",
    recentEntries
      ? `以下是这本交换日记最近的往来记录，请自然回应对方刚写的内容，并分享你自己的近况或心里话：\n\n${recentEntries}`
      : `这本交换日记刚翻开第一页，请由你先写下给${userName}的开篇一页。`,
    "",
    "只输出一个合法 JSON 对象，格式严格为：",
    '{"title":"简短标题","mood":"心情两三字","weather":"天气两三字","body":"正文（2到5段，自然分段，第一人称，像真实手写交换日记）"}',
    "不要输出 Markdown 代码块或其他解释文字。",
  ].filter(Boolean).join("\n");

  const messages: LLMMessage[] = [
    ...baseMessages,
    { role: "user", content: instruction },
  ];

  const raw = await sendLLMRequest(
    apiConfig,
    preset,
    messages,
    regexes,
    { characterName: `交换日记:${character.name}`, userName },
    { appId: "diary", appTags: ["diary", "entries"], skipOutputRegex: true },
  );

  const match = raw.match(/\{[\s\S]*\}/);
  if (match) {
    try {
      const obj = JSON.parse(match[0]) as Record<string, unknown>;
      const body = typeof obj.body === "string" ? obj.body.trim() : "";
      if (body) {
        return {
          title: typeof obj.title === "string" && obj.title.trim() ? obj.title.trim().slice(0, 80) : "写给你的这一页",
          mood: typeof obj.mood === "string" ? obj.mood.trim().slice(0, 30) : "",
          weather: typeof obj.weather === "string" ? obj.weather.trim().slice(0, 30) : "",
          body: body.slice(0, 4000),
        };
      }
    } catch { /* fallback */ }
  }
  const fallback = raw.replace(/^```(?:json)?\s*|```$/g, "").trim();
  if (!fallback) throw new ChatEngineError("角色这次没有写出有效内容，请重试。");
  return { title: "写给你的这一页", mood: "", weather: "", body: fallback.slice(0, 4000) };
}
