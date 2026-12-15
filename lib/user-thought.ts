import type { ChatMessage } from "./chat-storage";

/** 判断是否为用户心声气泡消息 */
export function isUserThoughtMessage(msg: Pick<ChatMessage, "mediaType">): boolean {
    return msg.mediaType === "user_thought";
}

/** 判断该条用户心声是否仅自己可见（不传入 AI 上下文） */
export function isUserThoughtSecret(msg: Pick<ChatMessage, "mediaData">): boolean {
    return msg.mediaData?.thoughtSecret === true;
}

/** 格式化用户心声供 LLM 历史上下文使用 */
export function formatUserThoughtForHistory(msg: ChatMessage, userName: string): string {
    if (isUserThoughtSecret(msg)) return "";
    const text = (msg.content || msg.mediaData?.label || "").trim();
    if (!text) return "";
    return `[${userName}的内心独白（未说出口的心声）：${text}]`;
}

/** 会话列表预览文案 */
export function formatUserThoughtPreview(msg: Pick<ChatMessage, "content" | "mediaData">): string {
    const text = (msg.content || msg.mediaData?.label || "").trim();
    return text ? `💭 ${text}` : "💭 [心声]";
}

/** 兼容用户手打 [心声:...] / （心声：...）语法：提取心声正文，不匹配返回 null */
export function parseExplicitUserThoughtSyntax(raw: string): string | null {
    const trimmed = raw.trim();
    const bracket = trimmed.match(/^\[(?:心声|内心独白|内心)[：:]\s*([\s\S]+?)\]$/);
    if (bracket?.[1]?.trim()) return bracket[1].trim();
    const paren = trimmed.match(/^[（(](?:心声|内心独白|内心)[：:]\s*([\s\S]+?)[）)]$/);
    if (paren?.[1]?.trim()) return paren[1].trim();
    return null;
}
