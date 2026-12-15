"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Archive, ArrowLeft, Check, Clock3, ImagePlus, Plus, RefreshCw,
  Send, Settings2, Share2, Sparkles, Trash2, UserCheck, X,
} from "lucide-react";
import { loadCharacters } from "@/lib/character-storage";
import { resolveUserIdentity } from "@/lib/settings-storage";
import {
  loadBoxState, newBoxId, QUESTION_BOX_UPDATED_EVENT, saveBoxState,
  type BoxProfile, type BoxQuestion, type BoxSession, type BoxState, type BoxTopicMode,
} from "@/lib/question-box-storage";
import { generateBoxAnswers, generateBoxRefresh } from "@/lib/question-box-engine";
import { shareQuestionBoxToChat, type QuestionBoxSnapshot } from "@/lib/question-box-chat";

const PRESET_HOURS = [3, 12, 24, 72] as const;

const fmtAt = (t: number) =>
  new Date(t).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

const fmtLeft = (end: number, now: number) => {
  const m = Math.max(0, Math.ceil((end - now) / 60000));
  if (m >= 1440) return `${Math.ceil(m / 1440)} 天`;
  if (m >= 60) return `${Math.ceil(m / 60)} 小时`;
  return `${m} 分钟`;
};

export function QuestionBoxPanel({ onNotice }: { onNotice?: (text: string) => void }) {
  const [state, setState] = useState<BoxState>(() => loadBoxState());
  const [page, setPage] = useState<"home" | "box" | "archive">("home");
  const [boxOrigin, setBoxOrigin] = useState<"home" | "archive">("home");
  const [boxId, setBoxId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<"open_user" | "open_char" | "profile" | "share" | null>(null);

  // 开箱表单
  const [duration, setDuration] = useState<number>(24);
  const [customHours, setCustomHours] = useState("24");
  const [topicMode, setTopicMode] = useState<BoxTopicMode>("persona");
  const [topic, setTopic] = useState("");
  const [maxQ, setMaxQ] = useState(3);
  const [selectedCharIds, setSelectedCharIds] = useState<string[]>([]);
  const [participants, setParticipants] = useState<string[]>([]);

  // 箱内交互
  const [askDraft, setAskDraft] = useState("");
  const [mixWithStrangers, setMixWithStrangers] = useState(true);
  const [answerDrafts, setAnswerDrafts] = useState<Record<string, string>>({});
  const [expandedTrans, setExpandedTrans] = useState<Record<string, boolean>>({});
  const [shareTarget, setShareTarget] = useState<QuestionBoxSnapshot | null>(null);

  // 马甲编辑
  const [profileOwnerId, setProfileOwnerId] = useState<string>("user");
  const [profileNick, setProfileNick] = useState("");
  const [profileAvatar, setProfileAvatar] = useState("");
  const [profileCover, setProfileCover] = useState("");

  const characters = useMemo(() => loadCharacters(), [page, modal]);
  const userIdentity = useMemo(() => resolveUserIdentity(undefined, "chat"), [page]);

  useEffect(() => {
    const sync = () => setState(loadBoxState());
    window.addEventListener(QUESTION_BOX_UPDATED_EVENT, sync);
    const timer = window.setInterval(() => setNow(Date.now()), 30000);
    return () => {
      window.removeEventListener(QUESTION_BOX_UPDATED_EVENT, sync);
      window.clearInterval(timer);
    };
  }, []);

  const persist = (next: BoxState) => {
    saveBoxState(next);
    setState({ ...next });
  };

  const updateBox = (id: string, fn: (row: BoxSession) => BoxSession) => {
    const fresh = loadBoxState();
    persist({ ...fresh, sessions: fresh.sessions.map(r => (r.id === id ? fn(r) : r)) });
  };

  const activeBoxes = useMemo(
    () => state.sessions.filter(b => b.endsAt > now).sort((a, b) => (a.ownerId === "user" ? -1 : b.ownerId === "user" ? 1 : a.endsAt - b.endsAt)),
    [state.sessions, now],
  );
  const closedBoxes = useMemo(
    () => state.sessions.filter(b => b.endsAt <= now).sort((a, b) => b.endsAt - a.endsAt),
    [state.sessions, now],
  );
  const activeBox = state.sessions.find(b => b.id === boxId) ?? null;
  const activeBoxOpen = Boolean(activeBox && activeBox.endsAt > now);

  const baseName = (ownerId: string) =>
    ownerId === "user" ? (userIdentity?.name || "我") : (characters.find(c => c.id === ownerId)?.name || "角色");
  const fallbackAvatar = (ownerId: string) =>
    ownerId === "user" ? (userIdentity?.avatarUrl || "") : (characters.find(c => c.id === ownerId)?.avatar || "");
  const profileOf = (ownerId: string, archived = false, row?: BoxSession): BoxProfile =>
    archived ? (row?.profileSnapshot || {}) : (state.profiles[ownerId] || {});
  const displayName = (ownerId: string, archived = false, row?: BoxSession) =>
    profileOf(ownerId, archived, row).nickname?.trim() || baseName(ownerId);

  const openBox = (row: BoxSession) => {
    setBoxOrigin(row.endsAt > now ? "home" : "archive");
    setBoxId(row.id);
    setPage("box");
  };

  const openProfileEditor = (ownerId: string) => {
    const p = state.profiles[ownerId] || {};
    setProfileOwnerId(ownerId);
    setProfileNick(p.nickname || "");
    setProfileAvatar(p.avatarUrl || "");
    setProfileCover(p.coverUrl || "");
    setModal("profile");
  };

  const handleSaveProfile = () => {
    const fresh = loadBoxState();
    fresh.profiles[profileOwnerId] = {
      nickname: profileNick.trim().slice(0, 32) || undefined,
      avatarUrl: profileAvatar.trim() || undefined,
      coverUrl: profileCover.trim() || undefined,
    };
    persist(fresh);
    setModal(null);
    onNotice?.("提问箱马甲资料已保存");
  };

  const handleStartUserBox = () => {
    if (state.sessions.some(b => b.ownerId === "user" && b.endsAt > Date.now())) {
      onNotice?.("你的提问箱正在开放中，先看看里面的问题吧");
      return;
    }
    const hrs = duration === 0 ? Number(customHours) : duration;
    if (!Number.isFinite(hrs) || hrs < 1 || hrs > 720) {
      onNotice?.("开放时长请输入 1–720 小时");
      return;
    }
    const startAt = Date.now();
    const fresh = loadBoxState();
    const row: BoxSession = {
      id: newBoxId(),
      ownerId: "user",
      startsAt: startAt,
      endsAt: startAt + hrs * 3600_000,
      topicMode: topic.trim() ? "custom" : "free",
      topic: topic.trim().slice(0, 80),
      maxQuestions: maxQ,
      participantIds: participants.length > 0 ? [...participants] : undefined,
      lastArrivalAt: startAt,
      questions: [],
      profileSnapshot: { ...(fresh.profiles.user || {}) },
    };
    persist({ ...fresh, sessions: [row, ...fresh.sessions] });
    setTopic("");
    setModal(null);
    openBox(row);
    onNotice?.("你的匿名提问箱已开箱，点「刷新来题」接收匿名提问");
  };

  const handleStartCharBoxes = () => {
    const available = characters.filter(c => !state.sessions.some(b => b.ownerId === c.id && b.endsAt > Date.now()));
    if (available.length === 0) { onNotice?.("没有可新开箱的角色了"); return; }
    const chosen = selectedCharIds.length > 0
      ? available.filter(c => selectedCharIds.includes(c.id))
      : [...available].sort(() => Math.random() - 0.5).slice(0, Math.min(2, available.length));
    if (chosen.length === 0) { onNotice?.("选中的角色都已开箱"); return; }
    const hrs = duration === 0 ? Number(customHours) : duration;
    if (!Number.isFinite(hrs) || hrs < 1 || hrs > 720) { onNotice?.("开放时长请输入 1–720 小时"); return; }
    const startAt = Date.now();
    const fresh = loadBoxState();
    const created: BoxSession[] = chosen.map(c => ({
      id: newBoxId(),
      ownerId: c.id,
      startsAt: startAt,
      endsAt: startAt + hrs * 3600_000,
      topicMode,
      topic: topicMode === "custom" ? topic.trim().slice(0, 80) : "",
      maxQuestions: maxQ,
      lastArrivalAt: startAt,
      questions: [],
      profileSnapshot: { ...(fresh.profiles[c.id] || {}) },
    }));
    persist({ ...fresh, sessions: [...created, ...fresh.sessions] });
    setSelectedCharIds([]);
    setTopic("");
    setModal(null);
    if (created.length === 1) openBox(created[0]);
    onNotice?.(`已为 ${created.length} 位角色开启限时提问箱`);
  };

  const handleRefreshQuestions = async (box: BoxSession) => {
    if (busy || box.endsAt <= Date.now()) return;
    setBusy(true);
    try {
      const res = await generateBoxRefresh(box, box.maxQuestions || 3, true);
      const answeredMap = new Map(res.answers.map(a => [a.id, a]));
      updateBox(box.id, row => ({
        ...row,
        topic: res.topic || row.topic,
        lastArrivalAt: Date.now(),
        questions: [
          ...row.questions.map(q => {
            const ans = answeredMap.get(q.id);
            return ans && !q.answer ? { ...q, answer: { original: ans.original, translated: ans.translated, createdAt: Date.now() } } : q;
          }),
          ...res.questions,
        ],
      }));
      onNotice?.(
        res.answers.length > 0
          ? `收到 ${res.questions.length} 条新匿名提问，且 TA 挑答了 ${res.answers.length} 题`
          : `收到 ${res.questions.length} 条新匿名提问`,
      );
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : "刷新来题失败");
    } finally {
      setBusy(false);
    }
  };

  const handleDeliverUserQuestion = async (box: BoxSession) => {
    const text = askDraft.trim();
    if (!text || busy || box.ownerId === "user") return;
    const userQ: BoxQuestion = {
      id: newBoxId(),
      recipientId: box.ownerId,
      senderId: "user",
      senderName: "匿名",
      text,
      createdAt: Date.now(),
    };
    updateBox(box.id, row => ({ ...row, questions: [...row.questions, userQ] }));
    setAskDraft("");
    if (mixWithStrangers) {
      setBusy(true);
      try {
        const freshBox = loadBoxState().sessions.find(b => b.id === box.id) || box;
        const res = await generateBoxRefresh(freshBox, 2, false);
        if (res.questions.length > 0) {
          updateBox(box.id, row => {
            // 把你的问题和路人问题打散顺序，彻底防剧透
            const combined = [...row.questions, ...res.questions];
            const tail = combined.slice(-(res.questions.length + 1)).sort(() => Math.random() - 0.5);
            return { ...row, questions: [...combined.slice(0, -(res.questions.length + 1)), ...tail] };
          });
        }
        onNotice?.("你的匿名提问已混入路人投稿中投递");
      } catch {
        onNotice?.("你的匿名提问已单独投递");
      } finally {
        setBusy(false);
      }
    } else {
      onNotice?.("你的匿名提问已投递（身份对角色保密）");
    }
  };

  const handleTriggerCharAnswers = async (box: BoxSession) => {
    if (busy || box.ownerId === "user") return;
    const pendingCount = box.questions.filter(q => !q.answer).length;
    if (pendingCount === 0) { onNotice?.("箱子里还没有待回答的问题"); return; }
    setBusy(true);
    try {
      const answers = await generateBoxAnswers(box, true);
      if (answers.length === 0) {
        onNotice?.("TA 翻看了一圈，暂时不想回答任何一条");
        return;
      }
      const map = new Map(answers.map(a => [a.id, a]));
      updateBox(box.id, row => ({
        ...row,
        questions: row.questions.map(q => {
          const a = map.get(q.id);
          return a && !q.answer ? { ...q, answer: { original: a.original, translated: a.translated, createdAt: Date.now() } } : q;
        }),
      }));
      onNotice?.(`${displayName(box.ownerId)} 挑选并回答了 ${answers.length} 条匿名提问`);
    } catch (err) {
      onNotice?.(err instanceof Error ? err.message : "角色回答失败");
    } finally {
      setBusy(false);
    }
  };

  const handleAnswerMyBox = (box: BoxSession, q: BoxQuestion) => {
    const text = (answerDrafts[q.id] || "").trim();
    if (!text) return;
    updateBox(box.id, row => ({
      ...row,
      questions: row.questions.map(item =>
        item.id === q.id ? { ...item, answer: { original: text, createdAt: Date.now() } } : item,
      ),
    }));
    setAnswerDrafts(prev => ({ ...prev, [q.id]: "" }));
    onNotice?.("已写下回答（发卡片到私聊可和 TA 核验掉马）");
  };

  const handleSealEarly = (box: BoxSession) => {
    updateBox(box.id, row => ({ ...row, endsAt: Date.now() - 1000, profileSnapshot: { ...(state.profiles[row.ownerId] || {}) } }));
    onNotice?.("已提前封箱并归档");
  };

  const handleDeleteBox = (id: string) => {
    if (!window.confirm("删除这期提问箱和全部问答记录？")) return;
    const fresh = loadBoxState();
    persist({ ...fresh, sessions: fresh.sessions.filter(b => b.id !== id) });
    if (boxId === id) { setBoxId(null); setPage("home"); }
  };

  const handlePickImage = (file: File | undefined, setter: (url: string) => void) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { if (typeof reader.result === "string") setter(reader.result); };
    reader.readAsDataURL(file);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      {/* 首页 / 归档视图 */}
      {page !== "box" && (
        <>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" onClick={() => setPage("home")} className={`rounded-full px-3.5 py-1.5 text-xs font-medium ${page === "home" ? "bg-[#2b2d30] text-white" : "bg-white text-[#5e6166] border border-[#e3e3df]"}`}>进行中（{activeBoxes.length}）</button>
            <button type="button" onClick={() => setPage("archive")} className={`rounded-full px-3.5 py-1.5 text-xs font-medium inline-flex items-center gap-1 ${page === "archive" ? "bg-[#2b2d30] text-white" : "bg-white text-[#5e6166] border border-[#e3e3df]"}`}><Archive size={12} /> 历史归档（{closedBoxes.length}）</button>
            <button type="button" onClick={() => openProfileEditor("user")} className="ml-auto rounded-full bg-white border border-[#e3e3df] px-3 py-1.5 text-xs text-[#5e6166] inline-flex items-center gap-1"><Settings2 size={12} /> 马甲</button>
          </div>

          {page === "home" && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <button type="button" onClick={() => { setTopic(""); setModal("open_user"); }} style={{ padding: "12px 10px", borderRadius: 14, border: "1px solid #dfe2e6", background: "#fff", textAlign: "left", cursor: "pointer" }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, display: "flex", alignItems: "center", gap: 5 }}><Plus size={14} /> 我来开一箱</div>
                <div style={{ fontSize: 11, color: "#7a7f87", marginTop: 3 }}>熟人与路人匿名混投</div>
              </button>
              <button type="button" onClick={() => { setTopic(""); setModal("open_char"); }} style={{ padding: "12px 10px", borderRadius: 14, border: "1px solid #dfe2e6", background: "#fff", textAlign: "left", cursor: "pointer" }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, display: "flex", alignItems: "center", gap: 5 }}><Sparkles size={14} /> 让角色开箱</div>
                <div style={{ fontSize: 11, color: "#7a7f87", marginTop: 3 }}>匿名混投 · TA 自由挑答</div>
              </button>
            </div>
          )}

          {(() => {
            const list = page === "home" ? activeBoxes : closedBoxes;
            if (list.length === 0) {
              return (
                <div style={{ textAlign: "center", padding: "42px 16px", borderRadius: 16, background: "#fff", border: "1px solid #e7e7e3", color: "#83878e", fontSize: 12.5, lineHeight: 1.7 }}>
                  {page === "home" ? "当前没有开放中的限时提问箱。点上方「我来开一箱」或「让角色开箱」开启一期。" : "还没有已封箱的历史归档。"}
                </div>
              );
            }
            return (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                {list.map(row => {
                  const archived = row.endsAt <= now;
                  const p = profileOf(row.ownerId, archived, row);
                  const avatar = p.avatarUrl || fallbackAvatar(row.ownerId);
                  const answeredCount = row.questions.filter(q => q.answer).length;
                  return (
                    <button
                      key={row.id}
                      type="button"
                      onClick={() => openBox(row)}
                      style={{ position: "relative", overflow: "hidden", width: "100%", textAlign: "left", borderRadius: 16, border: "1px solid #e3e4e0", background: "#fff", padding: 0, cursor: "pointer" }}
                    >
                      {p.coverUrl && <div style={{ height: 68, background: `url("${p.coverUrl}") center/cover no-repeat` }} />}
                      <div style={{ padding: "12px 14px", display: "flex", alignItems: "center", gap: 11 }}>
                        <div style={{ width: 42, height: 42, borderRadius: 21, overflow: "hidden", background: "#eaecef", display: "grid", placeItems: "center", fontWeight: 700, flexShrink: 0 }}>
                          {avatar ? <img src={avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : displayName(row.ownerId, archived, row).slice(0, 1)}
                        </div>
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
                            <strong style={{ fontSize: 14 }}>{displayName(row.ownerId, archived, row)} 的提问箱</strong>
                            <span style={{ fontSize: 11, color: archived ? "#8a8d93" : "#2c7a4b", display: "inline-flex", alignItems: "center", gap: 3 }}>
                              <Clock3 size={11} /> {archived ? "已封箱" : `剩 ${fmtLeft(row.endsAt, now)}`}
                            </span>
                          </div>
                          <div style={{ fontSize: 12, color: "#686c73", marginTop: 3 }}>
                            {row.topic ? `主题「${row.topic}」· ` : ""}{row.questions.length} 条来信 · 已答 {answeredCount}
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })()}
        </>
      )}

      {/* 单个提问箱详情页 */}
      {page === "box" && activeBox && (() => {
        const archived = !activeBoxOpen;
        const p = profileOf(activeBox.ownerId, archived, activeBox);
        const ownerLabel = displayName(activeBox.ownerId, archived, activeBox);
        const avatar = p.avatarUrl || fallbackAvatar(activeBox.ownerId);
        return (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <button type="button" onClick={() => setPage(boxOrigin)} className="rounded-full bg-white border border-[#e3e3df] px-3 py-1.5 text-xs inline-flex items-center gap-1"><ArrowLeft size={13} /> 返回箱子列表</button>
              <div style={{ display: "flex", gap: 6 }}>
                {!archived && (
                  <button type="button" onClick={() => openProfileEditor(activeBox.ownerId)} className="rounded-full bg-white border border-[#e3e3df] px-2.5 py-1 text-xs text-[#555]">改马甲</button>
                )}
                {!archived && (
                  <button type="button" onClick={() => handleSealEarly(activeBox)} className="rounded-full bg-white border border-[#e3e3df] px-2.5 py-1 text-xs text-[#7c5c2b]">提前封箱</button>
                )}
                <button type="button" onClick={() => handleDeleteBox(activeBox.id)} className="rounded-full bg-white border border-[#e3e3df] px-2 py-1 text-xs text-[#c0392b]" aria-label="删除箱子"><Trash2 size={13} /></button>
              </div>
            </div>

            {/* 头部信息卡 */}
            <div style={{ overflow: "hidden", borderRadius: 16, background: "#fff", border: "1px solid #e3e4e0" }}>
              {p.coverUrl && <div style={{ height: 92, background: `url("${p.coverUrl}") center/cover no-repeat` }} />}
              <div style={{ padding: 14, display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 48, height: 48, borderRadius: 24, overflow: "hidden", background: "#eaecef", display: "grid", placeItems: "center", fontWeight: 700, flexShrink: 0 }}>
                  {avatar ? <img src={avatar} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : ownerLabel.slice(0, 1)}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 15 }}>{ownerLabel}</div>
                  <div style={{ fontSize: 12, color: "#6d7178", marginTop: 2 }}>
                    {activeBox.topic ? `主题「${activeBox.topic}」` : "自由提问"} · {archived ? `已于 ${fmtAt(activeBox.endsAt)} 封箱` : `剩余 ${fmtLeft(activeBox.endsAt, now)}`}
                  </div>
                </div>
              </div>
              {!archived && (
                <div style={{ padding: "0 14px 14px", display: "flex", flexWrap: "wrap", gap: 8 }}>
                  <button type="button" disabled={busy} onClick={() => { void handleRefreshQuestions(activeBox); }} className="ui-btn ui-btn-primary text-xs" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <RefreshCw size={13} className={busy ? "animate-spin" : ""} />
                    <span>{busy ? "刷新中…" : "刷新来题"}</span>
                  </button>
                  {activeBox.ownerId !== "user" && (
                    <button type="button" disabled={busy} onClick={() => { void handleTriggerCharAnswers(activeBox); }} className="ui-btn ui-btn-outline text-xs" style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                      <Sparkles size={13} />
                      <span>让 {ownerLabel} 挑答</span>
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* 匿名投题区（仅角色开放中的箱子） */}
            {!archived && activeBox.ownerId !== "user" && (
              <div style={{ padding: 13, borderRadius: 16, background: "#fff", border: "1px solid #e3e4e0", display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>给 {ownerLabel} 匿名投一题（绝不透传你的身份）</div>
                <textarea rows={2} value={askDraft} onChange={e => setAskDraft(e.target.value)} placeholder="写下你想匿名问 TA 的话…" className="ui-textarea" style={{ fontSize: 13 }} />
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                  <label style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 11.5, color: "#686c73" }}>
                    <input type="checkbox" checked={mixWithStrangers} onChange={e => setMixWithStrangers(e.target.checked)} />
                    <span>混入路人问题打散顺序</span>
                  </label>
                  <button type="button" disabled={busy || !askDraft.trim()} onClick={() => { void handleDeliverUserQuestion(activeBox); }} className="ui-btn ui-btn-primary text-xs" style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Send size={12} /> 匿名投递
                  </button>
                </div>
              </div>
            )}

            {/* 问题与回答列表 */}
            {activeBox.questions.length === 0 ? (
              <div style={{ textAlign: "center", padding: "32px 14px", borderRadius: 16, background: "#fff", border: "1px solid #e3e4e0", color: "#878b92", fontSize: 12.5 }}>
                箱子还是空的，点上方「刷新来题」看看谁会悄悄发来匿名提问。
              </div>
            ) : (
              [...activeBox.questions].reverse().map(q => {
                const hasTrans = Boolean(q.answer?.translated && q.answer.translated !== q.answer.original);
                const transShown = hasTrans && expandedTrans[q.id];
                return (
                  <div key={q.id} style={{ padding: 14, borderRadius: 16, background: "#fff", border: "1px solid #e3e4e0", display: "flex", flexDirection: "column", gap: 8 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, fontSize: 11, color: "#8a8e96" }}>
                      <span>匿名来信 · {fmtAt(q.createdAt)}</span>
                      <div style={{ display: "flex", gap: 6 }}>
                        <button
                          type="button"
                          title="分享卡片到私聊（可用于掉马认领）"
                          onClick={() => {
                            setShareTarget({
                              boxId: activeBox.id,
                              questionId: q.id,
                              ownerName: ownerLabel,
                              question: q.text,
                              answer: q.answer ? { name: ownerLabel, original: q.answer.original, translated: q.answer.translated } : undefined,
                            });
                            setModal("share");
                          }}
                          style={{ border: 0, background: "transparent", color: "#556372", display: "inline-flex", alignItems: "center", gap: 3, cursor: "pointer", fontSize: 11 }}
                        >
                          <Share2 size={12} /> 分享掉马
                        </button>
                        <button
                          type="button"
                          onClick={() => updateBox(activeBox.id, row => ({ ...row, questions: row.questions.filter(item => item.id !== q.id) }))}
                          style={{ border: 0, background: "transparent", color: "#b24949", cursor: "pointer" }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                    </div>
                    <div style={{ fontSize: 14, fontWeight: 600, lineHeight: 1.55 }}>{q.text}</div>
                    {q.answer ? (
                      <div style={{ padding: "10px 12px", borderRadius: 12, background: "#f6f7f5", fontSize: 13.5, lineHeight: 1.6 }}>
                        <div style={{ fontSize: 11, color: "#7a7e86", marginBottom: 4 }}>{ownerLabel} 的回答</div>
                        <div style={{ whiteSpace: "pre-wrap" }}>{q.answer.original}</div>
                        {hasTrans && (
                          <>
                            <button type="button" onClick={() => setExpandedTrans(prev => ({ ...prev, [q.id]: !prev[q.id] }))} style={{ marginTop: 6, border: 0, background: "transparent", color: "#4a6b8c", fontSize: 11.5, padding: 0, cursor: "pointer" }}>
                              {transShown ? "收起中文译文" : "展开中文译文"}
                            </button>
                            {transShown && <div style={{ marginTop: 4, fontSize: 12.5, color: "#4a525c", borderTop: "1px dashed #dcdfd9", paddingTop: 6 }}>{q.answer.translated}</div>}
                          </>
                        )}
                      </div>
                    ) : activeBox.ownerId === "user" && !archived ? (
                      <div style={{ display: "flex", gap: 6 }}>
                        <input
                          className="ui-input"
                          style={{ flex: 1, fontSize: 13 }}
                          value={answerDrafts[q.id] || ""}
                          placeholder="写下你的公开回答…"
                          onChange={e => setAnswerDrafts(prev => ({ ...prev, [q.id]: e.target.value }))}
                        />
                        <button type="button" onClick={() => handleAnswerMyBox(activeBox, q)} className="ui-btn ui-btn-primary text-xs">回答</button>
                      </div>
                    ) : (
                      <div style={{ fontSize: 11.5, color: "#9aa0a8" }}>暂未获答</div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        );
      })()}

      {/* 弹窗：开我的箱 / 让角色开箱 */}
      {(modal === "open_user" || modal === "open_char") && (
        <div onClick={() => setModal(null)} style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(20,25,35,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center", padding: 14 }}>
          <div onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 400, maxHeight: "82vh", overflowY: "auto", borderRadius: 20, background: "#fff", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <strong style={{ fontSize: 15 }}>{modal === "open_user" ? "开启我的限时提问箱" : "为角色开启限时提问箱"}</strong>
              <button type="button" onClick={() => setModal(null)} style={{ border: 0, background: "transparent", cursor: "pointer" }}><X size={18} /></button>
            </div>
            <div>
              <div style={{ fontSize: 12, color: "#686c73", marginBottom: 6 }}>开放时长（到期自动封箱归档）</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {PRESET_HOURS.map(h => (
                  <button key={h} type="button" onClick={() => setDuration(h)} className={`rounded-full px-3 py-1 text-xs ${duration === h ? "bg-[#2b2d30] text-white" : "bg-[#f2f3f5] text-[#4a4e54]"}`}>{h} 小时</button>
                ))}
                <button type="button" onClick={() => setDuration(0)} className={`rounded-full px-3 py-1 text-xs ${duration === 0 ? "bg-[#2b2d30] text-white" : "bg-[#f2f3f5] text-[#4a4e54]"}`}>自定义</button>
              </div>
              {duration === 0 && (
                <input type="number" min={1} max={720} value={customHours} onChange={e => setCustomHours(e.target.value)} className="ui-input mt-2 w-32" placeholder="小时数" />
              )}
            </div>
            {modal === "open_char" && (
              <div>
                <div style={{ fontSize: 12, color: "#686c73", marginBottom: 6 }}>主题方式</div>
                <div style={{ display: "flex", gap: 6 }}>
                  {([["persona", "角色自定"], ["custom", "我指定主题"], ["free", "无限制"]] as const).map(([m, label]) => (
                    <button key={m} type="button" onClick={() => setTopicMode(m)} className={`flex-1 rounded-xl py-1.5 text-xs ${topicMode === m ? "bg-[#2b2d30] text-white" : "bg-[#f2f3f5] text-[#4a4e54]"}`}>{label}</button>
                  ))}
                </div>
              </div>
            )}
            {(modal === "open_user" || topicMode === "custom") && (
              <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12, color: "#686c73" }}>
                <span>本期主题（选填）</span>
                <input className="ui-input" value={topic} onChange={e => setTopic(e.target.value)} placeholder="例如：最近让你心跳加速的小事" maxLength={80} />
              </label>
            )}
            <label style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: 12, color: "#686c73" }}>
              <span>每次刷新新增问题数（1–8）</span>
              <input type="number" min={1} max={8} value={maxQ} onChange={e => setMaxQ(Math.max(1, Math.min(8, Number(e.target.value) || 3)))} className="ui-input" style={{ width: 72 }} />
            </label>
            {modal === "open_user" ? (
              <div>
                <div style={{ fontSize: 12, color: "#686c73", marginBottom: 6 }}>可能混在匿名人群里的熟人角色（不选则随机抽 1–3 位）</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {characters.map(c => {
                    const on = participants.includes(c.id);
                    return (
                      <button key={c.id} type="button" onClick={() => setParticipants(prev => on ? prev.filter(i => i !== c.id) : [...prev, c.id])} className={`rounded-full px-3 py-1 text-xs ${on ? "bg-[#2b2d30] text-white" : "bg-[#f2f3f5] text-[#4a4e54]"}`}>{c.name}</button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div>
                <div style={{ fontSize: 12, color: "#686c73", marginBottom: 6 }}>选择要开箱的角色（不选则随机开 1–2 位）</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {characters.map(c => {
                    const on = selectedCharIds.includes(c.id);
                    return (
                      <button key={c.id} type="button" onClick={() => setSelectedCharIds(prev => on ? prev.filter(i => i !== c.id) : [...prev, c.id])} className={`rounded-full px-3 py-1 text-xs ${on ? "bg-[#2b2d30] text-white" : "bg-[#f2f3f5] text-[#4a4e54]"}`}>{c.name}</button>
                    );
                  })}
                </div>
              </div>
            )}
            <button type="button" className="ui-btn ui-btn-primary w-full" onClick={modal === "open_user" ? handleStartUserBox : handleStartCharBoxes}>
              <Check size={14} className="inline mr-1" /> 确认开箱
            </button>
          </div>
        </div>
      )}

      {/* 弹窗：独立马甲设置 */}
      {modal === "profile" && (
        <div onClick={() => setModal(null)} style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(20,25,35,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center", padding: 14 }}>
          <div onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 400, borderRadius: 20, background: "#fff", padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <strong style={{ fontSize: 15 }}>提问箱马甲（{baseName(profileOwnerId)}）</strong>
              <button type="button" onClick={() => setModal(null)} style={{ border: 0, background: "transparent", cursor: "pointer" }}><X size={18} /></button>
            </div>
            <label style={{ fontSize: 12, color: "#686c73" }}>马甲昵称<input className="ui-input mt-1 w-full" value={profileNick} onChange={e => setProfileNick(e.target.value)} placeholder="留空则用默认名称" maxLength={32} /></label>
            <label style={{ fontSize: 12, color: "#686c73" }}>头像图片 URL 或上传<div className="mt-1 flex gap-2"><input className="ui-input flex-1" value={profileAvatar} onChange={e => setProfileAvatar(e.target.value)} placeholder="图片 URL" /><label className="ui-btn ui-btn-outline text-xs cursor-pointer inline-flex items-center gap-1"><ImagePlus size={13} /> 上传<input type="file" accept="image/*" style={{ display: "none" }} onChange={e => handlePickImage(e.target.files?.[0], setProfileAvatar)} /></label></div></label>
            <label style={{ fontSize: 12, color: "#686c73" }}>封面图片 URL 或上传<div className="mt-1 flex gap-2"><input className="ui-input flex-1" value={profileCover} onChange={e => setProfileCover(e.target.value)} placeholder="封面 URL" /><label className="ui-btn ui-btn-outline text-xs cursor-pointer inline-flex items-center gap-1"><ImagePlus size={13} /> 上传<input type="file" accept="image/*" style={{ display: "none" }} onChange={e => handlePickImage(e.target.files?.[0], setProfileCover)} /></label></div></label>
            <button type="button" className="ui-btn ui-btn-primary w-full" onClick={handleSaveProfile}>保存马甲</button>
          </div>
        </div>
      )}

      {/* 弹窗：分享卡片到私聊（掉马认领） */}
      {modal === "share" && shareTarget && (
        <div onClick={() => setModal(null)} style={{ position: "fixed", inset: 0, zIndex: 70, background: "rgba(20,25,35,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center", padding: 14 }}>
          <div onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 400, borderRadius: 20, background: "#fff", padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <strong style={{ fontSize: 15 }}>分享到私聊 · 掉马认领</strong>
              <button type="button" onClick={() => setModal(null)} style={{ border: 0, background: "transparent", cursor: "pointer" }}><X size={18} /></button>
            </div>
            <p style={{ margin: 0, fontSize: 12, color: "#686c73", lineHeight: 1.55 }}>
              发送卡片到私聊后，说“这是我问的”或追问“这是你问的吗”且对方承认，系统会自动核验后台真实投稿者并写入共享记忆。
            </p>
            <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 240, overflowY: "auto" }}>
              {characters.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    shareQuestionBoxToChat(c.id, shareTarget);
                    setModal(null);
                    setShareTarget(null);
                    onNotice?.(`已分享提问箱卡片给 ${c.name}`);
                  }}
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "9px 12px", borderRadius: 12, border: "1px solid #e5e7eb", background: "#fafafa", cursor: "pointer" }}
                >
                  <span style={{ fontWeight: 600, fontSize: 13 }}>{c.name}</span>
                  <span style={{ fontSize: 11.5, color: "#3b6998", display: "inline-flex", alignItems: "center", gap: 4 }}><UserCheck size={13} /> 发送卡片</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
