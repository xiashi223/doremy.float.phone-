"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft, Ban, Check, ChevronRight, Copy, ImagePlus, MoreHorizontal,
  Pencil, Plus, RotateCcw, Search, Send, Settings2, ShieldOff, Sparkles, Trash2, X,
} from "lucide-react";
import { loadCharacters } from "@/lib/character-storage";
import {
  addSmsMessage, createVirtualIdentity, ensureSmsThread, getSmsThreadUnreadCount,
  loadSms, markSmsThreadRead, phoneFromPersona, saveSms, SMS_EVENT, SMS_REGIONS,
  smsContactDisplayName, smsId, type SmsMessage, type SmsState, type SmsThread,
} from "@/lib/sms-storage";
import { generateSmsReply } from "@/lib/sms-engine";

const fmtClock = (n: number) => new Date(n).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", hour12: false });
const fmtStamp = (n: number) => {
  const d = new Date(n), now = new Date();
  if (d.toDateString() === now.toDateString()) return `今天 ${fmtClock(n)}`;
  return `${d.getMonth() + 1}/${d.getDate()} ${fmtClock(n)}`;
};
const separated = (cur: SmsMessage, prev?: SmsMessage) =>
  !prev || new Date(cur.createdAt).toDateString() !== new Date(prev.createdAt).toDateString() || cur.createdAt - prev.createdAt >= 20 * 60_000;

const AWARENESS_LABEL: Record<SmsThread["awareness"], { text: string; bg: string; fg: string }> = {
  unknown: { text: "陌生号码 · 未知身份", bg: "#eef1f5", fg: "#556372" },
  suspected: { text: "疑似是你 · 试探中", bg: "#fff4df", fg: "#9c6615" },
  confirmed: { text: "已确认身份", bg: "#e7f6ec", fg: "#2c7a4b" },
};

export function SmsApp({
  onClose,
  onNotice,
  initialThreadId,
}: {
  onClose: () => void;
  onNotice?: (text: string) => void;
  initialThreadId?: string | null;
}) {
  const [state, setState] = useState<SmsState>(() => loadSms());
  const [route, setRoute] = useState<"list" | "compose" | "chat" | "detail" | "settings">(initialThreadId ? "chat" : "list");
  const [selectedId, setSelectedId] = useState<string | null>(initialThreadId || null);
  const [search, setSearch] = useState("");
  const [characterId, setCharacterId] = useState<string>(() => loadCharacters()[0]?.id || "");
  const [identityId, setIdentityId] = useState<string>("real");
  const [regionCode, setRegionCode] = useState<string>("CN");
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [translationOpen, setTranslationOpen] = useState<Record<string, boolean>>({});
  const [contextMsg, setContextMsg] = useState<SmsMessage | null>(null);
  const [editDraft, setEditDraft] = useState<{ original: string; translated: string } | null>(null);
  const [bgInput, setBgInput] = useState("");
  const listEndRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const characters = useMemo(() => loadCharacters(), [route]);
  const selectedThread = state.threads.find(t => t.id === selectedId) ?? null;
  const threadMessages = useMemo(
    () => state.messages.filter(m => m.threadId === selectedId),
    [state.messages, selectedId],
  );

  useEffect(() => {
    const sync = () => setState(loadSms());
    window.addEventListener(SMS_EVENT, sync);
    return () => window.removeEventListener(SMS_EVENT, sync);
  }, []);

  useEffect(() => {
    if (route === "chat" && selectedId) {
      markSmsThreadRead(selectedId);
      requestAnimationFrame(() => listEndRef.current?.scrollIntoView({ behavior: "smooth" }));
    }
  }, [route, selectedId, threadMessages.length]);

  const persist = (next: SmsState) => {
    saveSms(next);
    setState({ ...next });
  };

  const charNameOf = (thread: SmsThread) => {
    const fallback = characters.find(c => c.id === thread.characterId)?.name || thread.characterNumber || "联系人";
    return smsContactDisplayName(thread.characterId, fallback, state);
  };

  const threadTitle = (thread: SmsThread) =>
    thread.identityId === "real" ? charNameOf(thread) : `${charNameOf(thread)} · 小号 ${thread.number || "匿名"}`;

  const visibleThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.threads
      .filter(t => !t.hiddenFromList && state.messages.some(m => m.threadId === t.id))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .filter(t => {
        if (!q) return true;
        const last = state.messages.filter(m => m.threadId === t.id).at(-1)?.original || "";
        return `${charNameOf(t)} ${t.number} ${last}`.toLowerCase().includes(q);
      });
  }, [state, search, characters]);

  const startThread = () => {
    const char = characters.find(c => c.id === characterId);
    if (!char) { setError("请先选择收件角色"); return; }
    const next = loadSms();
    const charNum = next.characterNumbers[char.id] || phoneFromPersona(char.persona || "") || "";
    const thread = ensureSmsThread(next, char.id, identityId, charNum);
    thread.hiddenFromList = false;
    persist(next);
    setSelectedId(thread.id);
    setRoute("chat");
    setError("");
  };

  const createAndPickVirtual = () => {
    const next = loadSms();
    const created = createVirtualIdentity(next, regionCode);
    persist(next);
    setIdentityId(created.id);
    onNotice?.(`已生成虚拟小号：${created.number}`);
  };

  const applyGeneratedReply = (fresh: SmsState, live: SmsThread, reply: Awaited<ReturnType<typeof generateSmsReply>>, batchId: string) => {
    if (reply.summary) live.summary = reply.summary;
    if (live.identityId !== "real" && reply.awareness) {
      live.awareness = reply.awareness;
      live.suspicion = reply.suspicion;
    }
    if (reply.block) live.blockedByCharacter = true;
    if (!live.blockedByMe) {
      reply.messages.forEach(m => addSmsMessage(fresh, live, "incoming", m.original, m.translated, batchId));
    }
    reply.reactions?.forEach(r => {
      const target = fresh.messages.find(m => m.id === r.messageId && m.threadId === live.id && m.direction === "outgoing");
      if (target) target.reactions = [...(target.reactions ?? []), { id: smsId(), emoji: r.emoji, by: "character" }];
    });
  };

  const sendOutgoing = () => {
    if (!selectedThread || !draft.trim()) return;
    const next = loadSms();
    const live = next.threads.find(t => t.id === selectedThread.id);
    if (!live) return;
    addSmsMessage(next, live, "outgoing", draft.trim());
    persist(next);
    setDraft("");
    setError("");
  };

  const triggerReply = async (mode: "reply" | "summon") => {
    if (!selectedThread || busy) return;
    if (selectedThread.blockedByMe) { setError("你已拉黑该号码，解除拉黑后才能接收回复"); return; }
    if (selectedThread.blockedByCharacter) { setError("对方已屏蔽你当前使用的号码，换个虚拟小号试试？"); return; }
    setBusy(true);
    setError("");
    try {
      const snap = loadSms();
      const thread = snap.threads.find(t => t.id === selectedThread.id);
      if (!thread) return;
      const reply = await generateSmsReply(thread, snap, mode);
      const fresh = loadSms();
      const live = fresh.threads.find(t => t.id === thread.id);
      if (!live) return;
      applyGeneratedReply(fresh, live, reply, smsId());
      persist(fresh);
      if (reply.block) onNotice?.(`${charNameOf(live)} 屏蔽了这条短信号码`);
      else if (!reply.messages.length && !reply.reactions?.length) onNotice?.("对方已读，但没有回复");
    } catch (err) {
      setError(err instanceof Error ? err.message : "回复生成失败");
    } finally {
      setBusy(false);
    }
  };

  const regenerateMessage = async (msg: SmsMessage, scope: "single" | "batch") => {
    if (!selectedThread || busy) return;
    const snap = loadSms();
    const thread = snap.threads.find(t => t.id === selectedThread.id);
    if (!thread) return;
    const all = snap.messages.filter(m => m.threadId === thread.id);
    const idx = all.findIndex(m => m.id === msg.id);
    if (idx < 0 || msg.direction !== "incoming") return;
    let start = idx, end = idx;
    if (scope === "batch") {
      if (msg.batchId) {
        while (start > 0 && all[start - 1].batchId === msg.batchId && all[start - 1].direction === "incoming") start--;
        while (end + 1 < all.length && all[end + 1].batchId === msg.batchId && all[end + 1].direction === "incoming") end++;
      } else {
        while (start > 0 && all[start - 1].direction === "incoming" && !separated(all[start], all[start - 1])) start--;
        while (end + 1 < all.length && all[end + 1].direction === "incoming" && !separated(all[end + 1], all[end])) end++;
      }
    }
    const targets = all.slice(start, end + 1);
    const precedingIds = new Set(all.slice(0, start).map(m => m.id));
    const promptState: SmsState = { ...snap, messages: snap.messages.filter(m => m.threadId !== thread.id || precedingIds.has(m.id)) };
    const promptThread: SmsThread = { ...thread, awareness: targets[0].awarenessAt ?? (thread.identityId === "real" ? "confirmed" : "unknown"), summary: "" };
    setContextMsg(null);
    setBusy(true);
    setError("");
    try {
      const reply = await generateSmsReply(promptThread, promptState, "regenerate", scope === "single");
      if (!reply.messages.length) throw new Error("这次没有生成短信，请重试");
      const fresh = loadSms();
      const live = fresh.threads.find(t => t.id === thread.id);
      if (!live) return;
      const firstIdx = fresh.messages.findIndex(m => m.id === targets[0].id);
      if (firstIdx < 0) return;
      if (scope === "single") {
        fresh.messages[firstIdx].original = reply.messages[0].original;
        fresh.messages[firstIdx].translated = reply.messages[0].translated;
        fresh.messages[firstIdx].reactions = [];
      } else {
        const prior = fresh.messages[firstIdx];
        const replacementBatch = msg.batchId || smsId();
        const replacements: SmsMessage[] = reply.messages.map((m, i) => ({
          id: smsId(),
          threadId: thread.id,
          direction: "incoming",
          original: m.original,
          translated: m.translated,
          createdAt: prior.createdAt + i,
          delivered: prior.delivered,
          batchId: replacementBatch,
          awarenessAt: prior.awarenessAt,
        }));
        fresh.messages.splice(firstIdx, targets.length, ...replacements);
      }
      persist(fresh);
    } catch (err) {
      setError(err instanceof Error ? err.message : "重生成失败");
    } finally {
      setBusy(false);
    }
  };

  const toggleReaction = (msg: SmsMessage, emoji: string) => {
    const next = loadSms();
    const target = next.messages.find(m => m.id === msg.id);
    if (!target) return;
    const already = target.reactions?.some(r => r.by === "user" && r.emoji === emoji);
    target.reactions = [
      ...(target.reactions ?? []).filter(r => r.by !== "user"),
      ...(already ? [] : [{ id: smsId(), emoji, by: "user" as const }]),
    ];
    persist(next);
    setContextMsg(null);
  };

  const handleSaveEdit = () => {
    if (!contextMsg || !editDraft?.original.trim()) return;
    const next = loadSms();
    const target = next.messages.find(m => m.id === contextMsg.id);
    if (!target) return;
    target.original = editDraft.original.trim();
    target.translated = target.direction === "incoming" ? (editDraft.translated.trim() || undefined) : undefined;
    persist(next);
    setEditDraft(null);
    setContextMsg(null);
  };

  const handleDeleteMsg = (msg: SmsMessage) => {
    const next = loadSms();
    next.messages = next.messages.filter(m => m.id !== msg.id);
    persist(next);
    setContextMsg(null);
  };

  const handleUploadBg = (file?: File) => {
    if (!file || !selectedThread) return;
    const reader = new FileReader();
    reader.onload = () => {
      const url = typeof reader.result === "string" ? reader.result : "";
      if (!url) return;
      const next = loadSms();
      const live = next.threads.find(t => t.id === selectedThread.id);
      if (live) live.backgroundUrl = url;
      persist(next);
    };
    reader.readAsDataURL(file);
  };

  const goBack = () => {
    setError("");
    setContextMsg(null);
    setEditDraft(null);
    if (route === "detail") setRoute("chat");
    else if (route === "chat" || route === "compose" || route === "settings") setRoute("list");
    else onClose();
  };

  const activeChar = selectedThread ? characters.find(c => c.id === selectedThread.characterId) : null;
  const bgUrl = selectedThread?.backgroundUrl || state.background;

  return (
    <section
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        width: "100%",
        height: "100%",
        minHeight: 0,
        overflow: "hidden",
        background: "linear-gradient(180deg,#f5f9ff,#fff 36%)",
        color: "#1d2935",
        fontSize: "calc(13.5px * var(--app-text-scale, 1))",
      }}
    >
      {/* 顶部栏 */}
      <header
        style={{
          flex: "none",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          padding: "var(--page-header-safe-top, 46px) 14px 10px",
          borderBottom: "1px solid rgba(20,40,70,0.08)",
          background: "rgba(255,255,255,0.88)",
          backdropFilter: "blur(16px)",
          zIndex: 4,
        }}
      >
        <button
          type="button"
          onClick={goBack}
          aria-label="返回"
          style={{ width: 36, height: 36, borderRadius: 18, border: "1px solid rgba(0,0,0,0.08)", background: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}
        >
          <ArrowLeft size={18} />
        </button>
        <div style={{ minWidth: 0, flex: 1, textAlign: "center" }}>
          <div style={{ fontWeight: 700, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {route === "list" ? "信息" : route === "compose" ? "新建短信" : route === "settings" ? "号码与设置" : route === "detail" ? "会话详情" : (selectedThread ? threadTitle(selectedThread) : "短信")}
          </div>
          {route === "chat" && selectedThread && (
            <div style={{ fontSize: 11, color: "#6c7a89", marginTop: 1 }}>
              {selectedThread.identityId === "real" ? "我的真实号码" : AWARENESS_LABEL[selectedThread.awareness].text}
            </div>
          )}
        </div>
        {route === "list" ? (
          <div style={{ display: "flex", gap: 6 }}>
            <button type="button" onClick={() => setRoute("settings")} aria-label="设置" style={{ width: 36, height: 36, borderRadius: 18, border: "1px solid rgba(0,0,0,0.08)", background: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}>
              <Settings2 size={17} />
            </button>
            <button type="button" onClick={() => { setError(""); setRoute("compose"); }} aria-label="新建短信" style={{ width: 36, height: 36, borderRadius: 18, border: 0, background: "#087bf6", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}>
              <Plus size={18} />
            </button>
          </div>
        ) : route === "chat" && selectedThread ? (
          <button type="button" onClick={() => { setBgInput(selectedThread.backgroundUrl || ""); setRoute("detail"); }} aria-label="会话详情" style={{ width: 36, height: 36, borderRadius: 18, border: "1px solid rgba(0,0,0,0.08)", background: "#fff", display: "grid", placeItems: "center", cursor: "pointer" }}>
            <MoreHorizontal size={18} />
          </button>
        ) : (
          <span style={{ width: 36 }} />
        )}
      </header>

      {/* 1. 会话列表 */}
      {route === "list" && (
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
          <div style={{ padding: "10px 14px 6px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, height: 38, padding: "0 12px", borderRadius: 19, background: "#eef2f7", color: "#687686" }}>
              <Search size={15} />
              <input value={search} onChange={e => setSearch(e.target.value)} placeholder="搜索联系人、小号或短信内容" style={{ flex: 1, border: 0, outline: 0, background: "transparent", fontSize: 13 }} />
            </div>
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: "4px 14px 28px" }}>
            {visibleThreads.length === 0 ? (
              <div style={{ textAlign: "center", padding: "64px 20px", color: "#8793a1", lineHeight: 1.8 }}>
                <div style={{ fontSize: 15, fontWeight: 600, color: "#4a5868", marginBottom: 6 }}>还没有短信会话</div>
                <div style={{ fontSize: 12.5 }}>点右上角「+」用真号或虚拟小号发一条短信，小号默认对角色隐身，只能靠对话内容被试探和识破。</div>
                <button type="button" onClick={() => setRoute("compose")} style={{ marginTop: 16, border: 0, borderRadius: 20, background: "#087bf6", color: "#fff", padding: "9px 20px", fontWeight: 600, cursor: "pointer" }}>发第一条短信</button>
              </div>
            ) : (
              visibleThreads.map(thread => {
                const unread = getSmsThreadUnreadCount(state, thread.id);
                const last = state.messages.filter(m => m.threadId === thread.id).at(-1);
                const char = characters.find(c => c.id === thread.characterId);
                const badge = AWARENESS_LABEL[thread.awareness];
                return (
                  <button
                    key={thread.id}
                    type="button"
                    onClick={() => { setSelectedId(thread.id); setRoute("chat"); }}
                    style={{ display: "flex", alignItems: "center", gap: 11, width: "100%", padding: "11px 4px", border: 0, borderBottom: "1px solid #eceff3", background: "transparent", textAlign: "left", cursor: "pointer" }}
                  >
                    <div style={{ width: 44, height: 44, borderRadius: 22, overflow: "hidden", background: "linear-gradient(140deg,#7db4f8,#4285e8)", color: "#fff", display: "grid", placeItems: "center", fontWeight: 700, flexShrink: 0 }}>
                      {char?.avatar ? <img src={char.avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : charNameOf(thread).slice(0, 1)}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                        <strong style={{ fontSize: 14.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{threadTitle(thread)}</strong>
                        <span style={{ fontSize: 11, color: "#8a95a3", flexShrink: 0 }}>{last ? fmtStamp(last.createdAt) : ""}</span>
                      </div>
                      <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
                        {thread.identityId !== "real" && (
                          <span style={{ fontSize: 10, padding: "1px 6px", borderRadius: 8, background: badge.bg, color: badge.fg, flexShrink: 0 }}>{badge.text.split(" · ")[0]}</span>
                        )}
                        <span style={{ fontSize: 12.5, color: "#7b8694", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", flex: 1 }}>
                          {last ? `${last.direction === "outgoing" ? "我：" : ""}${last.original}` : "暂无短信"}
                        </span>
                        {unread > 0 && (
                          <span style={{ minWidth: 18, height: 18, borderRadius: 9, background: "#087bf6", color: "#fff", fontSize: 11, fontWeight: 700, display: "grid", placeItems: "center", padding: "0 5px" }}>{unread}</span>
                        )}
                      </div>
                    </div>
                    <ChevronRight size={16} color="#b5bcc6" />
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* 2. 新建短信 */}
      {route === "compose" && (
        <div style={{ flex: 1, overflowY: "auto", padding: "18px 16px 32px", display: "flex", flexDirection: "column", gap: 14 }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
            <span style={{ color: "#5e6c7b", fontWeight: 600 }}>收件角色</span>
            <select value={characterId} onChange={e => setCharacterId(e.target.value)} className="ui-select">
              {characters.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
            <span style={{ color: "#5e6c7b", fontWeight: 600 }}>发信身份（真号 / 虚拟小号）</span>
            <select value={identityId} onChange={e => setIdentityId(e.target.value)} className="ui-select">
              <option value="real">我的真实号码{state.realNumber ? `（${state.realNumber}）` : "（默认已知身份）"}</option>
              {state.identities.map(id => (
                <option key={id.id} value={id.id}>虚拟小号 · {id.number}（陌生身份）</option>
              ))}
            </select>
          </label>
          <div style={{ padding: 12, borderRadius: 14, background: "#f2f6fb", border: "1px solid #e1eaf5", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 600, color: "#34495e" }}>生成新的虚拟小号</div>
            <div style={{ display: "flex", gap: 8 }}>
              <select value={regionCode} onChange={e => setRegionCode(e.target.value)} className="ui-select" style={{ flex: 1 }}>
                {SMS_REGIONS.map(r => <option key={r.code} value={r.code}>{r.name}</option>)}
              </select>
              <button type="button" onClick={createAndPickVirtual} style={{ border: 0, borderRadius: 12, background: "#1e3a5f", color: "#fff", padding: "0 14px", fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}>生成小号</button>
            </div>
            <p style={{ margin: 0, fontSize: 11.5, color: "#6b7b8d", lineHeight: 1.55 }}>
              使用虚拟小号发信时，角色默认不知道你是谁（未知 → 怀疑 → 确认），也不会继承私聊关系或剧透秘密。
            </p>
          </div>
          {error && <div style={{ padding: "8px 12px", borderRadius: 10, background: "#ffefef", color: "#c0392b", fontSize: 12 }}>{error}</div>}
          <button type="button" onClick={startThread} style={{ height: 44, border: 0, borderRadius: 14, background: "#087bf6", color: "#fff", fontWeight: 600, fontSize: 14, cursor: "pointer" }}>开始发短信</button>
        </div>
      )}

      {/* 3. 会话聊天页 */}
      {route === "chat" && selectedThread && (
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: "flex",
            flexDirection: "column",
            background: bgUrl ? `url("${bgUrl}") center/cover no-repeat` : "linear-gradient(160deg,#ebf2fa,#f6f8fb 60%,#fff)",
          }}
        >
          {/* 小号认知条 / 拉黑状态横幅 */}
          {(selectedThread.identityId !== "real" || selectedThread.blockedByMe || selectedThread.blockedByCharacter) && (
            <div style={{ padding: "6px 12px", background: "rgba(255,255,255,0.82)", backdropFilter: "blur(10px)", borderBottom: "1px solid rgba(0,0,0,0.06)", fontSize: 11.5, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              {selectedThread.identityId !== "real" && (
                <span style={{ padding: "2px 8px", borderRadius: 10, background: AWARENESS_LABEL[selectedThread.awareness].bg, color: AWARENESS_LABEL[selectedThread.awareness].fg, fontWeight: 600 }}>
                  {AWARENESS_LABEL[selectedThread.awareness].text}
                </span>
              )}
              {selectedThread.suspicion && selectedThread.awareness === "suspected" && (
                <span style={{ color: "#7f6030" }}>线索：{selectedThread.suspicion}</span>
              )}
              {selectedThread.blockedByCharacter && <span style={{ color: "#c0392b", fontWeight: 600 }}>· 对方已屏蔽此号码</span>}
              {selectedThread.blockedByMe && <span style={{ color: "#c0392b", fontWeight: 600 }}>· 你已拉黑对方</span>}
            </div>
          )}

          <div style={{ flex: 1, overflowY: "auto", padding: "12px 12px 20px", display: "flex", flexDirection: "column", gap: 6 }}>
            {threadMessages.length === 0 && (
              <div style={{ margin: "auto", textAlign: "center", color: "#7b8897", fontSize: 12.5, background: "rgba(255,255,255,0.72)", padding: "12px 16px", borderRadius: 14 }}>
                发出一条短信后，点右下角「召唤回复」让 {activeChar?.name || "对方"} 回信。
              </div>
            )}
            {threadMessages.map((msg, idx) => {
              const showTime = separated(msg, threadMessages[idx - 1]);
              const mine = msg.direction === "outgoing";
              const hasTrans = Boolean(msg.translated && msg.translated !== msg.original);
              const showTrans = hasTrans && (state.autoExpandTranslation || translationOpen[msg.id]);
              return (
                <div key={msg.id} style={{ display: "flex", flexDirection: "column" }}>
                  {showTime && (
                    <div style={{ textAlign: "center", fontSize: 11, color: "#7f8c9b", margin: "10px 0 6px", textShadow: "0 1px 2px #fff" }}>{fmtStamp(msg.createdAt)}</div>
                  )}
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      alignItems: mine ? "flex-end" : "flex-start",
                      maxWidth: "82%",
                      alignSelf: mine ? "flex-end" : "flex-start",
                    }}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => {
                        if (hasTrans) setTranslationOpen(prev => ({ ...prev, [msg.id]: !prev[msg.id] }));
                        else setContextMsg(msg);
                      }}
                      onContextMenu={e => { e.preventDefault(); setContextMsg(msg); }}
                      style={{
                        position: "relative",
                        padding: "8px 13px",
                        borderRadius: 18,
                        borderBottomRightRadius: mine ? 6 : 18,
                        borderBottomLeftRadius: mine ? 18 : 6,
                        background: mine ? "#2693ff" : "#e9ebef",
                        color: mine ? "#fff" : "#18222e",
                        fontSize: 14.5,
                        lineHeight: 1.45,
                        whiteSpace: "pre-wrap",
                        wordBreak: "break-word",
                        opacity: msg.delivered ? 1 : 0.6,
                        cursor: "pointer",
                      }}
                    >
                      {msg.original}
                      {hasTrans && (
                        <span style={{ display: "block", fontSize: 10.5, opacity: 0.72, marginTop: 2 }}>
                          {showTrans ? "收起译文" : "点此展开译文"}
                        </span>
                      )}
                    </div>
                    {showTrans && (
                      <div style={{ marginTop: 4, padding: "5px 10px", borderRadius: 12, background: "rgba(255,255,255,0.9)", color: "#2c3a48", fontSize: 12.5, lineHeight: 1.45, border: "1px solid rgba(0,0,0,0.06)" }}>
                        {msg.translated}
                      </div>
                    )}
                    <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 2 }}>
                      {!msg.delivered && <span style={{ fontSize: 10.5, color: "#d63b3b" }}>未送达（已屏蔽）</span>}
                      {!!msg.reactions?.length && (
                        <span style={{ display: "inline-flex", gap: 2, padding: "1px 6px", borderRadius: 10, background: "rgba(255,255,255,0.92)", border: "1px solid rgba(0,0,0,0.08)", fontSize: 13 }}>
                          {msg.reactions.map(r => <span key={r.id}>{r.emoji}</span>)}
                        </span>
                      )}
                      <button type="button" onClick={() => setContextMsg(msg)} style={{ border: 0, background: "transparent", fontSize: 10.5, color: "#8391a0", cursor: "pointer", padding: "0 2px" }}>操作</button>
                    </div>
                  </div>
                </div>
              );
            })}
            {busy && (
              <div style={{ alignSelf: "flex-start", padding: "7px 14px", borderRadius: 16, background: "#e9ebef", color: "#556372", fontSize: 12.5 }}>对方正在输入…</div>
            )}
            <div ref={listEndRef} />
          </div>

          {error && (
            <div style={{ margin: "0 12px 6px", padding: "7px 11px", borderRadius: 10, background: "#ffefef", color: "#c0392b", fontSize: 12, display: "flex", justifyContent: "space-between", gap: 8 }}>
              <span>{error}</span>
              <button type="button" onClick={() => setError("")} style={{ border: 0, background: "transparent", color: "inherit", cursor: "pointer" }}><X size={14} /></button>
            </div>
          )}

          {/* 底部输入栏 */}
          <div style={{ flex: "none", display: "flex", alignItems: "center", gap: 7, padding: "8px 12px max(12px, env(safe-area-inset-bottom))", background: "rgba(255,255,255,0.92)", borderTop: "1px solid rgba(0,0,0,0.06)" }}>
            <input
              value={draft}
              onChange={e => setDraft(e.target.value)}
              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendOutgoing(); } }}
              placeholder={selectedThread.blockedByCharacter ? "对方已屏蔽该号码（仍可发出但未送达）" : "输入短信内容…"}
              style={{ flex: 1, minWidth: 0, height: 38, borderRadius: 19, border: "1px solid #d7dfe8", padding: "0 14px", outline: 0, fontSize: 14, background: "#fff" }}
            />
            <button
              type="button"
              onClick={sendOutgoing}
              disabled={!draft.trim()}
              aria-label="发送短信"
              style={{ width: 36, height: 36, borderRadius: 18, border: 0, background: draft.trim() ? "#087bf6" : "#c8d4e2", color: "#fff", display: "grid", placeItems: "center", cursor: "pointer", flexShrink: 0 }}
            >
              <Send size={16} />
            </button>
            <button
              type="button"
              onClick={() => { void triggerReply(threadMessages.at(-1)?.direction === "outgoing" ? "reply" : "summon"); }}
              disabled={busy}
              title="让角色回复短信"
              style={{ height: 36, borderRadius: 18, border: "1px solid #bcd8fa", background: "#eaf4ff", color: "#087bf6", padding: "0 11px", fontSize: 12, fontWeight: 600, display: "inline-flex", alignItems: "center", gap: 4, cursor: "pointer", flexShrink: 0 }}
            >
              <Sparkles size={14} />
              <span>{busy ? "回复中" : "回信"}</span>
            </button>
          </div>
        </div>
      )}

      {/* 4. 会话详情 */}
      {route === "detail" && selectedThread && (
        <div style={{ flex: 1, overflowY: "auto", padding: "16px 16px 32px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ padding: 14, borderRadius: 16, background: "#fff", border: "1px solid #e7ecf2", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontWeight: 700, fontSize: 16 }}>{charNameOf(selectedThread)}</div>
            <div style={{ fontSize: 12.5, color: "#687686" }}>当前发信号码：{selectedThread.identityId === "real" ? (selectedThread.number || "我的真实号码") : `${selectedThread.number}（虚拟小号）`}</div>
            {selectedThread.identityId !== "real" && (
              <div style={{ fontSize: 12.5 }}>
                身份认知：<span style={{ padding: "2px 8px", borderRadius: 8, background: AWARENESS_LABEL[selectedThread.awareness].bg, color: AWARENESS_LABEL[selectedThread.awareness].fg, fontWeight: 600 }}>{AWARENESS_LABEL[selectedThread.awareness].text}</span>
                {selectedThread.suspicion && <div style={{ marginTop: 4, color: "#7f6030", fontSize: 12 }}>角色记录线索：{selectedThread.suspicion}</div>}
              </div>
            )}
            {selectedThread.summary && <div style={{ fontSize: 12, color: "#556372", background: "#f6f8fb", padding: 9, borderRadius: 10 }}>角色已知摘要：{selectedThread.summary}</div>}
          </div>

          <div style={{ padding: 14, borderRadius: 16, background: "#fff", border: "1px solid #e7ecf2", display: "flex", flexDirection: "column", gap: 10 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12.5 }}>
              <span>联系人备注</span>
              <input
                className="ui-input"
                value={state.contactAliases[selectedThread.characterId] || ""}
                placeholder="留空则显示角色原名"
                onChange={e => {
                  const next = loadSms();
                  next.contactAliases[selectedThread.characterId] = e.target.value;
                  persist(next);
                }}
              />
            </label>
            <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
              <input className="ui-input" style={{ flex: 1 }} value={bgInput} onChange={e => setBgInput(e.target.value)} placeholder="会话背景图 URL（选填）" />
              <button type="button" onClick={() => {
                const next = loadSms();
                const live = next.threads.find(t => t.id === selectedThread.id);
                if (live) live.backgroundUrl = bgInput.trim();
                persist(next);
                onNotice?.("背景已更新");
              }} className="ui-btn ui-btn-outline text-xs">应用</button>
              <button type="button" onClick={() => fileRef.current?.click()} className="ui-btn ui-btn-outline text-xs" title="上传本地背景"><ImagePlus size={14} /></button>
              <input ref={fileRef} type="file" accept="image/*" style={{ display: "none" }} onChange={e => handleUploadBg(e.target.files?.[0])} />
            </div>
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <button
              type="button"
              onClick={() => {
                const next = loadSms();
                const live = next.threads.find(t => t.id === selectedThread.id);
                if (live) live.blockedByMe = !live.blockedByMe;
                persist(next);
              }}
              style={{ height: 42, borderRadius: 12, border: "1px solid #e2e8f0", background: "#fff", color: selectedThread.blockedByMe ? "#2c7a4b" : "#c0392b", fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, cursor: "pointer" }}
            >
              {selectedThread.blockedByMe ? <><ShieldOff size={15} /> 解除我方拉黑</> : <><Ban size={15} /> 拉黑对方号码</>}
            </button>
            {selectedThread.blockedByCharacter && (
              <button
                type="button"
                onClick={() => {
                  const next = loadSms();
                  const live = next.threads.find(t => t.id === selectedThread.id);
                  if (live) live.blockedByCharacter = false;
                  persist(next);
                }}
                style={{ height: 40, borderRadius: 12, border: "1px solid #e2e8f0", background: "#fff", color: "#4a5868", fontSize: 12.5, cursor: "pointer" }}
              >
                手动解除对方屏蔽（上帝视角）
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (!window.confirm("删除整条短信会话记录？")) return;
                const next = loadSms();
                next.threads = next.threads.filter(t => t.id !== selectedThread.id);
                next.messages = next.messages.filter(m => m.threadId !== selectedThread.id);
                persist(next);
                setSelectedId(null);
                setRoute("list");
              }}
              style={{ height: 42, borderRadius: 12, border: 0, background: "#ffeded", color: "#c0392b", fontWeight: 600, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, cursor: "pointer" }}
            >
              <Trash2 size={15} /> 删除此会话
            </button>
          </div>
        </div>
      )}

      {/* 5. 号码与全局设置 */}
      {route === "settings" && (
        <div style={{ flex: 1, overflowY: "auto", padding: "16px 16px 32px", display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ padding: 14, borderRadius: 16, background: "#fff", border: "1px solid #e7ecf2", display: "flex", flexDirection: "column", gap: 10 }}>
            <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 13 }}>
              <span style={{ fontWeight: 600 }}>我的真实号码</span>
              <input
                className="ui-input"
                value={state.realNumber}
                placeholder="例如：+86 138 0000 1234"
                onChange={e => {
                  const next = loadSms();
                  next.realNumber = e.target.value;
                  persist(next);
                }}
              />
            </label>
            <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 13 }}>
              <span>收到外语短信默认展开简体中文译文</span>
              <input
                type="checkbox"
                checked={state.autoExpandTranslation}
                onChange={e => {
                  const next = loadSms();
                  next.autoExpandTranslation = e.target.checked;
                  persist(next);
                }}
              />
            </label>
          </div>
          <div style={{ padding: 14, borderRadius: 16, background: "#fff", border: "1px solid #e7ecf2", display: "flex", flexDirection: "column", gap: 8 }}>
            <div style={{ fontWeight: 600, fontSize: 13 }}>我的虚拟小号（{state.identities.length}）</div>
            <div style={{ display: "flex", gap: 8 }}>
              <select value={regionCode} onChange={e => setRegionCode(e.target.value)} className="ui-select" style={{ flex: 1 }}>
                {SMS_REGIONS.map(r => <option key={r.code} value={r.code}>{r.name}</option>)}
              </select>
              <button type="button" onClick={createAndPickVirtual} className="ui-btn ui-btn-primary text-xs">新增小号</button>
            </div>
            {state.identities.map(id => (
              <div key={id.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "8px 10px", borderRadius: 10, background: "#f6f8fb", fontSize: 12.5 }}>
                <span>{id.number}</span>
                <button
                  type="button"
                  onClick={() => {
                    const next = loadSms();
                    next.identities = next.identities.filter(x => x.id !== id.id);
                    persist(next);
                  }}
                  style={{ border: 0, background: "transparent", color: "#c0392b", cursor: "pointer" }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 气泡操作弹窗 */}
      {contextMsg && (
        <div onClick={() => { setContextMsg(null); setEditDraft(null); }} style={{ position: "absolute", inset: 0, zIndex: 20, background: "rgba(20,30,45,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center", padding: 14 }}>
          <div onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 380, borderRadius: 18, background: "#fff", padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
            {editDraft ? (
              <>
                <div style={{ fontWeight: 700, fontSize: 14 }}>编辑短信</div>
                <textarea rows={3} className="ui-textarea" value={editDraft.original} onChange={e => setEditDraft({ ...editDraft, original: e.target.value })} />
                {contextMsg.direction === "incoming" && (
                  <textarea rows={2} className="ui-textarea" placeholder="译文（选填）" value={editDraft.translated} onChange={e => setEditDraft({ ...editDraft, translated: e.target.value })} />
                )}
                <div style={{ display: "flex", gap: 8 }}>
                  <button type="button" className="ui-btn ui-btn-ghost flex-1" onClick={() => setEditDraft(null)}>取消</button>
                  <button type="button" className="ui-btn ui-btn-primary flex-1" onClick={handleSaveEdit}><Check size={14} className="inline mr-1" />保存</button>
                </div>
              </>
            ) : (
              <>
                {contextMsg.direction === "incoming" && (
                  <div style={{ display: "flex", gap: 4, overflowX: "auto", paddingBottom: 4 }}>
                    {state.emojiChoices.slice(0, 12).map(em => (
                      <button key={em} type="button" onClick={() => toggleReaction(contextMsg, em)} style={{ fontSize: 20, border: 0, background: "#f3f6fa", borderRadius: 10, width: 34, height: 34, flexShrink: 0, cursor: "pointer" }}>{em}</button>
                    ))}
                  </div>
                )}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <button type="button" className="ui-btn ui-btn-outline text-xs" onClick={() => { void navigator.clipboard?.writeText(contextMsg.original); setContextMsg(null); onNotice?.("已复制"); }}><Copy size={13} className="inline mr-1" />复制</button>
                  <button type="button" className="ui-btn ui-btn-outline text-xs" onClick={() => setEditDraft({ original: contextMsg.original, translated: contextMsg.translated || "" })}><Pencil size={13} className="inline mr-1" />编辑</button>
                  {contextMsg.direction === "incoming" && (
                    <>
                      <button type="button" className="ui-btn ui-btn-outline text-xs" onClick={() => { void regenerateMessage(contextMsg, "single"); }}><RotateCcw size={13} className="inline mr-1" />重写此条</button>
                      <button type="button" className="ui-btn ui-btn-outline text-xs" onClick={() => { void regenerateMessage(contextMsg, "batch"); }}><RotateCcw size={13} className="inline mr-1" />重写本轮</button>
                    </>
                  )}
                  <button type="button" className="ui-btn ui-btn-outline text-xs" style={{ color: "#c0392b", gridColumn: "1 / -1" }} onClick={() => handleDeleteMsg(contextMsg)}><Trash2 size={13} className="inline mr-1" />删除短信</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
