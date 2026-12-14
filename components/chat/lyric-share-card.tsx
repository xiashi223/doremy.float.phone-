"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { Disc3 } from "lucide-react";
import type { ChatMessage } from "@/lib/chat-storage";
import { DEFAULT_LYRIC_COLOR, extractLyricCardColor, type LyricCardColor } from "@/lib/lyric-card-color";

export function LyricShareCard({
    msg,
    onPlay,
}: {
    msg: ChatMessage;
    onPlay?: (title: string, artist?: string) => void;
}) {
    const data = msg.mediaData?.lyricShare;
    const title = data?.title || msg.listeningContext?.title || "未知歌曲";
    const artist = data?.artist || msg.listeningContext?.artist || "";
    const coverUrl = data?.coverUrl;
    const rawText = data?.text || msg.listeningContext?.selectedLines?.map(l => l.text).join("\n") || msg.listeningContext?.reference?.text || msg.content;
    const lines = rawText.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const [color, setColor] = useState<LyricCardColor>(DEFAULT_LYRIC_COLOR);
    const [coverFailed, setCoverFailed] = useState(false);

    useEffect(() => {
        setCoverFailed(false);
        let cancelled = false;
        if (!coverUrl) {
            setColor(DEFAULT_LYRIC_COLOR);
            return;
        }
        extractLyricCardColor(coverUrl).then(result => {
            if (!cancelled) setColor(result);
        });
        return () => { cancelled = true; };
    }, [coverUrl]);

    const style = {
        backgroundColor: color.background,
        color: color.color,
    } as CSSProperties;

    return (
        <div
            className="lyric-share-card"
            style={style}
            role={onPlay ? "button" : "article"}
            tabIndex={onPlay ? 0 : undefined}
            onClick={(e) => {
                if (!onPlay) return;
                e.stopPropagation();
                onPlay(title, artist || undefined);
            }}
            onKeyDown={(e) => {
                if (!onPlay) return;
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    e.stopPropagation();
                    onPlay(title, artist || undefined);
                }
            }}
            aria-label={`歌词分享：《${title}》${artist ? ` · ${artist}` : ""}`}
        >
            <div className="lyric-share-quote" aria-hidden="true">“</div>
            <div className="lyric-share-lines">
                {lines.map((line, i) => (
                    <p key={i} className="lyric-share-line">{line}</p>
                ))}
            </div>
            <div className="lyric-share-footer">
                <span className="lyric-share-cover">
                    {coverUrl && !coverFailed ? (
                        <img src={coverUrl} alt="" draggable={false} onError={() => setCoverFailed(true)} />
                    ) : (
                        <Disc3 size={18} strokeWidth={1.6} />
                    )}
                </span>
                <div className="lyric-share-meta">
                    <div className="lyric-share-title">{title}</div>
                    {artist && <div className="lyric-share-artist">{artist}</div>}
                </div>
            </div>
        </div>
    );
}
