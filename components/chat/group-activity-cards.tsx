"use client";

import { useState } from "react";
import { Check, ListOrdered, BarChart2, Plus, Trash2, X } from "lucide-react";
import type { ChatMessage } from "@/lib/chat-storage";
import { getGroupPollTotalVoters, type GroupChainData, type GroupPollData } from "@/lib/group-activities";

export function GroupPollBubble({
    msg,
    selfKey = "self",
    canManage = false,
    resolveMemberName,
    onVote,
    onClosePoll,
}: {
    msg: ChatMessage;
    selfKey?: string;
    canManage?: boolean;
    resolveMemberName?: (key: string) => string;
    onVote?: (msg: ChatMessage, optionId: string) => void;
    onClosePoll?: (msg: ChatMessage) => void;
}) {
    const poll: GroupPollData | undefined = msg.mediaData?.groupPoll;
    if (!poll) return null;
    const isOpen = poll.status === "open";
    const totalVoters = getGroupPollTotalVoters(poll);
    const totalVotes = poll.options.reduce((sum, opt) => sum + opt.voterKeys.length, 0);
    const maxVotes = Math.max(1, ...poll.options.map(opt => opt.voterKeys.length));
    const nameOf = (key: string) => (key === selfKey ? "我" : (resolveMemberName?.(key) || key));

    return (
        <div className="chat-group-act-card" role="group" aria-label={`群投票：${poll.title}`}>
            <div className="chat-group-act-head">
                <span className="chat-group-act-tag">
                    <BarChart2 size={12} strokeWidth={2} />
                    <span>群投票 · {poll.multiple ? "多选" : "单选"}</span>
                </span>
                <span className={`chat-group-act-status${isOpen ? " is-open" : ""}`}>
                    {isOpen ? "进行中" : "已截止"}
                </span>
            </div>
            <div className="chat-group-act-title">{poll.title}</div>
            <div className="chat-group-act-options">
                {poll.options.map((opt) => {
                    const count = opt.voterKeys.length;
                    const pct = totalVotes > 0 ? Math.round((count / maxVotes) * 100) : 0;
                    const voted = opt.voterKeys.includes(selfKey);
                    return (
                        <button
                            key={opt.id}
                            type="button"
                            disabled={!isOpen || !onVote}
                            className={`chat-poll-opt${voted ? " is-voted" : ""}`}
                            onClick={(e) => {
                                e.stopPropagation();
                                onVote?.(msg, opt.id);
                            }}
                        >
                            <span className="chat-poll-opt-bar" style={{ width: `${pct}%` }} aria-hidden="true" />
                            <span className="chat-poll-opt-row">
                                <span className="chat-poll-opt-check" aria-hidden="true">
                                    {voted && <Check size={11} strokeWidth={2.5} />}
                                </span>
                                <span className="chat-poll-opt-text">{opt.text}</span>
                                <span className="chat-poll-opt-count">{count}</span>
                            </span>
                            {opt.voterKeys.length > 0 && (
                                <span className="chat-poll-opt-voters">
                                    {opt.voterKeys.map(nameOf).join("、")}
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>
            <div className="chat-group-act-foot">
                <span>{poll.creatorName} 发起 · {totalVoters} 人参与</span>
                {isOpen && canManage && onClosePoll && (
                    <button
                        type="button"
                        className="chat-group-act-link"
                        onClick={(e) => {
                            e.stopPropagation();
                            onClosePoll(msg);
                        }}
                    >
                        截止投票
                    </button>
                )}
            </div>
        </div>
    );
}

export function GroupChainBubble({
    msg,
    selfKey = "self",
    canManage = false,
    onJoinChain,
    onCloseChain,
}: {
    msg: ChatMessage;
    selfKey?: string;
    canManage?: boolean;
    onJoinChain?: (msg: ChatMessage, text: string) => void;
    onCloseChain?: (msg: ChatMessage) => void;
}) {
    const chain: GroupChainData | undefined = msg.mediaData?.groupChain;
    const [draft, setDraft] = useState("");
    if (!chain) return null;
    const isOpen = chain.status === "open";
    const myEntry = chain.entries.find(e => e.key === selfKey);

    const submit = () => {
        const clean = draft.trim();
        if (!clean || !onJoinChain) return;
        onJoinChain(msg, clean);
        setDraft("");
    };

    return (
        <div className="chat-group-act-card" role="group" aria-label={`群接龙：${chain.title}`}>
            <div className="chat-group-act-head">
                <span className="chat-group-act-tag">
                    <ListOrdered size={12} strokeWidth={2} />
                    <span>群接龙</span>
                </span>
                <span className={`chat-group-act-status${isOpen ? " is-open" : ""}`}>
                    {isOpen ? "进行中" : "已截止"}
                </span>
            </div>
            <div className="chat-group-act-title">{chain.title}</div>
            {chain.example && <div className="chat-chain-example">格式示例：{chain.example}</div>}
            <div className="chat-chain-list">
                {chain.entries.length === 0 ? (
                    <div className="chat-chain-empty">暂无人接龙，来接第一条吧</div>
                ) : (
                    chain.entries.map((entry, idx) => (
                        <div key={`${entry.key}-${idx}`} className="chat-chain-item">
                            <span className="chat-chain-num">{idx + 1}.</span>
                            <span className="chat-chain-name">{entry.key === selfKey ? "我" : entry.name}：</span>
                            <span className="chat-chain-text">{entry.text}</span>
                        </div>
                    ))
                )}
            </div>
            {isOpen && onJoinChain && (
                <div className="chat-chain-input-row" onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}>
                    <input
                        type="text"
                        className="chat-chain-input"
                        value={draft}
                        maxLength={80}
                        placeholder={myEntry ? "更新我的接龙内容…" : (chain.example || "输入你的接龙内容…")}
                        onChange={e => setDraft(e.target.value)}
                        onKeyDown={e => {
                            if (e.key === "Enter") {
                                e.preventDefault();
                                submit();
                            }
                        }}
                    />
                    <button
                        type="button"
                        className="chat-chain-submit"
                        disabled={!draft.trim()}
                        onClick={submit}
                    >
                        {myEntry ? "更新" : "接龙"}
                    </button>
                </div>
            )}
            <div className="chat-group-act-foot">
                <span>{chain.creatorName} 发起 · {chain.entries.length} 人已接龙</span>
                {isOpen && canManage && onCloseChain && (
                    <button
                        type="button"
                        className="chat-group-act-link"
                        onClick={(e) => {
                            e.stopPropagation();
                            onCloseChain(msg);
                        }}
                    >
                        截止接龙
                    </button>
                )}
            </div>
        </div>
    );
}

export function GroupPollCreateModal({
    onCreate,
    onClose,
}: {
    onCreate: (data: { title: string; options: string[]; multiple: boolean }) => void;
    onClose: () => void;
}) {
    const [title, setTitle] = useState("");
    const [multiple, setMultiple] = useState(false);
    const [options, setOptions] = useState<string[]>(["", ""]);

    const validOptions = options.map(o => o.trim()).filter(Boolean);
    const canSubmit = Boolean(title.trim()) && validOptions.length >= 2;

    const updateOption = (idx: number, val: string) => {
        setOptions(prev => prev.map((item, i) => (i === idx ? val : item)));
    };

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-dialog" style={{ maxWidth: 380, width: "min(92vw, 380px)" }} onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between w-full">
                    <span className="modal-header-title">发起群投票</span>
                    <button type="button" className="ui-bare-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
                </div>
                <div className="flex flex-col gap-2.5 w-full mt-2">
                    <input
                        type="text"
                        className="ui-input w-full"
                        maxLength={60}
                        value={title}
                        onChange={e => setTitle(e.target.value)}
                        placeholder="投票主题，例如：今晚聚餐吃什么"
                        autoFocus
                    />
                    <div className="flex flex-col gap-2">
                        {options.map((opt, idx) => (
                            <div key={idx} className="flex items-center gap-2">
                                <input
                                    type="text"
                                    className="ui-input flex-1"
                                    maxLength={48}
                                    value={opt}
                                    onChange={e => updateOption(idx, e.target.value)}
                                    placeholder={`选项 ${idx + 1}`}
                                />
                                {options.length > 2 && (
                                    <button
                                        type="button"
                                        className="ui-bare-btn text-[var(--c-icon)] p-1"
                                        aria-label="删除选项"
                                        onClick={() => setOptions(prev => prev.filter((_, i) => i !== idx))}
                                    >
                                        <Trash2 size={15} />
                                    </button>
                                )}
                            </div>
                        ))}
                    </div>
                    {options.length < 8 && (
                        <button
                            type="button"
                            className="ui-btn ui-btn-outline w-full"
                            onClick={() => setOptions(prev => [...prev, ""])}
                        >
                            <Plus size={14} /> 添加选项
                        </button>
                    )}
                    <label className="flex items-center justify-between text-xs text-[var(--c-text)] px-1 cursor-pointer select-none">
                        <span>允许群成员多选</span>
                        <input
                            type="checkbox"
                            checked={multiple}
                            onChange={e => setMultiple(e.target.checked)}
                        />
                    </label>
                </div>
                <div className="flex gap-2 w-full mt-3">
                    <button type="button" className="ui-btn ui-btn-ghost flex-1" onClick={onClose}>取消</button>
                    <button
                        type="button"
                        className="ui-btn ui-btn-primary flex-1"
                        disabled={!canSubmit}
                        onClick={() => {
                            if (!canSubmit) return;
                            onCreate({ title: title.trim(), options: validOptions, multiple });
                        }}
                    >
                        发起投票
                    </button>
                </div>
            </div>
        </div>
    );
}

export function GroupChainCreateModal({
    onCreate,
    onClose,
}: {
    onCreate: (data: { title: string; example: string; initialText: string }) => void;
    onClose: () => void;
}) {
    const [title, setTitle] = useState("");
    const [example, setExample] = useState("");
    const [initialText, setInitialText] = useState("");

    return (
        <div className="modal-overlay" onClick={onClose}>
            <div className="modal-dialog" style={{ maxWidth: 380, width: "min(92vw, 380px)" }} onClick={e => e.stopPropagation()}>
                <div className="flex items-center justify-between w-full">
                    <span className="modal-header-title">发起群接龙</span>
                    <button type="button" className="ui-bare-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
                </div>
                <div className="flex flex-col gap-2.5 w-full mt-2">
                    <input
                        type="text"
                        className="ui-input w-full"
                        maxLength={60}
                        value={title}
                        onChange={e => setTitle(e.target.value)}
                        placeholder="接龙主题，例如：周末去哪儿玩"
                        autoFocus
                    />
                    <input
                        type="text"
                        className="ui-input w-full"
                        maxLength={48}
                        value={example}
                        onChange={e => setExample(e.target.value)}
                        placeholder="格式示例（选填）"
                    />
                    <input
                        type="text"
                        className="ui-input w-full"
                        maxLength={80}
                        value={initialText}
                        onChange={e => setInitialText(e.target.value)}
                        placeholder="我先接第一条（选填）"
                    />
                </div>
                <div className="flex gap-2 w-full mt-3">
                    <button type="button" className="ui-btn ui-btn-ghost flex-1" onClick={onClose}>取消</button>
                    <button
                        type="button"
                        className="ui-btn ui-btn-primary flex-1"
                        disabled={!title.trim()}
                        onClick={() => {
                            if (!title.trim()) return;
                            onCreate({ title: title.trim(), example: example.trim(), initialText: initialText.trim() });
                        }}
                    >
                        发起接龙
                    </button>
                </div>
            </div>
        </div>
    );
}
