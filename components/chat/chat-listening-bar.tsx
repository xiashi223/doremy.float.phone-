"use client";

import { Headphones, LogOut, Pause, Play } from "lucide-react";
import type { ChatSession } from "@/lib/chat-storage";
import { joinGroupListeningAsUser, leaveListeningRoom } from "@/lib/listen-together";
import { useMusicControlsOptional } from "@/lib/music-context";
import { ListeningDuet, ListeningDuration, useListeningPresence } from "@/components/music/listening-presence";

export function ChatListeningBar({
    session,
    onNotice,
}: {
    session: ChatSession;
    onNotice?: (text: string) => void;
}) {
    const { room, participants, coverColor, currentTrack, isPlaying } = useListeningPresence();
    const music = useMusicControlsOptional();

    if (!room || room.sessionId !== session.id || room.status === "declined") return null;

    const joined = room.status === "joined" && room.userJoined !== false;
    const trackTitle = currentTrack?.title || room.song?.title;
    const trackArtist = currentTrack?.artist || room.song?.artist;

    return (
        <div className="chat-listening-bar chat-room-main-pane" role="region" aria-label="一起听状态栏">
            <ListeningDuet
                room={room}
                participants={participants}
                playing={isPlaying}
                color={coverColor}
                size="sm"
                onClick={() => {
                    if (currentTrack && music) music.openFullPlayer();
                }}
            />
            <div
                className="chat-listening-bar-info"
                onClick={() => {
                    if (currentTrack && music) music.openFullPlayer();
                }}
            >
                <div className="chat-listening-bar-title">
                    {trackTitle ? `《${trackTitle}》${trackArtist ? ` · ${trackArtist}` : ""}` : "一起听房间"}
                </div>
                <div className="chat-listening-bar-sub">
                    <span>
                        {room.isGroup && room.userJoined === false
                            ? "群友正在一起听"
                            : joined
                                ? "一起听中"
                                : room.initiator === "character"
                                    ? "对方发来了一起听邀请"
                                    : "等待对方回应一起听"}
                    </span>
                    <ListeningDuration startedAt={room.startedAt} active={joined} />
                </div>
            </div>
            <div className="chat-listening-bar-actions">
                {room.isGroup && room.userJoined === false ? (
                    <button
                        type="button"
                        className="chat-listening-bar-join"
                        onClick={() => {
                            try {
                                joinGroupListeningAsUser(session.id);
                                onNotice?.("已加入群聊一起听");
                            } catch (err) {
                                onNotice?.(err instanceof Error ? err.message : "加入失败");
                            }
                        }}
                    >
                        <Headphones size={13} /> 加入
                    </button>
                ) : (
                    <>
                        {currentTrack && music && (
                            <button
                                type="button"
                                className="chat-listening-bar-btn"
                                aria-label={isPlaying ? "暂停" : "播放"}
                                title={isPlaying ? "暂停" : "播放"}
                                onClick={() => music.togglePlay()}
                            >
                                {isPlaying ? <Pause size={15} /> : <Play size={15} />}
                            </button>
                        )}
                        <button
                            type="button"
                            className="chat-listening-bar-btn"
                            aria-label="退出一起听"
                            title="退出一起听"
                            onClick={() => {
                                leaveListeningRoom(session.id);
                                onNotice?.("已退出一起听");
                            }}
                        >
                            <LogOut size={15} />
                        </button>
                    </>
                )}
            </div>
        </div>
    );
}
