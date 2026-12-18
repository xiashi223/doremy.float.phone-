"use client";

import { useEffect, useState } from "react";
import { findStickerByName } from "@/lib/sticker-data";
import { resolveAnyCustomStickerUrlByName } from "@/lib/custom-sticker-storage";
import { BilingualTextBlock } from "@/components/chat/message-bubble";

const STICKER_TOKEN_RE = /\[(?:表情包|表情)\s*[:：]\s*([^\]\n]{1,40})\]/g;

type Segment =
  | { kind: "text"; value: string }
  | { kind: "sticker"; name: string };

function parseSegments(raw: string): Segment[] {
  const segments: Segment[] = [];
  let lastIndex = 0;
  STICKER_TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = STICKER_TOKEN_RE.exec(raw)) !== null) {
    if (match.index > lastIndex) {
      const before = raw.slice(lastIndex, match.index);
      if (before) segments.push({ kind: "text", value: before });
    }
    const name = (match[1] || "").trim();
    if (name) {
      segments.push({ kind: "sticker", name });
    }
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < raw.length) {
    const tail = raw.slice(lastIndex);
    if (tail) segments.push({ kind: "text", value: tail });
  }
  return segments;
}

const mascotStickerUrlMemory = new Map<string, string>();

export function MascotInlineSticker({ name, compact = false }: { name: string; compact?: boolean }) {
  const clean = name.trim();
  const [url, setUrl] = useState<string | null>(() => mascotStickerUrlMemory.get(clean) || null);

  useEffect(() => {
    if (!clean || url) return;
    const cached = mascotStickerUrlMemory.get(clean);
    if (cached) {
      setUrl(cached);
      return;
    }
    let cancelled = false;
    resolveAnyCustomStickerUrlByName(clean).then((resolved) => {
      if (!cancelled && resolved) {
        mascotStickerUrlMemory.set(clean, resolved);
        setUrl(resolved);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [clean, url]);

  if (url) {
    return (
      <span className="inline-flex items-center justify-center my-1 align-middle">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={clean}
          style={{
            width: compact ? 84 : 112,
            height: compact ? 84 : 112,
            objectFit: "contain",
            borderRadius: 10,
            userSelect: "none",
            pointerEvents: "none",
          }}
        />
      </span>
    );
  }

  const builtin = findStickerByName(clean);
  if (builtin?.emoji) {
    return (
      <span
        className="inline-flex items-center justify-center my-0.5 align-middle"
        style={{ fontSize: compact ? 32 : 42, lineHeight: 1.1 }}
        title={clean}
      >
        {builtin.emoji}
      </span>
    );
  }

  return (
    <span
      className="inline-block px-2 py-0.5 mx-0.5 rounded-md text-xs opacity-80"
      style={{ background: "rgba(128,128,128,0.14)" }}
    >
      [{clean}]
    </span>
  );
}

export function MascotMessageContent({
  text,
  compact = false,
  markdown = false,
}: {
  text: string;
  compact?: boolean;
  markdown?: boolean;
}) {
  if (!text) return null;
  if (!/\[(?:表情包|表情)\s*[:：]/.test(text)) {
    if (markdown) {
      return <BilingualTextBlock text={text} mode="markdown" defaultExpanded />;
    }
    return <span>{text}</span>;
  }

  const segments = parseSegments(text);
  return (
    <div className="flex flex-col gap-1">
      {segments.map((seg, idx) => {
        if (seg.kind === "sticker") {
          return <MascotInlineSticker key={`stk-${idx}-${seg.name}`} name={seg.name} compact={compact} />;
        }
        const trimmed = seg.value.trim();
        if (!trimmed) return null;
        if (markdown) {
          return <BilingualTextBlock key={`txt-${idx}`} text={ trimmed } mode="markdown" defaultExpanded />;
        }
        return <span key={`txt-${idx}`}>{trimmed}</span>;
      })}
    </div>
  );
}
