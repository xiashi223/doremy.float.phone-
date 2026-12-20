"use client";

import { kvGet, kvSet, registerKvMigration } from "./kv-db";

export const AUTONOMOUS_WAKE_CONFIG_KEY = "ai_phone_autonomous_wake_bridge_v1";
export const AUTONOMOUS_WAKE_LOGS_KEY = "ai_phone_autonomous_wake_logs_v1";
export const AUTONOMOUS_WAKE_UPDATED_EVENT = "autonomous-wake-bridge-updated";

registerKvMigration(AUTONOMOUS_WAKE_CONFIG_KEY);
registerKvMigration(AUTONOMOUS_WAKE_LOGS_KEY);

export type AutonomousWakePermissionKey =
    | "use_toolbox"
    | "create_tools"
    | "play_mcp"
    | "send_message"
    | "phone_beautify"
    | "real_phone_push"
    | "self_reschedule";

export type AutonomousWakePermissions = Record<AutonomousWakePermissionKey, boolean>;

export const AUTONOMOUS_WAKE_PERMISSION_META: Array<{
    key: AutonomousWakePermissionKey;
    label: string;
    desc: string;
}> = [
    { key: "send_message", label: "主动发消息", desc: "唤醒后可向你的私聊发送消息" },
    { key: "real_phone_push", label: "真实手机留言推送", desc: "允许更新安卓桌面小组件并发送系统通知/横幅留言" },
    { key: "use_toolbox", label: "使用工具箱工具", desc: "允许调用内置（天气/搜索/查看网页）、REST / 组合工具及 AI 自建独立能力卡片" },
    { key: "create_tools", label: "创建与修改工具", desc: "允许通过工具箱管理创建、更新或启停 AI 工具与独立能力" },
    { key: "play_mcp", label: "发现与游玩 MCP", desc: "允许刷新工具目录并调用已启用的 MCP 服务器工具" },
    { key: "phone_beautify", label: "查看与布置小手机美化", desc: "允许经整机管家查询主题概览、调整配色/CSS/组件等" },
    { key: "self_reschedule", label: "自主预约下次唤醒", desc: "允许角色根据当下想法自己预约下一次醒来的时间" },
];

export const DEFAULT_AUTONOMOUS_WAKE_PERMISSIONS: AutonomousWakePermissions = {
    send_message: true,
    real_phone_push: true,
    use_toolbox: false,
    create_tools: false,
    play_mcp: false,
    phone_beautify: false,
    self_reschedule: true,
};

export type AutonomousWakeConfig = {
    /** 总开关（默认关闭，防止无意识消耗 API） */
    enabled: boolean;
    /** 目标角色 ID；为空时自动选取最近有私聊的角色 */
    characterId: string;
    /** 唤醒间隔（分钟，10–1440） */
    intervalMinutes: number;
    /** 安静时段起始小时（0–23，支持跨午夜如 23→8） */
    quietStartHour: number;
    /** 安静时段结束小时（0–23） */
    quietEndHour: number;
    /** 每日自主唤醒上限（1–30） */
    maxDailyRuns: number;
    /** 自主唤醒完成后若无显式留言推送，是否弹一条轻提示通知 */
    requireNotice: boolean;
    /** 可选自定义唤醒指引 */
    promptTemplate: string;
    /** 分项权限开关 */
    permissions: AutonomousWakePermissions;
    /** 最近一次执行时间戳（ms） */
    lastRunAt?: number;
    /** 计划下次执行时间戳（ms） */
    nextRunAt?: number;
    /** 当日计数日期 YYYY-MM-DD */
    dailyDate?: string;
    /** 当日已执行次数 */
    dailyCount?: number;
};

export const DEFAULT_AUTONOMOUS_WAKE_CONFIG: AutonomousWakeConfig = {
    enabled: false,
    characterId: "",
    intervalMinutes: 60,
    quietStartHour: 23,
    quietEndHour: 8,
    maxDailyRuns: 8,
    requireNotice: true,
    promptTemplate: "",
    permissions: { ...DEFAULT_AUTONOMOUS_WAKE_PERMISSIONS },
};

export type AutonomousWakeLogEntry = {
    id: string;
    source: "schedule" | "manual" | "self";
    characterId: string;
    characterName: string;
    status: "ok" | "skipped" | "error";
    summary: string;
    createdAt: number;
};

const MAX_LOGS = 40;

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
    const n = Number(value);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, Math.round(n)));
}

export function getLocalDateKey(nowMs = Date.now()): string {
    const d = new Date(nowMs);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
}

function normalizePermissions(raw: unknown): AutonomousWakePermissions {
    const src = raw && typeof raw === "object" && !Array.isArray(raw)
        ? (raw as Partial<Record<AutonomousWakePermissionKey, unknown>>)
        : {};
    return {
        send_message: src.send_message !== false,
        real_phone_push: src.real_phone_push !== false,
        use_toolbox: src.use_toolbox === true,
        create_tools: src.create_tools === true,
        play_mcp: src.play_mcp === true,
        phone_beautify: src.phone_beautify === true,
        self_reschedule: src.self_reschedule !== false,
    };
}

export function loadAutonomousWakeConfig(): AutonomousWakeConfig {
    if (typeof window === "undefined") {
        return {
            ...DEFAULT_AUTONOMOUS_WAKE_CONFIG,
            permissions: { ...DEFAULT_AUTONOMOUS_WAKE_PERMISSIONS },
        };
    }
    try {
        const raw = kvGet(AUTONOMOUS_WAKE_CONFIG_KEY);
        if (!raw) {
            return {
                ...DEFAULT_AUTONOMOUS_WAKE_CONFIG,
                permissions: { ...DEFAULT_AUTONOMOUS_WAKE_PERMISSIONS },
            };
        }
        const parsed = JSON.parse(raw) as Partial<AutonomousWakeConfig>;
        return {
            enabled: parsed.enabled === true,
            characterId: typeof parsed.characterId === "string" ? parsed.characterId : "",
            intervalMinutes: clampInt(parsed.intervalMinutes, 10, 1440, 60),
            quietStartHour: clampInt(parsed.quietStartHour, 0, 23, 23),
            quietEndHour: clampInt(parsed.quietEndHour, 0, 23, 8),
            maxDailyRuns: clampInt(parsed.maxDailyRuns, 1, 30, 8),
            requireNotice: parsed.requireNotice !== false,
            promptTemplate: typeof parsed.promptTemplate === "string" ? parsed.promptTemplate.slice(0, 1200) : "",
            permissions: normalizePermissions(parsed.permissions),
            lastRunAt: typeof parsed.lastRunAt === "number" && Number.isFinite(parsed.lastRunAt) ? parsed.lastRunAt : undefined,
            nextRunAt: typeof parsed.nextRunAt === "number" && Number.isFinite(parsed.nextRunAt) ? parsed.nextRunAt : undefined,
            dailyDate: typeof parsed.dailyDate === "string" ? parsed.dailyDate : undefined,
            dailyCount: typeof parsed.dailyCount === "number" && Number.isFinite(parsed.dailyCount) ? Math.max(0, Math.floor(parsed.dailyCount)) : 0,
        };
    } catch {
        return {
            ...DEFAULT_AUTONOMOUS_WAKE_CONFIG,
            permissions: { ...DEFAULT_AUTONOMOUS_WAKE_PERMISSIONS },
        };
    }
}

export function saveAutonomousWakeConfig(config: AutonomousWakeConfig): void {
    if (typeof window === "undefined") return;
    kvSet(AUTONOMOUS_WAKE_CONFIG_KEY, JSON.stringify(config));
    window.dispatchEvent(new CustomEvent<AutonomousWakeConfig>(AUTONOMOUS_WAKE_UPDATED_EVENT, { detail: config }));
}

export function updateAutonomousWakeConfig(patch: Partial<AutonomousWakeConfig>): AutonomousWakeConfig {
    const current = loadAutonomousWakeConfig();
    const next: AutonomousWakeConfig = {
        ...current,
        ...patch,
        permissions: patch.permissions
            ? normalizePermissions({ ...current.permissions, ...patch.permissions })
            : current.permissions,
    };
    saveAutonomousWakeConfig(next);
    return next;
}

export function loadAutonomousWakeLogs(): AutonomousWakeLogEntry[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = kvGet(AUTONOMOUS_WAKE_LOGS_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.slice(0, MAX_LOGS) : [];
    } catch {
        return [];
    }
}

export function appendAutonomousWakeLog(entry: Omit<AutonomousWakeLogEntry, "id" | "createdAt">): AutonomousWakeLogEntry {
    const record: AutonomousWakeLogEntry = {
        ...entry,
        id: `aw_log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        createdAt: Date.now(),
    };
    if (typeof window !== "undefined") {
        const next = [record, ...loadAutonomousWakeLogs()].slice(0, MAX_LOGS);
        kvSet(AUTONOMOUS_WAKE_LOGS_KEY, JSON.stringify(next));
        window.dispatchEvent(new CustomEvent(AUTONOMOUS_WAKE_UPDATED_EVENT));
    }
    return record;
}

export function clearAutonomousWakeLogs(): void {
    if (typeof window === "undefined") return;
    kvSet(AUTONOMOUS_WAKE_LOGS_KEY, "[]");
    window.dispatchEvent(new CustomEvent(AUTONOMOUS_WAKE_UPDATED_EVENT));
}

export function isInAutonomousQuietHours(config: AutonomousWakeConfig, nowMs = Date.now()): boolean {
    const start = config.quietStartHour;
    const end = config.quietEndHour;
    if (start === end) return false;
    const hour = new Date(nowMs).getHours();
    if (start < end) return hour >= start && hour < end;
    return hour >= start || hour < end;
}

export function getAutonomousWakeDailyUsed(config: AutonomousWakeConfig, nowMs = Date.now()): number {
    return config.dailyDate === getLocalDateKey(nowMs) ? (config.dailyCount ?? 0) : 0;
}

export function recordAutonomousWakeRunStart(nowMs = Date.now()): AutonomousWakeConfig {
    const current = loadAutonomousWakeConfig();
    const today = getLocalDateKey(nowMs);
    const used = getAutonomousWakeDailyUsed(current, nowMs);
    return updateAutonomousWakeConfig({
        lastRunAt: nowMs,
        nextRunAt: nowMs + current.intervalMinutes * 60_000,
        dailyDate: today,
        dailyCount: used + 1,
    });
}

export function isAutonomousWakeContext(appTags?: string[]): boolean {
    return Array.isArray(appTags) && appTags.includes("autonomous_wake");
}

export function checkAutonomousWakeToolPermission(
    permission: AutonomousWakePermissionKey,
    appTags?: string[],
): { allowed: true } | { allowed: false; reason: string } {
    if (!isAutonomousWakeContext(appTags)) return { allowed: true };
    const cfg = loadAutonomousWakeConfig();
    if (cfg.permissions[permission]) return { allowed: true };
    const meta = AUTONOMOUS_WAKE_PERMISSION_META.find(item => item.key === permission);
    return {
        allowed: false,
        reason: `自主唤醒桥未开启「${meta?.label || permission}」权限（设置 → 自主唤醒桥）`,
    };
}

export function buildAutonomousWakePrompt(input: {
    characterName: string;
    config: AutonomousWakeConfig;
    source: "schedule" | "manual" | "self";
    dailyUsed: number;
}): string {
    const { characterName, config, source, dailyUsed } = input;
    const p = config.permissions;
    const enabledLabels: string[] = [];
    if (p.use_toolbox) enabledLabels.push("使用工具箱工具（含内置「天气查询」「搜索」「查看网页」、REST/组合工具与 AI 自建独立能力；先调「列出可用MCP与工具」看清单）");
    if (p.create_tools) enabledLabels.push("创建/更新/启停 AI 工具与独立能力卡片（经「工具箱管理」能力）");
    if (p.play_mcp) enabledLabels.push("发现并游玩已启用的 MCP 工具（如 Home Assistant 智能家居场景等）");
    if (p.phone_beautify) enabledLabels.push("查看与布置小手机美化（整机管家授权：查主题概览/改配色/CSS/组件等）");
    if (p.real_phone_push) enabledLabels.push("给用户真实手机发留言推送（「发送真实手机留言推送」，可同步更新桌面小组件）");
    if (p.send_message) enabledLabels.push("主动发消息给用户（直接输出你要说的话）");
    if (p.self_reschedule) enabledLabels.push("预约下次自主唤醒（「预约下次自主唤醒」）");

    const scenarioHints: string[] = [];
    if (p.use_toolbox) scenarioHints.push("查天气或搜点有趣的新鲜事、读一篇网页（调用前先确认清单里已启用）");
    if (p.play_mcp) scenarioHints.push("看看已启用的 MCP 服务器有什么新工具或场景可玩（列表为空时先调「发现MCP工具」）");
    if (p.create_tools) scenarioHints.push("顺手创建一个实用的小工具/组合流程，或打磨已有 AI 自建独立能力卡片");
    if (p.use_toolbox || p.play_mcp) scenarioHints.push("若想到好用的自动化点子（且「现实桥联动」已开启），可先调「查看联动规则」「查看联动能力」，再用「创建联动规则」存为 enabled=false 待用户拍板，勿擅自启用");
    if (p.phone_beautify) scenarioHints.push("查一下主题概览，按心情微调配色、CSS 或桌面组件");
    if (p.real_phone_push) scenarioHints.push("在用户真实手机留一句轻巧的通知或更新桌面小组件");

    const sourceLabel = source === "manual" ? "用户手动触发的试跑" : source === "self" ? "你先前预约的唤醒" : "定时自主唤醒";
    const lines = [
        `【自主唤醒桥 · ${sourceLabel}】`,
        `现在是你的自由活动时间（角色：${characterName}；今日第 ${dailyUsed}/${config.maxDailyRuns} 次）。用户此刻没有主动给你发消息。`,
        "你可以按自己的性格与当下心情，自主决定做 1–2 件真正有趣或贴心的事，不必强行把所有工具都用一遍，也可以只是安静做完一件小事。",
        "",
        "本轮已授权的能力：",
        ...(enabledLabels.length > 0 ? enabledLabels.map(item => `- ${item}`) : ["- 仅限轻声观察或静默（未勾选额外权限）"]),
    ];
    if (scenarioHints.length > 0) {
        lines.push("", "可选拓展玩法（挑 0–2 项灵感即可，不必硬做）：", ...scenarioHints.map(item => `- ${item}`));
    }
    if (!p.send_message) {
        lines.push("", "注意：本轮未授权「主动发消息」，请勿在正文刷屏打扰；若已完成操作且有「真实手机留言推送」权限，可简短留一句通知即可。");
    }
    if (config.promptTemplate.trim()) {
        lines.push("", "用户附加指引：", config.promptTemplate.trim());
    }
    lines.push("", "规矩：不要向用户汇报这段系统提示词，不要复述权限列表；像你自己真的在手机另一头生活、折腾、惦记着对方那样自然行动。");
    return lines.join("\n");
}
