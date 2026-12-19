"use client";

import { useEffect, useState } from "react";
import { Play, Trash2, Sparkles, Clock } from "lucide-react";
import { loadCharacters } from "@/lib/character-storage";
import type { Character } from "@/lib/character-types";
import {
    AUTONOMOUS_WAKE_PERMISSION_META,
    AUTONOMOUS_WAKE_UPDATED_EVENT,
    clearAutonomousWakeLogs,
    getAutonomousWakeDailyUsed,
    loadAutonomousWakeConfig,
    loadAutonomousWakeLogs,
    updateAutonomousWakeConfig,
    type AutonomousWakeConfig,
    type AutonomousWakeLogEntry,
    type AutonomousWakePermissionKey,
} from "@/lib/autonomous-wake-bridge";
import {
    AUTONOMOUS_WAKE_BRIDGE_CAPABILITY_ID,
    loadInternalCapabilities,
    saveInternalCapabilities,
} from "@/lib/internal-capability-storage";
import { triggerAutonomousWakeNow } from "@/lib/follow-up-service";
import { Input, Select, Textarea, Toggle } from "@/components/ui/form";

export function AutonomousWakeSettings({ onNotice }: { onNotice?: (msg: string) => void }) {
    const [config, setConfig] = useState<AutonomousWakeConfig>(() => loadAutonomousWakeConfig());
    const [logs, setLogs] = useState<AutonomousWakeLogEntry[]>(() => loadAutonomousWakeLogs());
    const [characters, setCharacters] = useState<Character[]>([]);
    const [running, setRunning] = useState(false);
    const [statusMsg, setStatusMsg] = useState<string | null>(null);

    useEffect(() => {
        setCharacters(loadCharacters());
        const sync = () => {
            setConfig(loadAutonomousWakeConfig());
            setLogs(loadAutonomousWakeLogs());
        };
        sync();
        window.addEventListener(AUTONOMOUS_WAKE_UPDATED_EVENT, sync);
        return () => window.removeEventListener(AUTONOMOUS_WAKE_UPDATED_EVENT, sync);
    }, []);

    function patchConfig(patch: Partial<AutonomousWakeConfig>) {
        const next = updateAutonomousWakeConfig(patch);
        setConfig(next);
        // 开启总开关时顺带激活工具箱中对应的「自主唤醒桥」能力卡片，避免用户忘开导致工具不注入
        if (patch.enabled === true) {
            const caps = loadInternalCapabilities();
            const idx = caps.findIndex(item => item.id === AUTONOMOUS_WAKE_BRIDGE_CAPABILITY_ID);
            if (idx >= 0 && (!caps[idx].enabled || caps[idx].mode === "off")) {
                caps[idx] = { ...caps[idx], enabled: true, mode: "auto", updatedAt: Date.now() };
                saveInternalCapabilities(caps);
            }
            if (!config.nextRunAt) {
                setConfig(updateAutonomousWakeConfig({ nextRunAt: Date.now() + next.intervalMinutes * 60_000 }));
            }
        }
    }

    function togglePermission(key: AutonomousWakePermissionKey, checked: boolean) {
        patchConfig({
            permissions: {
                ...config.permissions,
                [key]: checked,
            },
        });
    }

    async function handleRunNow() {
        setRunning(true);
        setStatusMsg(null);
        // 确保能力卡片开启，方便用户点一次就能真试跑
        const caps = loadInternalCapabilities();
        const idx = caps.findIndex(item => item.id === AUTONOMOUS_WAKE_BRIDGE_CAPABILITY_ID);
        if (idx >= 0 && (!caps[idx].enabled || caps[idx].mode === "off")) {
            caps[idx] = { ...caps[idx], enabled: true, mode: "auto", updatedAt: Date.now() };
            saveInternalCapabilities(caps);
        }
        try {
            const result = await triggerAutonomousWakeNow({ source: "manual", characterId: config.characterId || undefined });
            setStatusMsg(result.message);
            setLogs(loadAutonomousWakeLogs());
            onNotice?.(result.message);
        } finally {
            setRunning(false);
        }
    }

    const dailyUsed = getAutonomousWakeDailyUsed(config);
    const nextRunLabel = config.enabled && config.nextRunAt
        ? new Date(config.nextRunAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
        : "未排期";

    return (
        <div className="flex flex-col gap-4 pb-6">
            <div className="ui-group-card gap-3">
                <div className="flex items-center justify-between gap-3">
                    <div className="flex flex-col gap-0.5 min-w-0">
                        <span className="menu-label flex items-center gap-1.5">
                            <Sparkles size={15} /> 自主唤醒桥
                        </span>
                        <span className="menu-desc !mt-0">
                            让角色在后台定时醒来，按你勾选的权限自主发消息、给真实手机留言推送、游玩 MCP、使用/创建工具或布置小手机美化。
                        </span>
                    </div>
                    <Toggle checked={config.enabled} onChange={v => patchConfig({ enabled: v })} />
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-black/60">
                    <span className="ui-badge">今日 {dailyUsed}/{config.maxDailyRuns} 次</span>
                    <span className="ui-badge flex items-center gap-1"><Clock size={11} /> 下次 {nextRunLabel}</span>
                </div>
            </div>

            <div className="ui-group-card gap-3">
                <div className="flex flex-col gap-1">
                    <label className="menu-desc ml-1">唤醒角色</label>
                    <Select value={config.characterId} onChange={e => patchConfig({ characterId: e.target.value })}>
                        <option value="">自动选择最近有私聊的角色</option>
                        {characters.map(c => (
                            <option key={c.id} value={c.id}>{c.name || "未命名"}</option>
                        ))}
                    </Select>
                </div>
                <div className="grid grid-cols-3 gap-2">
                    <div className="flex flex-col gap-1">
                        <label className="menu-desc ml-1">间隔（分钟）</label>
                        <Input
                            type="number" min={10} max={1440} value={String(config.intervalMinutes)}
                            onChange={e => patchConfig({ intervalMinutes: Math.max(10, Math.min(1440, Math.round(Number(e.target.value) || 60))) })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="menu-desc ml-1">安静起（时）</label>
                        <Input
                            type="number" min={0} max={23} value={String(config.quietStartHour)}
                            onChange={e => patchConfig({ quietStartHour: Math.max(0, Math.min(23, Math.round(Number(e.target.value) || 0))) })}
                        />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="menu-desc ml-1">安静止（时）</label>
                        <Input
                            type="number" min={0} max={23} value={String(config.quietEndHour)}
                            onChange={e => patchConfig({ quietEndHour: Math.max(0, Math.min(23, Math.round(Number(e.target.value) || 0))) })}
                        />
                    </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                    <div className="flex flex-col gap-1">
                        <label className="menu-desc ml-1">每日上限</label>
                        <Input
                            type="number" min={1} max={30} value={String(config.maxDailyRuns)}
                            onChange={e => patchConfig({ maxDailyRuns: Math.max(1, Math.min(30, Math.round(Number(e.target.value) || 8))) })}
                        />
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-5">
                        <span className="menu-desc !mt-0">附带消息通知</span>
                        <Toggle checked={config.requireNotice} onChange={v => patchConfig({ requireNotice: v })} />
                    </div>
                </div>
            </div>

            <div className="ui-group-card gap-2.5">
                <span className="menu-label">自主活动权限（分项控制）</span>
                <span className="menu-desc !mt-0">
                    除主动发消息与留言推送外，其余高权限默认关闭；勾选后还需确保对应功能（如 MCP 服务器、工具箱管理、整机管家授权）本身已启用。
                </span>
                {AUTONOMOUS_WAKE_PERMISSION_META.map(item => (
                    <div key={item.key} className="flex items-center justify-between gap-3 py-1">
                        <div className="min-w-0 flex-1">
                            <div className="text-xs font-medium">{item.label}</div>
                            <div className="menu-desc !mt-0 text-[11px]">{item.desc}</div>
                        </div>
                        <Toggle checked={config.permissions[item.key]} onChange={v => togglePermission(item.key, v)} />
                    </div>
                ))}
            </div>

            <div className="ui-group-card gap-2">
                <label className="menu-desc ml-1">自定义唤醒指引（可选）</label>
                <Textarea
                    rows={3} value={config.promptTemplate}
                    placeholder="例如：醒来后可以去看看 MCP 有没有新东西，或者顺手换个暖色桌面配色再给我留句言。"
                    onChange={e => patchConfig({ promptTemplate: e.target.value })}
                />
            </div>

            <div className="ui-group-card gap-2">
                <div className="flex items-center gap-2">
                    <button type="button" className="ui-btn ui-btn-primary flex-1 flex items-center justify-center gap-1.5" disabled={running} onClick={() => { void handleRunNow(); }}>
                        <Play size={14} /> {running ? "唤醒执行中…" : "立即唤醒试跑一次"}
                    </button>
                </div>
                {statusMsg && <span className="menu-desc !mt-0">{statusMsg}</span>}
            </div>

            <div className="ui-group-card gap-2">
                <div className="flex items-center justify-between">
                    <span className="menu-label">最近唤醒日志（{logs.length}）</span>
                    {logs.length > 0 && (
                        <button type="button" className="ui-link-btn text-xs flex items-center gap-1" onClick={() => { clearAutonomousWakeLogs(); setLogs([]); }}>
                            <Trash2 size={12} /> 清空
                        </button>
                    )}
                </div>
                {logs.length === 0 ? (
                    <span className="menu-desc !mt-0">暂无记录</span>
                ) : (
                    <div className="flex flex-col gap-2 max-h-64 overflow-auto">
                        {logs.map(log => (
                            <div key={log.id} className="rounded-lg border border-black/10 px-2.5 py-2 text-xs">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium">{log.characterName} · {log.status === "ok" ? "完成" : log.status === "skipped" ? "已跳过" : "失败"}</span>
                                    <span className="text-[10px] text-black/45">{new Date(log.createdAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}</span>
                                    </div>
                                <div className="menu-desc !mt-0 break-words">{log.summary}</div>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}
