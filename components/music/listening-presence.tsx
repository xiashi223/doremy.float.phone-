"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Headphones, Music2, User } from "lucide-react";
import { getListeningRoom, subscribeListeningRoom, type ListeningRoom } from "@/lib/listen-together";
import { loadCharacters } from "@/lib/character-storage";
import { loadChatSessions, resolveChatUserAvatar, resolveSessionCharacterId } from "@/lib/chat-storage";
import { resolveUserIdentity } from "@/lib/settings-storage";
import { extractListeningColor, LISTENING_COLOR_FALLBACK } from "@/lib/listening-cover-color";
import { listeningEntryTiming } from "@/lib/listening-motion";
import { useMusicControlsOptional } from "@/lib/music-context";

const serverRoomSnapshot = () => null;

export type ListeningParticipantInfo = {
    id: string;
    name: string;
    avatar?: string;
    isUser?: boolean;
    status: "invited" | "joined" | "declined";
};

export function useListeningPresence() {
    const room = useSyncExternalStore(subscribeListeningRoom, getListeningRoom, serverRoomSnapshot);
    const music = useMusicControlsOptional();
    const [coverColor, setCoverColor] = useState(LISTENING_COLOR_FALLBACK);
    const coverUrl = music?.currentTrack?.coverUrl || room?.song?.coverUrl;

    useEffect(() => {
        let cancelled = false;
        if (!coverUrl) {
            setCoverColor(LISTENING_COLOR_FALLBACK);
            return;
        }
        extractListeningColor(coverUrl).then(color => {
            if (!cancelled) setCoverColor(color);
        });
        return () => { cancelled = true; };
    }, [coverUrl]);

    const participants = useMemo<ListeningParticipantInfo[]>(() => {
        if (!room) return [];
        const sessions = loadChatSessions();
        const session = sessions.find(s => s.id === room.sessionId);
        const chars = loadCharacters();
        const primaryCharId = session ? (resolveSessionCharacterId(session) || room.characterId) : room.characterId;
        const identity = resolveUserIdentity(primaryCharId, session?.isGroup ? "group_chat" : "chat");
        const userAvatar = session ? resolveChatUserAvatar(session, identity?.avatarUrl) : identity?.avatarUrl;
        const list: ListeningParticipantInfo[] = [];
        if (room.userJoined !== false) {
            list.push({
                id: "self",
                name: identity?.name || "我",
                avatar: userAvatar ?? undefined,
                isUser: true,
                status: "joined",
            });
        }
        if (room.isGroup) {
            for (const member of room.members || []) {
                if (member.status === "declined") continue;
                const c = chars.find(item => item.id === member.characterId);
                list.push({
                    id: member.characterId,
                    name: c?.name || "群成员",
                    avatar: c?.avatar ?? undefined,
                    status: member.status,
                });
            }
        } else {
            const c = chars.find(item => item.id === room.characterId);
            list.push({
                id: room.characterId,
                name: session?.alias || c?.name || "TA",
                avatar: c?.avatar ?? undefined,
                status: room.status,
            });
        }
        return list;
    }, [room]);

    return {
        room,
        coverColor,
        participants,
        currentTrack: music?.currentTrack ?? null,
        isPlaying: music?.isPlaying ?? false,
    };
}

export function ListeningAvatar({
    avatar,
    name,
    size = 32,
    dimmed = false,
    className = "",
}: {
    avatar?: string;
    name: string;
    size?: number;
    dimmed?: boolean;
    className?: string;
}) {
    const [failed, setFailed] = useState(false);
    useEffect(() => { setFailed(false); }, [avatar]);
    return (
        <span
            className={`listening-avatar ${className}`.trim()}
            data-dimmed={dimmed ? "" : undefined}
            style={{ width: size, height: size }}
            title={name}
        >
            {avatar && !failed ? (
                <img src={avatar} alt={name} draggable={false} onError={() => setFailed(true)} />
            ) : (
                <span className="listening-avatar-fallback" aria-hidden="true">
                    <User size={Math.max(12, Math.round(size * 0.5))} strokeWidth={1.7} />
                </span>
            )}
        </span>
    );
}

export function ListeningDuration({ startedAt, active }: { startedAt?: number; active: boolean }) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active || !startedAt) return;
        setNow(Date.now());
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [active, startedAt]);
    if (!active || !startedAt) return null;
    const totalSec = Math.max(0, Math.floor((now - startedAt) / 1000));
    const hours = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    const formatted = hours > 0
        ? `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`
        : `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
    return <span className="listening-duration">{formatted}</span>;
}

export function ListeningWaveRing({
    playing,
    color,
    size = 44,
}: {
    playing: boolean;
    color?: string;
    size?: number;
}) {
    return (
        <span
            className="listening-wave-ring"
            data-playing={playing ? "" : undefined}
            style={{
                width: size,
                height: size,
                "--listening-accent": color || LISTENING_COLOR_FALLBACK,
            } as CSSProperties}
            aria-hidden="true"
        >
            <i className="listening-wave-ring-pulse" />
            <span className="listening-wave-bars">
                <i /><i /><i /><i />
            </span>
        </span>
    );
}

export function ListeningDuet({
    room,
    participants,
    playing,
    color,
    size = "md",
    onClick,
}: {
    room: ListeningRoom;
    participants: ListeningParticipantInfo[];
    playing: boolean;
    color?: string;
    size?: "sm" | "md" | "lg";
    onClick?: () => void;
}) {
    const joined = room.status === "joined" && room.userJoined !== false;
    const timing = listeningEntryTiming(joined, room.lastGlowAt);
    const avatarSize = size === "sm" ? 26 : size === "lg" ? 42 : 32;
    const visible = participants.slice(0, 4);
    const overflow = Math.max(0, participants.length - visible.length);
    const accent = color || LISTENING_COLOR_FALLBACK;
    const duetStyle = {
        "--listening-accent": accent,
        ...(timing.ready && timing.animate ? { "--listening-entry-delay": `${Math.max(0, timing.delayMs)}ms` } : {}),
    } as CSSProperties;

    return (
        <div
            className={`listening-duet listening-duet-${size}`}
            data-joined={joined ? "" : undefined}
            data-playing={playing ? "" : undefined}
            data-animate={timing.animate ? "" : undefined}
            style={duetStyle}
            role={onClick ? "button" : undefined}
            tabIndex={onClick ? 0 : undefined}
            onClick={onClick}
            onKeyDown={onClick ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onClick();
                }
            } : undefined}
        >
            <div className="listening-duet-planets">
                {visible.map((p, index) => (
                    <span
                        key={p.id}
                        className="listening-duet-orbit"
                        data-index={index}
                        data-user={p.isUser ? "" : undefined}
                    >
                        <ListeningAvatar
                            avatar={p.avatar}
                            name={p.name}
                            size={avatarSize}
                            dimmed={p.status !== "joined"}
                        />
                    </span>
                ))}
                {overflow > 0 && (
                    <span className="listening-duet-overflow" style={{ width: avatarSize, height: avatarSize }}>
                        +{overflow}
                    </span>
                )}
                {joined && (
                    <span className="listening-duet-spectrum" aria-hidden="true">
                        <i /><i /><i /><i /><i />
                    </span>
                )}
            </div>
            {size === "lg" && (
                <div className="listening-duet-meta">
                    <Headphones size={13} strokeWidth={1.8} />
                    <span>{joined ? "一起听中" : "等待加入"}</span>
                    <ListeningDuration startedAt={room.startedAt} active={joined} />
                </div>
            )}
            {size === "sm" && (
                <span className="listening-duet-badge" aria-hidden="true">
                    <Music2 size={11} strokeWidth={2} />
                </span>
            )}
        </div>
    );
}
