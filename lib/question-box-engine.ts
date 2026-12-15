import { loadCharacters } from "./character-storage";
import { sendLLMRequest } from "./chat-engine";
import { loadApiConfigs, loadBindingConfig, loadPresets, loadWorldBooks, resolveBinding, resolveUserIdentity } from "./settings-storage";
import { loadMemoryConfig } from "./memory-storage";
import { retrieveCoreMemoriesForPrompt, retrieveMemoriesForPrompt } from "./memory-service";
import { formatCoreMemories, formatLongTermMemories } from "./memory-injector";
import { prepareShortTermContext } from "./short-term-assembler";
import { newBoxId, type BoxQuestion, type BoxSession } from "./question-box-storage";

const clean = (v: unknown, limit = 700) => (typeof v === "string" ? v.trim().slice(0, limit) : "");

function parseJsonObject(raw: string): Record<string, unknown> {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("生成格式无效，请重试。");
  return JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
}

async function callBoxLLM(systemPrompt: string, characterId?: string, publicOnly = false) {
  const slot = resolveBinding(loadBindingConfig(), characterId, "chat");
  const configs = loadApiConfigs();
  const api = configs.find(row => row.id === slot.apiConfigId) ?? configs.find(row => row.apiKey?.trim()) ?? configs[0];
  if (!api?.apiKey?.trim()) throw new Error("请先在「设置 → API 设置」中配置文字 API。");
  const preset = loadPresets().find(row => row.id === slot.presetId) ?? null;
  const world = loadWorldBooks()
    .filter(row => slot.worldBookIds?.includes(row.id))
    .map(row => `${row.name}：${row.entries.filter(e => !e.disable).map(e => e.content).join("；")}`)
    .join("\n")
    .slice(0, 3500);

  let memoryBlock = "";
  if (characterId && !publicOnly) {
    const shortTerm = prepareShortTermContext(characterId, "chat", { history: [] });
    const memConfig = loadMemoryConfig();
    const [longTerm, core] = await Promise.all([
      retrieveMemoriesForPrompt(characterId, shortTerm.wbActivationContext || systemPrompt, memConfig).catch(() => []),
      retrieveCoreMemoriesForPrompt(characterId, memConfig).catch(() => []),
    ]);
    memoryBlock = [
      ...(shortTerm.recentBlocks || []).filter(b => b.content).map(b => b.content),
      core.length ? formatCoreMemories(core) : "",
      longTerm.length ? formatLongTermMemories(longTerm) : "",
    ].filter(Boolean).join("\n").slice(-8000);
  }

  const raw = await sendLLMRequest(
    api,
    preset,
    [
      {
        role: "system",
        content: [
          systemPrompt,
          world ? `相关世界书：${world}` : "",
          memoryBlock ? `角色近期经历及记忆（仅供理解角色，绝不能用来识破匿名提问者）：\n${memoryBlock}` : "",
          "只输出合法 JSON，不要输出 Markdown 代码块或任何多余文字。",
        ].filter(Boolean).join("\n"),
      },
      { role: "user", content: "生成这次内容。" },
    ],
    [],
    undefined,
    { appId: "chat", appTags: ["question_box"], skipOutputRegex: true },
  );
  return parseJsonObject(raw);
}

function parseBoxAnswers(value: unknown, pending: BoxQuestion[]): Array<{ id: string; original: string; translated?: string }> {
  const rows = Array.isArray(value) ? value : [];
  const seen = new Set<string>();
  const results: Array<{ id: string; original: string; translated?: string }> = [];
  for (const item of rows) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const id = typeof r.id === "string" ? r.id : "";
    const original = clean(r.original, 1400);
    const translated = clean(r.translated, 1600);
    if (!pending.some(q => q.id === id) || seen.has(id) || !original) continue;
    seen.add(id);
    results.push({ id, original, translated: translated && translated !== original ? translated : undefined });
  }
  return results;
}

/** 刷新提问箱：生成一批匿名问题（用户箱子可混入指定/随机角色 + 路人；角色箱子由路人提问并可顺带挑答旧题） */
export async function generateBoxRefresh(
  session: BoxSession,
  count: number,
  includeAnswers = true,
): Promise<{
  questions: BoxQuestion[];
  answers: Array<{ id: string; original: string; translated?: string }>;
  topic: string;
}> {
  const safeCount = Math.max(1, Math.min(8, Math.round(count) || 3));
  const pending = includeAnswers && session.ownerId !== "user"
    ? session.questions.filter(q => !q.answer).slice(-12)
    : [];
  const chooseTopic = includeAnswers && session.ownerId !== "user" && session.topicMode === "persona" && !session.topic;
  const available = loadCharacters();
  const owner = session.ownerId === "user" ? null : available.find(c => c.id === session.ownerId) ?? null;
  const user = resolveUserIdentity(session.ownerId === "user" ? undefined : session.ownerId, "chat");

  const candidates = session.ownerId === "user"
    ? (session.participantIds && session.participantIds.length > 0
        ? available.filter(c => session.participantIds?.includes(c.id))
        : [...available].sort(() => Math.random() - 0.5).slice(0, Math.min(3, available.length)))
    : [];

  const roster = candidates
    .map(c => `${c.id}=${c.name}：${(c.persona || c.personality || "").replace(/\s+/g, " ").slice(0, 360)}`)
    .join("\n");
  const previous = session.questions.slice(-14).map(q => q.text).join("；");
  const topicLine = session.topic ? `本期主题「${session.topic}」，问题围绕主题但角度多样。` : "没有指定主题，问题题材自然多样。";
  const recipient = session.ownerId === "user"
    ? `用户（${user?.name || "我"}）。简介：${[user?.bio, user?.customSettings].filter(Boolean).join("；").slice(0, 500) || "普通日常"}。候选熟人角色（允许部分由熟人匿名偷问，也允许陌生路人提问）：\n${roster || "无候选角色，仅由路人提问"}`
    : `${owner?.name || "角色"}。人设：${(owner?.persona || "").slice(0, 1500)}。只能由陌生路人匿名提问，不能代替用户提问。`;

  const prompt = [
    `你在为一期开放中的匿名提问箱新增 ${safeCount} 条匿名问题。`,
    `收件人：${recipient}`,
    topicLine,
    previous ? `已有问题（避免重复）：${previous}` : "",
    "问题应口语化、有日常感/八卦感/玩笑或尖锐发问，避免千篇一律的夸赞。所有问题均为匿名，绝不在正文中暴露发问者姓名。",
    session.ownerId === "user"
      ? "若某条问题由候选熟人角色匿名提出，senderId 填该角色准确 ID；若是陌生路人，senderId 填空字符串。"
      : "全部问题的 senderId 均填空字符串。",
    chooseTopic ? "先按收件人性格起一个 4–16 字中文主题填入 topic，再围绕它出题。" : "",
    pending.length ? `收件人角色也可选答 0 道或多道旧题（只看问题文本，严禁推断真实发问者；非中文原文请附简体中文 translated）。待答题：${JSON.stringify(pending.map(q => ({ id: q.id, text: q.text })))}` : "",
    '严格输出 JSON：{"topic":"","questions":[{"text":"中文问题正文","senderId":""}],"answers":[{"id":"旧题ID","original":"回答原话","translated":"若外语则填简体中文译文"}]}',
  ].filter(Boolean).join("\n");

  const data = await callBoxLLM(prompt, session.ownerId === "user" ? undefined : session.ownerId, true);
  const rawQuestions = Array.isArray(data.questions) ? data.questions : [];
  const questions: BoxQuestion[] = [];
  for (const item of rawQuestions) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const text = clean(row.text, 500);
    if (!text) continue;
    const matchedChar = candidates.find(c => c.id === row.senderId);
    questions.push({
      id: newBoxId(),
      recipientId: session.ownerId,
      senderId: matchedChar?.id,
      senderName: "匿名",
      text,
      createdAt: Date.now(),
    });
  }
  const generatedTopic = clean(data.topic, 36);
  return {
    questions,
    answers: parseBoxAnswers(data.answers, pending),
    topic: chooseTopic && generatedTopic ? generatedTopic : session.topic,
  };
}

/** 让角色查看自己的提问箱并自由挑答（不剧透 senderId，允许挑着答/敷衍/接梗/猜测/不答） */
export async function generateBoxAnswers(
  session: BoxSession,
  requireAtLeastOne = true,
): Promise<Array<{ id: string; original: string; translated?: string }>> {
  const char = loadCharacters().find(c => c.id === session.ownerId);
  if (!char) throw new Error("找不到该角色。");
  const pending = session.questions.filter(q => !q.answer).slice(-15);
  if (pending.length === 0) return [];
  const list = pending.map(q => ({ id: q.id, text: q.text, askedAt: new Date(q.createdAt).toISOString() }));
  const prompt = [
    `你是角色 ${char.name}，正在翻看自己匿名提问箱里的待回答问题。`,
    `人设：${(char.persona || "").slice(0, 3200)}`,
    "你可以按人设和当下心情自由挑答：认真答、接梗、敷衍、回避或猜测是谁都行，不要求全答。",
    "防剧透铁律：所有发问者均匿名，你不知道后台谁发的，只能根据措辞瞎猜，绝不能断言知道发问者身份。",
    `待回答问题列表：${JSON.stringify(list)}`,
    '若角色使用外语，original 写原语言、translated 写自然简体中文译文；若中文则 translated 留空或与 original 相同。',
    `严格输出 JSON：{"answers":[{"id":"问题ID","original":"回答原话","translated":"简体中文译文"}]}。${requireAtLeastOne ? "本次请至少挑选 1 道最感兴趣的问题作答。" : "不想答可输出空数组。"}`,
  ].join("\n");
  const data = await callBoxLLM(prompt, char.id, false);
  return parseBoxAnswers(data.answers, pending);
}
