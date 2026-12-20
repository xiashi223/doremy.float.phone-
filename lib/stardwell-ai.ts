// 栖星第二期 · 统一 AI 叙事调取服务（全部显式手动触发或勾选后才调用，默认 0 Token）。
// 复用仓库现有 simpleLLMCall、loadApiConfigs/resolveBinding 与 estimateTokens。

import { simpleLLMCall } from "./api-helpers";
import type { Character } from "./character-types";
import { loadApiConfigs, loadBindingConfig, resolveBinding } from "./settings-storage";
import { estimateMessagesTokens } from "./token-counter";
import type { ApiConfig } from "./settings-types";

export type StardwellAiApiOption = {
  id: string;
  name: string;
  model: string;
  provider: string;
};

export function listAvailableStardwellApis(): StardwellAiApiOption[] {
  if (typeof window === "undefined") return [];
  try {
    return loadApiConfigs()
      .filter(c => Boolean(c.apiKey?.trim() && c.defaultModel?.trim()))
      .map(c => ({
        id: c.id,
        name: c.name || c.defaultModel || "未命名配置",
        model: c.defaultModel || "",
        provider: c.provider || "Custom",
      }));
  } catch {
    return [];
  }
}

export function resolveStardwellApiConfig(characterId?: string, preferredConfigId?: string): ApiConfig | null {
  if (typeof window === "undefined") return null;
  try {
    const configs = loadApiConfigs();
    const usable = configs.filter(c => Boolean(c.apiKey?.trim() && c.defaultModel?.trim()));
    if (usable.length === 0) return null;

    if (preferredConfigId) {
      const explicit = usable.find(c => c.id === preferredConfigId);
      if (explicit) return explicit;
    }

    const bindings = loadBindingConfig();
    const chatBinding = characterId ? resolveBinding(bindings, characterId, "chat") : null;
    const candidateId = chatBinding?.apiConfigId || bindings.globalDefaults.apiConfigId;
    return usable.find(c => c.id === candidateId) ?? usable[0] ?? null;
  } catch {
    return null;
  }
}

function buildBistroReviewMessages(input: {
  mode: "drink" | "dessert";
  title: string;
  ingredientsText: string;
  techniqueLabel: string;
  notesText: string;
  quoteText?: string;
  eventText?: string;
  characters: Character[];
  pairingHint?: string;
}): Array<{ role: string; content: string }> {
  const kindLabel = input.mode === "drink" ? "特饮" : "甜点";
  const isMulti = input.characters.length > 1;
  const charBlock = input.characters
    .slice(0, 4)
    .map(c => `- ${c.name}｜性格：${(c.personality || "自然").slice(0, 60)}｜人设摘录：${(c.briefPersona || c.persona || "无").slice(0, 180)}`)
    .join("\n");

  const system = [
    "你正在为 AI 虚拟手机内置应用「栖星茶歇」撰写角色视角的品鉴评语。",
    isMulti
      ? "这是多人共居茶歇，请让参与的每位角色各说一句简短、符合各自性格口吻的品鉴短评（格式：「角色名：评语」换行分隔），不要写多余旁白。"
      : "请直接用该角色第一人称口吻写一段 60~140 字的品鉴短评，细腻有画面感，贴合TA的性格与这杯/这份作品的风味。",
    "不要出现 JSON、标题、Markdown 加粗、时间戳或系统提示词。",
  ].join("\n");

  const user = [
    `品类：${kindLabel}「${input.title}」`,
    `原料与基底：${input.ingredientsText}`,
    `制作手法：${input.techniqueLabel}`,
    `风味层次：${input.notesText}`,
    input.eventText ? `调制小状况：${input.eventText}` : "",
    input.quoteText ? `入酒/夹心题词：「${input.quoteText}」` : "",
    input.pairingHint ? `茶歇搭配：${input.pairingHint}` : "",
    `参与角色：\n${charBlock}`,
  ].filter(Boolean).join("\n");

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

export function estimateBistroReviewTokens(input: Parameters<typeof buildBistroReviewMessages>[0]): number {
  return estimateMessagesTokens(buildBistroReviewMessages(input)) + 240;
}

export async function generateBistroAiReview(input: Parameters<typeof buildBistroReviewMessages>[0] & {
  apiConfigId?: string;
  signal?: AbortSignal;
}): Promise<{ text: string; model: string; error?: string }> {
  const config = resolveStardwellApiConfig(input.characters[0]?.id, input.apiConfigId);
  if (!config) {
    return { text: "", model: "", error: "尚未配置可用的文本 API（设置 → API 设置）" };
  }
  const messages = buildBistroReviewMessages(input);
  const res = await simpleLLMCall(config, messages, {
    temperature: 0.85,
    max_tokens: input.characters.length > 1 ? 650 : 420,
    signal: input.signal,
    label: "栖星茶歇评语",
  });
  if (!res.content) {
    return { text: "", model: config.defaultModel || "", error: res.error || "生成失败，请稍后重试" };
  }
  return { text: res.content.trim(), model: config.defaultModel || "" };
}

function buildRingSummaryMessages(input: {
  planetName: string;
  characterName: string;
  characterPersona?: string;
  style: "chronicle" | "tavern";
  daysLabel: string;
  statsText: string;
  recentQuotes: string[];
  recentFavorites: string[];
  worldBookHint?: string;
}): Array<{ role: string; content: string }> {
  const styleGuide = input.style === "tavern"
    ? "请以「星环酒馆掌柜/守灯人」的温暖随笔口吻写一份近期的对话与星历随笔周报，自然穿插一两句灯火与夜色意象，篇幅约 320~460 字，分 3 段。"
    : "请以「星历编年史记录者」的克制细腻口吻写一份星球城市编年史，篇幅约 320~460 字，分 3 段，温柔记录这段日子的潮汐、灯火与停驻。";

  const system = [
    "你是 AI 虚拟手机「栖星」的叙事记录者。",
    styleGuide,
    "只基于下面给出的真实统计、语录片段与收藏发挥，不要编造不存在的重大冲突，不要输出 Markdown 标题、项目符号或时间戳。",
  ].join("\n");

  const user = [
    `星球：${input.planetName}（角色：${input.characterName}）`,
    input.characterPersona ? `角色气质参考：${input.characterPersona.slice(0, 220)}` : "",
    `统计周期：${input.daysLabel}`,
    `真实统计：${input.statsText}`,
    input.worldBookHint ? `已装配世界书风味：${input.worldBookHint}` : "",
    input.recentFavorites.length > 0
      ? `近期收藏片段：\n${input.recentFavorites.slice(0, 4).map(s => `- ${s.slice(0, 100)}`).join("\n")}`
      : "近期收藏片段：暂无新收藏",
    input.recentQuotes.length > 0
      ? `近期对话抽样：\n${input.recentQuotes.slice(0, 6).map(s => `- ${s.slice(0, 90)}`).join("\n")}`
      : "近期对话抽样：暂无新消息",
  ].filter(Boolean).join("\n\n");

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

export function estimateRingSummaryTokens(input: Parameters<typeof buildRingSummaryMessages>[0]): number {
  return estimateMessagesTokens(buildRingSummaryMessages(input)) + 520;
}

export async function generateRingSummaryAi(input: Parameters<typeof buildRingSummaryMessages>[0] & {
  characterId?: string;
  apiConfigId?: string;
  signal?: AbortSignal;
}): Promise<{ text: string; model: string; error?: string }> {
  const config = resolveStardwellApiConfig(input.characterId, input.apiConfigId);
  if (!config) {
    return { text: "", model: "", error: "尚未配置可用的文本 API（设置 → API 设置）" };
  }
  const messages = buildRingSummaryMessages(input);
  const res = await simpleLLMCall(config, messages, {
    temperature: 0.8,
    max_tokens: 900,
    signal: input.signal,
    label: "栖星星环总结",
  });
  if (!res.content) {
    return { text: "", model: config.defaultModel || "", error: res.error || "生成失败，请稍后重试" };
  }
  return { text: res.content.trim(), model: config.defaultModel || "" };
}

function buildWorldEventMessages(input: {
  planetName: string;
  districtName: string;
  weatherText: string;
  solarTermText: string;
  metricsText: string;
  customSpriteLabel?: string;
  worldBookLabel?: string;
  worldBookSnippet?: string;
  worldBookTerms?: string[];
  previousTitles?: string[];
}): Array<{ role: string; content: string }> {
  const system = [
    "你是 AI 虚拟手机「栖星」的城邦观察员。请为指定城区写一则全新的、不与过往重复的日常奇闻。",
    "严格输出两段结构：第一行写「标题：不超过14字的标题」，第二行写「摘要：35字以内」，空一行后写正文（340~500 字，分 3~4 段，温柔细腻有画面感，不写宏大灾难与惩罚）。",
    "不要输出 Markdown 标记、代码块或 JSON。",
  ].join("\n");

  const user = [
    `星球：${input.planetName}${input.customSpriteLabel ? `（当前以「${input.customSpriteLabel}」的像素形态悬浮于云间）` : ""}`,
    `城区：${input.districtName}`,
    `节气与天气：${input.solarTermText} · ${input.weatherText}`,
    `城邦读数：${input.metricsText}`,
    input.worldBookLabel ? `已勾选世界书：《${input.worldBookLabel}》` : "未装配世界书",
    input.worldBookTerms?.length ? `可自然融入的词条：${input.worldBookTerms.slice(0, 6).join("、")}` : "",
    input.worldBookSnippet ? `世界书短句参考：${input.worldBookSnippet}` : "",
    input.previousTitles?.length ? `请避开这些已出现过的标题与套路：${input.previousTitles.slice(0, 8).join(" / ")}` : "",
  ].filter(Boolean).join("\n");

  return [
    { role: "system", content: system },
    { role: "user", content: user },
  ];
}

export function estimateWorldEventTokens(input: Parameters<typeof buildWorldEventMessages>[0]): number {
  return estimateMessagesTokens(buildWorldEventMessages(input)) + 600;
}

export async function generateWorldEventAi(input: Parameters<typeof buildWorldEventMessages>[0] & {
  characterId?: string;
  apiConfigId?: string;
  signal?: AbortSignal;
}): Promise<{ title: string; summary: string; expandedDetail: string; model: string; error?: string }> {
  const config = resolveStardwellApiConfig(input.characterId, input.apiConfigId);
  if (!config) {
    return { title: "", summary: "", expandedDetail: "", model: "", error: "尚未配置可用的文本 API（设置 → API 设置）" };
  }
  const messages = buildWorldEventMessages(input);
  const res = await simpleLLMCall(config, messages, {
    temperature: 0.92,
    max_tokens: 1000,
    signal: input.signal,
    label: "栖星世界推演",
  });
  if (!res.content) {
    return { title: "", summary: "", expandedDetail: "", model: config.defaultModel || "", error: res.error || "生成失败" };
  }
  const raw = res.content.trim();
  const titleMatch = raw.match(/^标题[:：]\s*(.+)$/m);
  const summaryMatch = raw.match(/^摘要[:：]\s*(.+)$/m);
  const title = (titleMatch?.[1] || `${input.districtName}新事`).trim().slice(0, 24);
  const body = raw
    .replace(/^标题[:：].*$/m, "")
    .replace(/^摘要[:：].*$/m, "")
    .trim();
  const summary = (summaryMatch?.[1] || body.replace(/\s+/g, " ").slice(0, 42)).trim();
  return {
    title,
    summary,
    expandedDetail: body || raw,
    model: config.defaultModel || "",
  };
}
