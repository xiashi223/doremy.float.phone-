"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Headphones, Music2, User, X } from "lucide-react";
import { getListeningRoom, subscribeListeningRoom, leaveListeningRoom, joinGroupListeningAsUser, type ListeningRoom } from "@/lib/listen-together";
import { loadCharacters } from "@/lib/character-storage";
import { loadChatSessions, pushChatMessage, resolveChatUserAvatar, resolveSessionCharacterId } from "@/lib/chat-storage";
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

export type ListeningMemberInfo = {
    characterId: string;
    status: "invited" | "joined" | "declined";
    joinedAt?: number;
    rankStarted?: boolean;
    name: string;
    avatar?: string | null;
};

export function useListeningPresence() {
    const rawRoom = useSyncExternalStore(subscribeListeningRoom, getListeningRoom, serverRoomSnapshot);
    const room = rawRoom?.status === "declined" ? null : rawRoom;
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

    const derived = useMemo(() => {
        const characters = loadCharacters();
        const session = room ? loadChatSessions().find(s => s.id === room.sessionId) : null;
        const primaryCharId = session ? (resolveSessionCharacterId(session) || room?.characterId || "") : (room?.characterId || "");
        const character = primaryCharId ? characters.find(c => c.id === primaryCharId) : null;
        const identity = resolveUserIdentity(character?.id, session?.isGroup ? "group_chat" : "chat");
        const userAvatarUrl = session ? resolveChatUserAvatar(session, identity?.avatarUrl) : identity?.avatarUrl;
        const members: ListeningMemberInfo[] = room?.isGroup
            ? (room.members || []).map(m => {
                const c = characters.find(item => item.id === m.characterId);
                return { ...m, name: c?.name || "群成员", avatar: c?.avatar ?? null };
            })
            : [];

        const participants: ListeningParticipantInfo[] = [];
        if (room) {
            if (room.userJoined !== false) {
                participants.push({
                    id: "self",
                    name: identity?.name || "你",
                    avatar: userAvatarUrl ?? undefined,
                    isUser: true,
                    status: "joined",
                });
            }
            if (room.isGroup) {
                for (const m of members) {
                    if (m.status === "declined") continue;
                    participants.push({
                        id: m.characterId,
                        name: m.name,
                        avatar: m.avatar ?? undefined,
                        status: m.status,
                    });
                }
            } else {
                participants.push({
                    id: room.characterId,
                    name: session?.alias || character?.name || "对方",
                    avatar: character?.avatar ?? undefined,
                    status: room.status,
                });
            }
        }

        return {
            members,
            participants,
            name: room?.isGroup ? (session?.groupName || "群聊") : (session?.alias || character?.name || "对方"),
            avatar: room?.isGroup ? undefined : (character?.avatar ?? null),
            userName: identity?.name || "你",
            userAvatar: userAvatarUrl || null,
        };
    }, [room]);

    return {
        room,
        coverColor,
        members: derived.members,
        participants: derived.participants,
        name: derived.name,
        avatar: derived.avatar,
        userName: derived.userName,
        userAvatar: derived.userAvatar,
        currentTrack: music?.currentTrack ?? null,
        isPlaying: music?.isPlaying ?? false,
    };
}

export function ListeningAvatar({
    src,
    avatar,
    name,
    size,
    dimmed = false,
    className = "",
}: {
    src?: string | null;
    avatar?: string | null;
    name: string;
    size?: number;
    dimmed?: boolean;
    className?: string;
}) {
    const resolved = src ?? avatar ?? null;
    const [failed, setFailed] = useState(false);
    useEffect(() => { setFailed(false); }, [resolved]);
    if (size === undefined && !className && !dimmed) {
        return resolved && !failed
            ? <img src={resolved} alt="" draggable={false} onError={() => setFailed(true)} />
            : <span>{name.slice(0, 1)}</span>;
    }
    const boxSize = size ?? 32;
    return (
        <span
            className={`listening-avatar ${className}`.trim()}
            data-dimmed={dimmed ? "" : undefined}
            style={{ width: boxSize, height: boxSize }}
            title={name}
        >
            {resolved && !failed ? (
                <img src={resolved} alt={name} draggable={false} onError={() => setFailed(true)} />
            ) : (
                <span className="listening-avatar-fallback" aria-hidden="true">
                    <User size={Math.max(12, Math.round(boxSize * 0.5))} strokeWidth={1.7} />
                </span>
            )}
        </span>
    );
}

export function ListeningDuration({ startedAt, active = true }: { startedAt?: number; active?: boolean }) {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!active || !startedAt) return;
        setNow(Date.now());
        const timer = window.setInterval(() => setNow(Date.now()), 15000);
        return () => window.clearInterval(timer);
    }, [active, startedAt]);
    if (!active || !startedAt) return null;
    const minutes = Math.max(0, Math.floor((now - startedAt) / 60000));
    const text = minutes >= 60
        ? `一起听了${Math.floor(minutes / 60)}小时${minutes % 60}分钟`
        : `一起听了${minutes}分钟`;
    return <span className="listening-duration">{text}</span>;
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

export function ListeningDuetCompact({
    userAvatar,
    userName,
    avatar,
    name,
    joined,
    playing,
}: {
    userAvatar?: string | null;
    userName: string;
    avatar?: string | null;
    name: string;
    joined: boolean;
    playing: boolean;
}) {
    return (
        <span className="listening-duet listening-duet-compact" data-joined={joined} data-playing={playing} aria-hidden="true">
            <span className="listening-duet-person"><span className="listening-duet-photo"><ListeningAvatar src={userAvatar} name={userName} /></span></span>
            <span className="listening-duet-person"><span className="listening-duet-photo"><ListeningAvatar src={avatar} name={name} /></span></span>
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

// 64-line radial breathing spectrum for the floating vinyl planet ring
const spectrumBars = Array.from({ length: 64 }, (_, index) => {
    const angle = index * Math.PI * 2 / 64;
    return {
        rotation: index * 360 / 64,
        length: 3 + 5 * (0.5 + 0.5 * Math.sin(angle * 3 + 0.8)) ** 2,
        delay: -0.7 * (0.5 + 0.5 * Math.sin(angle * 2)) - 0.21 * Math.cos(angle * 5),
        duration: 1.1 + 0.25 * (0.5 + 0.5 * Math.cos(angle * 3)),
    };
});

function ListeningSpectrumRing() {
    return (
        <svg className="listening-ring" viewBox="0 0 88 88" fill="none">
            <circle className="listening-ring-base" cx="44" cy="44" r="34" />
            <g className="listening-wave-window listening-spectrum">
                {spectrumBars.map((bar, index) => (
                    <g key={index} transform={`translate(44 44) rotate(${bar.rotation}) translate(0 -32)`}>
                        <line
                            className="listening-spectrum-bar"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2={-bar.length}
                            style={{
                                "--spectrum-delay": `${bar.delay}s`,
                                "--spectrum-duration": `${bar.duration}s`,
                            } as CSSProperties}
                        />
                    </g>
                ))}
            </g>
        </svg>
    );
}

export function ListeningPlanets({ presence, playing }: { presence: ReturnType<typeof useListeningPresence>; playing: boolean }) {
    if (!presence.room) return null;
    const joined = presence.members.filter(m => m.status === "joined");
    return (
        <div
            className="listening-planets"
            style={{ "--listening-cover-color": presence.coverColor } as CSSProperties}
            aria-hidden="true"
            data-orbiting={presence.room.status === "joined" && playing ? "true" : "false"}
        >
            <ListeningSpectrumRing />
            {presence.room.userJoined !== false && (
                <span className="listening-orbit listening-orbit-user">
                    <span className="listening-planet">
                        <ListeningAvatar src={presence.userAvatar} name={presence.userName} />
                    </span>
                </span>
            )}
            {presence.room.isGroup ? (
                <>
                    {joined.slice(0, 2).map((m, index) => (
                        <span key={m.characterId} className={`listening-orbit ${index ? "listening-orbit-third" : "listening-orbit-char"}`}>
                            <span className="listening-planet">
                                <ListeningAvatar src={m.avatar} name={m.name} />
                            </span>
                        </span>
                    ))}
                    {joined.length > 2 && <span className="listening-planet-more">+{joined.length - 2}</span>}
                </>
            ) : (
                <span className="listening-orbit listening-orbit-char">
                    <span className="listening-planet">
                        <ListeningAvatar src={presence.avatar} name={presence.name} />
                    </span>
                </span>
            )}
        </div>
    );
}

export function ListeningPlayerPresence() {
    const presence = useListeningPresence();
    const player = useMusicControlsOptional();
    const [open, setOpen] = useState(false);
    const room = presence.room;
    useEffect(() => setOpen(false), [room?.id]);
    if (!room) return null;
    const label = room.userJoined === false
        ? `${presence.name}的一起听`
        : room.status === "invited"
            ? `等待${presence.name}加入`
            : `和${presence.name}一起听`;
    return (
        <>
            <button type="button" className="listening-player-presence" onClick={() => setOpen(true)} aria-label={`${label}，查看成员`}>
                <ListeningDuetCompact
                    userAvatar={presence.userAvatar}
                    userName={presence.userName}
                    avatar={presence.avatar}
                    name={presence.name}
                    joined={room.status === "joined"}
                    playing={!!player?.isPlaying}
                />
                <span className="listening-presence-copy">
                    <strong>{label}</strong>
                    <small>{room.status === "joined" ? <ListeningDuration startedAt={room.startedAt} /> : "等待回应"}</small>
                </span>
            </button>
            {open && (
                <div
                    className="listening-members-overlay"
                    onClick={() => setOpen(false)}
                    onKeyDown={e => {
                        if (e.key === "Escape") {
                            e.stopPropagation();
                            setOpen(false);
                        }
                    }}
                >
                    <div
                        className="listening-members"
                        role="dialog"
                        aria-modal="true"
                        aria-label="一起听成员"
                        onClick={e => e.stopPropagation()}
                        onKeyDown={e => {
                            if (e.key !== "Tab") return;
                            const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>("button");
                            const first = buttons[0], last = buttons[buttons.length - 1];
                            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
                            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
                        }}
                    >
                        <header>
                            <strong>一起听</strong>
                            <button type="button" autoFocus aria-label="关闭成员面板" onClick={() => setOpen(false)}>
                                <X size={20} />
                            </button>
                        </header>
                        <div className="listening-member">
                            <span className="listening-member-avatar"><ListeningAvatar src={presence.userAvatar} name={presence.userName} /></span>
                            <span>{presence.userName}<small>{room.userJoined === false ? "尚未加入" : "你"}</small></span>
                        </div>
                        {room.isGroup ? (
                            presence.members.map(m => (
                                <div className="listening-member" key={m.characterId}>
                                    <span className="listening-member-avatar"><ListeningAvatar src={m.avatar} name={m.name} /></span>
                                    <span>{m.name}<small>{m.status === "joined" ? "一起听中" : m.status === "invited" ? "等待加入" : "暂未加入"}</small></span>
                                </div>
                            ))
                        ) : (
                            <div className="listening-member">
                                <span className="listening-member-avatar"><ListeningAvatar src={presence.avatar} name={presence.name} /></span>
                                <span>{presence.name}<small>{room.status === "invited" ? "邀请中" : player?.isPlaying ? "一起听中" : "音乐已暂停"}</small></span>
                            </div>
                        )}
                        <button
                            type="button"
                            className="listening-end"
                            onClick={() => {
                                if (getListeningRoom()?.id !== room.id) return;
                                if (room.isGroup && room.userJoined === false) {
                                    joinGroupListeningAsUser(room.sessionId);
                                    setOpen(false);
                                    return;
                                }
                                leaveListeningRoom(room.sessionId);
                                pushChatMessage({
                                    sessionId: room.sessionId,
                                    role: "system",
                                    content: room.status === "invited" ? "用户取消了一起听邀请。" : room.isGroup ? "用户退出了一起听。" : "用户结束了一起听。",
                                });
                                window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId: room.sessionId } }));
                                setOpen(false);
                            }}
                        >
                            {room.isGroup && room.userJoined === false ? "加入一起听" : room.status === "invited" ? "取消邀请" : room.isGroup ? "退出一起听" : "结束一起听"}
                        </button>
                    </div>
                </div>
            )}
        </>
    );
}
