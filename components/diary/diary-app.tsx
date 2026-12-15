"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { BookHeart, BookOpenText, ChevronLeft, Eye, GripHorizontal, NotebookPen, Settings2, StickyNote } from "lucide-react";
import { loadDiaryHomeCardOrder, saveDiaryHomeCardOrder } from "@/lib/diary-entry-storage";
import { resolveUserIdentity } from "@/lib/settings-storage";

import { DiaryEntriesApp } from "./diary-entries-app";
import { NoteWallApp } from "./note-wall-app";
import { PersonalNoteReactionHistory } from "./personal-note-actions";
import { PersonalNoteTimerPanel } from "./personal-note-timer-panel";
import { PersonalNotesPage } from "./personal-notes-page";
import { DiaryExchangePage } from "./diary-exchange-page";

type DiaryAppProps = {
  onClose: () => void;
  onNotice?: (message: string) => void;
};

type DiaryView = "home" | "entries" | "exchange" | "notewall" | "diary" | "reactions" | "auto-peek";
type HomeCardId = "entries" | "exchange" | "diary" | "reactions" | "auto-peek" | "notewall";

const NOTE_WALL_UI_ENABLED = false;
const DEFAULT_HOME_ORDER: HomeCardId[] = NOTE_WALL_UI_ENABLED
  ? ["entries", "diary", "exchange", "reactions", "auto-peek", "notewall"]
  : ["entries", "diary", "exchange", "reactions", "auto-peek"];

type HomeCardDef = {
  id: HomeCardId;
  view: Exclude<DiaryView, "home">;
  label: string;
  title: string;
  desc: string;
  weather: string;
  toneClass: string;
  icon: ReactNode;
};

export function DiaryApp({ onClose, onNotice }: DiaryAppProps) {
  const [view, setView] = useState<DiaryView>("home");
  const [cardOrder, setCardOrder] = useState<HomeCardId[]>(() =>
    loadDiaryHomeCardOrder(DEFAULT_HOME_ORDER) as HomeCardId[],
  );
  const [draggingId, setDraggingId] = useState<HomeCardId | null>(null);
  const [overId, setOverId] = useState<HomeCardId | null>(null);

  const dragRef = useRef<{
    id: HomeCardId;
    pointerId: number;
    startX: number;
    startY: number;
    timer: number | null;
    active: boolean;
    targetId: HomeCardId | null;
  } | null>(null);
  const suppressClickRef = useRef(false);

  const todayLabel = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "2-digit",
  }).format(new Date()).toUpperCase();

  const cardDefs = useMemo<Record<HomeCardId, HomeCardDef>>(() => ({
    entries: {
      id: "entries",
      view: "entries",
      label: "DIARY",
      title: "角色日记",
      desc: "角色写下的纸页、批注与片段",
      weather: "SUNNY 24C / HUM 62%",
      toneClass: "diary-feature-card-entry",
      icon: <BookOpenText size={20} strokeWidth={1.55} />,
    },
    diary: {
      id: "diary",
      view: "diary",
      label: "MY NOTE",
      title: "我的日记",
      desc: "写给自己的日常、心事与纸页",
      weather: "WARM 23C / BREEZE 08",
      toneClass: "diary-feature-card-primary",
      icon: <NotebookPen size={20} strokeWidth={1.55} />,
    },
    exchange: {
      id: "exchange",
      view: "exchange",
      label: "EXCHANGE",
      title: "交换日记",
      desc: "与角色轮流执笔的合写笔记本",
      weather: "COZY 22C / PEN PASS",
      toneClass: "diary-feature-card-entry",
      icon: <BookHeart size={20} strokeWidth={1.55} />,
    },
    reactions: {
      id: "reactions",
      view: "reactions",
      label: "PEEK LOG",
      title: "他的偷看观后感",
      desc: "TA 偷偷翻看日记后记下的心声",
      weather: "SOFT 21C / DUSK 18:40",
      toneClass: "diary-feature-card-peek",
      icon: <Eye size={20} strokeWidth={1.55} />,
    },
    "auto-peek": {
      id: "auto-peek",
      view: "auto-peek",
      label: "SCHEDULE",
      title: "主动偷看设置",
      desc: "定时偷看频率与角色权限管理",
      weather: "QUIET 20C / SYNC ON",
      toneClass: "diary-feature-card-schedule",
      icon: <Settings2 size={20} strokeWidth={1.55} />,
    },
    notewall: {
      id: "notewall",
      view: "notewall",
      label: "NOTES",
      title: "便签墙",
      desc: "公开贴上的心情和留言",
      weather: "CLOUDY 22C / HUM 68%",
      toneClass: "diary-feature-card-primary",
      icon: <StickyNote size={20} strokeWidth={1.55} />,
    },
  }), []);

  const reorderCards = useCallback((sourceId: HomeCardId, targetId: HomeCardId) => {
    if (sourceId === targetId) return;
    setCardOrder(prev => {
      const from = prev.indexOf(sourceId);
      const to = prev.indexOf(targetId);
      if (from < 0 || to < 0 || from === to) return prev;
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      saveDiaryHomeCardOrder(next);
      return next;
    });
  }, []);

  const clearDragState = useCallback(() => {
    const session = dragRef.current;
    if (session?.timer !== null && session?.timer !== undefined) {
      window.clearTimeout(session.timer);
    }
    dragRef.current = null;
    setDraggingId(null);
    setOverId(null);
  }, []);

  useEffect(() => () => clearDragState(), [clearDragState]);

  const handleCardPointerDown = (event: PointerEvent<HTMLButtonElement>, id: HomeCardId) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    clearDragState();
    const el = event.currentTarget;
    const pointerId = event.pointerId;
    const startX = event.clientX;
    const startY = event.clientY;
    const timer = window.setTimeout(() => {
      const current = dragRef.current;
      if (!current || current.pointerId !== pointerId) return;
      current.active = true;
      current.timer = null;
      setDraggingId(id);
      try { el.setPointerCapture(pointerId); } catch {}
      try { navigator.vibrate?.(16); } catch {}
    }, 340);
    dragRef.current = { id, pointerId, startX, startY, timer, active: false, targetId: null };
  };

  const handleCardPointerMove = (event: PointerEvent<HTMLButtonElement>) => {
    const session = dragRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    if (!session.active) {
      if (Math.hypot(event.clientX - session.startX, event.clientY - session.startY) > 10) {
        clearDragState();
      }
      return;
    }
    event.preventDefault();
    const hit = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-diary-home-card]");
    const hitId = hit?.dataset.diaryHomeCard as HomeCardId | undefined;
    if (hitId && hitId !== session.id) {
      session.targetId = hitId;
      setOverId(hitId);
    } else {
      session.targetId = null;
      setOverId(null);
    }
  };

  const handleCardPointerUp = (event: PointerEvent<HTMLButtonElement>) => {
    const session = dragRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    const wasActive = session.active;
    const sourceId = session.id;
    const targetId = session.targetId;
    clearDragState();
    if (wasActive) {
      suppressClickRef.current = true;
      window.setTimeout(() => { suppressClickRef.current = false; }, 160);
      if (targetId && targetId !== sourceId) {
        reorderCards(sourceId, targetId);
      }
    }
  };

  const handleCardPointerCancel = () => {
    clearDragState();
  };

  if (NOTE_WALL_UI_ENABLED && view === "notewall") {
    return <NoteWallApp onBack={() => setView("home")} onNotice={onNotice} />;
  }

  if (view === "entries") {
    return <DiaryEntriesApp onBack={() => setView("home")} onNotice={onNotice} />;
  }

  if (view === "exchange") {
    return <DiaryExchangePage onBack={() => setView("home")} onNotice={onNotice} />;
  }

  if (view === "auto-peek") {
    return <PersonalNoteTimerPanel onBack={() => setView("home")} />;
  }

  if (view === "reactions") {
    return <PersonalNoteReactionHistory identityId={resolveUserIdentity()?.id ?? null} onBack={() => setView("home")} />;
  }

  if (view === "diary") {
    const identityId = resolveUserIdentity()?.id ?? null;
    return <PersonalNotesPage key={`diary:${identityId ?? ""}`} identityId={identityId} onBack={() => setView("home")} onNotice={onNotice} />;
  }

  const orderedCards = cardOrder
    .filter(id => NOTE_WALL_UI_ENABLED || id !== "notewall")
    .map(id => cardDefs[id])
    .filter(Boolean);

  return (
    <section className="diary-app">
      <header className="diary-app-header">
        <button type="button" className="diary-icon-btn" onClick={onClose} aria-label="返回桌面">
          <ChevronLeft size={20} />
        </button>
        <div>
          <h1>手记</h1>
          <p>{draggingId ? "拖动到目标卡片松手即可换位" : "记录你与角色留下的话 · 长按卡片可排序"}</p>
        </div>
        <span className="diary-header-spacer" />
      </header>

      <main className={`diary-home ${draggingId ? "is-card-sorting" : ""}`}>
        {orderedCards.map((card, index) => {
          const isDragging = draggingId === card.id;
          const isDropTarget = overId === card.id && draggingId !== null && draggingId !== card.id;
          return (
            <button
              key={card.id}
              type="button"
              data-diary-home-card={card.id}
              className={`diary-feature-card ${card.toneClass}${isDragging ? " is-sorting-source" : ""}${isDropTarget ? " is-sorting-target" : ""}`}
              onPointerDown={(e) => handleCardPointerDown(e, card.id)}
              onPointerMove={handleCardPointerMove}
              onPointerUp={handleCardPointerUp}
              onPointerCancel={handleCardPointerCancel}
              onContextMenu={(e) => e.preventDefault()}
              onClick={() => {
                if (suppressClickRef.current) return;
                setView(card.view);
              }}
            >
              <span className="diary-feature-punches diary-feature-punches-left" aria-hidden="true" />
              <span className="diary-feature-punches diary-feature-punches-right" aria-hidden="true" />
              <span className="diary-feature-card-head">
                <span className="diary-feature-label">{card.label}</span>
                <span className="diary-feature-number">
                  {index === 0 ? todayLabel : `NO.0${index + 1}`}
                </span>
              </span>
              <span className="diary-feature-main">
                <span className="diary-feature-icon">
                  {card.icon}
                </span>
                <span>
                  <strong>{card.title}</strong>
                  <em>{card.desc}</em>
                </span>
              </span>
              <span className="diary-feature-bottom" aria-hidden="true">
                <span className="diary-feature-barcode" />
                <span className="diary-feature-weather">
                  {isDragging ? <GripHorizontal size={13} /> : card.weather}
                </span>
              </span>
            </button>
          );
        })}
      </main>
    </section>
  );
}
