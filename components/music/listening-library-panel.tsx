"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Disc3, Headphones, LogOut, Music2, Play, Pause, Plus, Trash2, Trophy } from "lucide-react";
import styles from "./listening-library.module.css";
import ListeningAlbumShelf from "./listening-album-shelf";
import { ListeningAvatar, ListeningDuet, ListeningDuration, useListeningPresence } from "./listening-presence";
import {
    LISTENING_LIBRARY_EVENT,
    createListeningPlaylist,
    deleteListeningPlaylist,
    editListeningPlaylist,
    listeningRanking,
    loadListeningLibrary,
    songForListeningLibrary,
    type SharedListeningPlaylist,
    type SharedListeningSong,
} from "@/lib/listening-library";
import { activateListeningSong } from "@/lib/listening-playback";
import { resolveListeningSongCover } from "@/lib/listening-song-cover";
import { joinGroupListeningAsUser, leaveListeningRoom } from "@/lib/listen-together";
import { loadCharacters } from "@/lib/character-storage";
import { loadChatSessions, resolveSessionCharacterId } from "@/lib/chat-storage";
import { useMusicControls } from "@/lib/music-context";

function formatListeningTotal(ms: number): string {
    const totalMin = Math.floor(ms / 60000);
    if (totalMin < 1) return `${Math.max(1, Math.round(ms / 1000))} 秒`;
    const hours = Math.floor(totalMin / 60);
    const mins = totalMin % 60;
    return hours > 0 ? `${hours} 小时 ${mins} 分钟` : `${mins} 分钟`;
}

function SongThumbnail({ song }: { song: SharedListeningSong }) {
    const [cover, setCover] = useState<string | undefined>(song.coverUrl);
    useEffect(() => {
        let cancelled = false;
        if (song.coverUrl) { setCover(song.coverUrl); return; }
        resolveListeningSongCover(song).then(url => {
            if (!cancelled && url) setCover(url);
        });
        return () => { cancelled = true; };
    }, [song]);
    return (
        <span className={styles.songThumb}>
            {cover ? <img src={cover} alt="" /> : <Music2 size={16} strokeWidth={1.6} />}
        </span>
    );
}

function AlbumArtwork({ playlist }: { playlist: SharedListeningPlaylist }) {
    const firstSong = playlist.songs[0];
    const [cover, setCover] = useState<string | undefined>(firstSong?.coverUrl);
    useEffect(() => {
        let cancelled = false;
        if (!firstSong) { setCover(undefined); return; }
        if (firstSong.coverUrl) { setCover(firstSong.coverUrl); return; }
        resolveListeningSongCover(firstSong).then(url => {
            if (!cancelled) setCover(url);
        });
        return () => { cancelled = true; };
    }, [firstSong]);
    return (
        <div className={styles.albumCover}>
            {cover ? <img src={cover} alt="" /> : <Disc3 size={34} strokeWidth={1.3} />}
        </div>
    );
}

export default function ListeningLibraryPanel({ onToast }: { onToast?: (text: string) => void }) {
    const player = useMusicControls();
    const { room, participants, coverColor, isPlaying } = useListeningPresence();
    const [library, setLibrary] = useState(() => loadListeningLibrary());
    const [selectedPlaylistId, setSelectedPlaylistId] = useState<string | null>(null);
    const [showCreateForm, setShowCreateForm] = useState(false);
    const [newPlaylistName, setNewPlaylistName] = useState("");
    const [newPlaylistSessionId, setNewPlaylistSessionId] = useState<string>("");

    const refresh = useCallback(() => {
        setLibrary(loadListeningLibrary());
    }, []);

    useEffect(() => {
        window.addEventListener(LISTENING_LIBRARY_EVENT, refresh);
        return () => window.removeEventListener(LISTENING_LIBRARY_EVENT, refresh);
    }, [refresh]);

    const sessions = useMemo(() => loadChatSessions().filter(s => !s.isSpectator), [library]);
    const chars = useMemo(() => loadCharacters(), [library]);

    const sessionLabel = useCallback((sessionId: string) => {
        const sess = sessions.find(s => s.id === sessionId);
        if (!sess) return "已删除会话";
        if (sess.isGroup) return sess.groupName || "群聊";
        const charId = resolveSessionCharacterId(sess) || sess.contactId;
        return sess.alias || chars.find(c => c.id === charId)?.name || "角色";
    }, [sessions, chars]);

    const ranking = useMemo(() => listeningRanking(), [library]);
    const activePlaylist = useMemo(
        () => library.playlists.find(p => p.id === selectedPlaylistId) || library.playlists[0] || null,
        [library.playlists, selectedPlaylistId],
    );

    const handleCreatePlaylist = () => {
        const targetSessionId = newPlaylistSessionId || room?.sessionId || sessions[0]?.id;
        if (!targetSessionId) {
            onToast?.("请先创建一个聊天会话");
            return;
        }
        try {
            const created = createListeningPlaylist(targetSessionId, newPlaylistName || "我们一起听", "self");
            setSelectedPlaylistId(created.id);
            setNewPlaylistName("");
            setShowCreateForm(false);
            onToast?.(`已创建共同歌单「${created.name}」`);
        } catch (err) {
            onToast?.(err instanceof Error ? err.message : "创建歌单失败");
        }
    };

    const handleAddCurrentSong = (playlist: SharedListeningPlaylist) => {
        if (!player.currentTrack) {
            onToast?.("当前没有正在播放的歌曲");
            return;
        }
        try {
            const song = songForListeningLibrary(player.currentTrack, "self");
            editListeningPlaylist(playlist.sessionId, playlist.id, "self", { add: song });
            onToast?.(`已将《${song.title}》加入「${playlist.name}」`);
        } catch (err) {
            onToast?.(err instanceof Error ? err.message : "加入歌单失败");
        }
    };

    const handlePlaySong = async (song: SharedListeningSong, action: "toggle" | "open") => {
        try {
            await activateListeningSong(song, action, player.openFullPlayer);
        } catch (err) {
            onToast?.(err instanceof Error ? err.message : "播放失败");
        }
    };

    const handleRemoveSong = (playlist: SharedListeningPlaylist, songId: string) => {
        try {
            editListeningPlaylist(playlist.sessionId, playlist.id, "self", { removeId: songId });
        } catch (err) {
            onToast?.(err instanceof Error ? err.message : "移除失败");
        }
    };

    const handleDeletePlaylist = (playlist: SharedListeningPlaylist) => {
        try {
            deleteListeningPlaylist(playlist.sessionId, playlist.id);
            if (selectedPlaylistId === playlist.id) setSelectedPlaylistId(null);
            onToast?.(`已删除「${playlist.name}」`);
        } catch (err) {
            onToast?.(err instanceof Error ? err.message : "删除失败");
        }
    };

    return (
        <div className={styles.libraryRoot}>
            {room && room.status !== "declined" && (
                <div className={styles.roomBanner}>
                    <ListeningDuet
                        room={room}
                        participants={participants}
                        playing={isPlaying}
                        color={coverColor}
                        size="md"
                        onClick={() => player.currentTrack && player.openFullPlayer()}
                    />
                    <div className={styles.roomMeta}>
                        <div className={styles.roomTitle}>
                            {player.currentTrack?.title || room.song?.title || "一起听房间"}
                        </div>
                        <div className={styles.roomSub}>
                            <span>{sessionLabel(room.sessionId)}</span>
                            <span>·</span>
                            <span>{room.status === "joined" ? "一起听中" : "等待回应"}</span>
                            <ListeningDuration startedAt={room.startedAt} active={room.status === "joined" && room.userJoined !== false} />
                        </div>
                    </div>
                    {room.isGroup && room.userJoined === false ? (
                        <button
                            type="button"
                            className={styles.actionBtn}
                            onClick={() => {
                                try { joinGroupListeningAsUser(room.sessionId); }
                                catch (err) { onToast?.(err instanceof Error ? err.message : "加入失败"); }
                            }}
                        >
                            <Headphones size={13} /> 加入
                        </button>
                    ) : (
                        <button
                            type="button"
                            className={styles.iconBtn}
                            title="退出一起听"
                            aria-label="退出一起听"
                            onClick={() => {
                                leaveListeningRoom(room.sessionId);
                                onToast?.("已退出一起听");
                            }}
                        >
                            <LogOut size={16} />
                        </button>
                    )}
                </div>
            )}

            <div className={styles.section}>
                <div className={styles.sectionHead}>
                    <div>
                        <div className={styles.sectionTitle}>共同歌单</div>
                        <div className={styles.sectionSub}>{library.playlists.length} 张一起听歌单</div>
                    </div>
                    <button
                        type="button"
                        className={styles.actionBtn}
                        onClick={() => {
                            setNewPlaylistSessionId(room?.sessionId || sessions[0]?.id || "");
                            setShowCreateForm(v => !v);
                        }}
                    >
                        <Plus size={13} /> 新建歌单
                    </button>
                </div>

                {showCreateForm && (
                    <div className={styles.playlistForm}>
                        <input
                            className={styles.playlistInput}
                            placeholder="歌单名称（如：深夜一起听）"
                            value={newPlaylistName}
                            maxLength={60}
                            onChange={e => setNewPlaylistName(e.target.value)}
                        />
                        <select
                            className={styles.playlistInput}
                            value={newPlaylistSessionId}
                            onChange={e => setNewPlaylistSessionId(e.target.value)}
                        >
                            {sessions.map(s => (
                                <option key={s.id} value={s.id}>{sessionLabel(s.id)}</option>
                            ))}
                        </select>
                        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
                            <button type="button" className={styles.actionBtn} onClick={() => setShowCreateForm(false)}>取消</button>
                            <button type="button" className={styles.actionBtn} onClick={handleCreatePlaylist}>创建</button>
                        </div>
                    </div>
                )}

                {library.playlists.length === 0 ? (
                    <div className={styles.emptyBox}>还没有共同歌单，新建一张收藏你们一起听过的歌吧。</div>
                ) : (
                    <>
                        <ListeningAlbumShelf>
                            {library.playlists.map(pl => (
                                <div
                                    key={pl.id}
                                    className={styles.albumCard}
                                    onClick={() => setSelectedPlaylistId(pl.id)}
                                >
                                    <AlbumArtwork playlist={pl} />
                                    <div>
                                        <div className={styles.albumName}>{pl.name}</div>
                                        <div className={styles.albumMeta}>{sessionLabel(pl.sessionId)} · {pl.songs.length} 首</div>
                                    </div>
                                </div>
                            ))}
                        </ListeningAlbumShelf>

                        {activePlaylist && (
                            <div>
                                <div className={styles.playlistHeader}>
                                    <div>
                                        <div className={styles.sectionTitle}>{activePlaylist.name}</div>
                                        <div className={styles.sectionSub}>{sessionLabel(activePlaylist.sessionId)} · {activePlaylist.songs.length} 首</div>
                                    </div>
                                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                        {player.currentTrack && (
                                            <button
                                                type="button"
                                                className={styles.actionBtn}
                                                onClick={() => handleAddCurrentSong(activePlaylist)}
                                            >
                                                <Plus size={12} /> 收入当前歌曲
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            className={styles.iconBtn}
                                            title="删除歌单"
                                            aria-label="删除歌单"
                                            onClick={() => handleDeletePlaylist(activePlaylist)}
                                        >
                                            <Trash2 size={15} />
                                        </button>
                                    </div>
                                </div>
                                {activePlaylist.songs.length === 0 ? (
                                    <div className={styles.emptyBox}>歌单里还没有歌，播放音乐后点「收入当前歌曲」即可添加。</div>
                                ) : (
                                    <div className={styles.songList}>
                                        {activePlaylist.songs.map(song => {
                                            const isCurrent = player.currentTrack?.id === song.id;
                                            return (
                                                <div
                                                    key={song.id}
                                                    className={styles.songRow}
                                                    onClick={() => void handlePlaySong(song, "open")}
                                                >
                                                    <SongThumbnail song={song} />
                                                    <div className={styles.songInfo}>
                                                        <div className={styles.songTitle}>{song.title}</div>
                                                        <div className={styles.songArtist}>{song.artist || "未知歌手"}</div>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className={styles.iconBtn}
                                                        aria-label={isCurrent && player.isPlaying ? "暂停" : "播放"}
                                                        onClick={e => {
                                                            e.stopPropagation();
                                                            void handlePlaySong(song, "toggle");
                                                        }}
                                                    >
                                                        {isCurrent && player.isPlaying ? <Pause size={15} /> : <Play size={15} />}
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className={styles.iconBtn}
                                                        aria-label="从歌单移除"
                                                        onClick={e => {
                                                            e.stopPropagation();
                                                            handleRemoveSong(activePlaylist, song.id);
                                                        }}
                                                    >
                                                        <Trash2 size={14} />
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        )}
                    </>
                )}
            </div>

            <div className={styles.section}>
                <div className={styles.sectionHead}>
                    <div>
                        <div className={styles.sectionTitle} style={{ display: "flex", alignItems: "center", gap: 6 }}>
                            <Trophy size={15} /> 一起听时长榜
                        </div>
                        <div className={styles.sectionSub}>累计共同聆听时长排行</div>
                    </div>
                </div>
                {ranking.length === 0 ? (
                    <div className={styles.emptyBox}>还没有一起听记录，去聊天室邀请 TA 一起听歌吧。</div>
                ) : (
                    <div className={styles.rankList}>
                        {ranking.map(row => {
                            const char = chars.find(c => c.id === row.characterId);
                            return (
                                <div key={row.characterId} className={styles.rankRow}>
                                    <span className={styles.rankNum}>{row.rank}</span>
                                    <ListeningAvatar avatar={char?.avatar ?? undefined} name={char?.name || row.characterId} size={34} />
                                    <div className={styles.rankInfo}>
                                        <div className={styles.rankName}>{char?.name || "角色"}</div>
                                        <div className={styles.rankTime}>累计 {formatListeningTotal(row.milliseconds)}</div>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </div>
    );
}
