// components/music/music-player.tsx — Full-screen immersive music player
// Two visual states: cover (ambient flowing background) and glow lyrics.
// A vinyl mode is kept as a switchable style for nostalgia.
"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMusicPlayer, type PlayMode } from "@/lib/music-context";
import { scrollElementWithinContainer } from "@/lib/dom-scroll";
import { kvGet, kvSet } from "@/lib/kv-db";
import { extractCoverPalette, DEFAULT_COVER_PALETTE, type CoverPalette } from "@/lib/cover-color";
import {
    getUserPlaylists, addTracksToPlaylist, removeTracksFromPlaylist, getNeteasePlayInfo,
    isNeteaseConfigured, recordTrackPlaylist, removeTrackPlaylistRecord, getTrackPlaylistId,
    getSongCommentPage, getNeteaseSongDetail,
    type NeteasePlaylist,
} from "@/lib/music-service";
import MusicCommentsPage from "./music-comments";
import MusicArtistPage from "./music-artist";
import { loadMusicBg, playerBgStyle, MUSIC_BG_EVENT, type MusicBgConfig } from "@/lib/music-bg";
import { createMusicListeningContext, parseTimedLyrics, type TimedLyric } from "@/lib/music-listening";
import { activeLyricIndex, lyricRange } from "@/lib/lyric-selection";
import { getMusicControlBridge } from "@/lib/music-control-bridge";
import { pushChatMessage } from "@/lib/chat-storage";
import { getListeningRoom, leaveListeningRoom, requestListeningReply } from "@/lib/listen-together";
import { loadListeningLibrary, editListeningPlaylist, songForListeningLibrary, LISTENING_LIBRARY_EVENT } from "@/lib/listening-library";
import { ListeningPlayerPresence, useListeningPresence } from "./listening-presence";

const PLAY_MODE_ICONS: Record<PlayMode, { svg: string; label: string }> = {
    sequence: {
        svg: `<path d="M4 6h16M4 12h16M4 18h16" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>`,
        label: "顺序播放",
    },
    shuffle: {
        svg: `<path d="M18 4l3 3-3 3M18 14l3 3-3 3M3 7h3a5 5 0 0 1 5 5 5 5 0 0 0 5 5h5M21 7h-5a5 5 0 0 0-3.16 1.13M3 17h3a5 5 0 0 0 3.16-1.13" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
        label: "随机播放",
    },
    "repeat-one": {
        svg: `<path d="M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/><text x="12" y="15" text-anchor="middle" fill="currentColor" font-size="8" font-weight="bold">1</text>`,
        label: "单曲循环",
    },
};

const WAVE_BAR_COUNT = 44;

/** Deterministic waveform heights per track so the bar shape is stable. */
function waveHeights(seedText: string): number[] {
    let seed = 0;
    for (let i = 0; i < seedText.length; i++) seed = (seed * 31 + seedText.charCodeAt(i)) % 100000;
    const heights: number[] = [];
    for (let i = 0; i < WAVE_BAR_COUNT; i++) {
        const v = Math.abs(Math.sin(seed * 0.37 + i * 0.9) * 0.6 + Math.sin(seed * 0.11 + i * 2.3) * 0.4);
        heights.push(6 + Math.round(v * 16));
    }
    return heights;
}

function formatCount(value: number): string {
    if (!Number.isFinite(value) || value <= 0) return "";
    if (value >= 100000000) return `${Math.round(value / 10000000) / 10}亿`;
    if (value >= 10000) return `${Math.round(value / 1000) / 10}万`;
    return String(value);
}

type PlayerStyle = "modern" | "vinyl";
type BodyView = "cover" | "lyrics";

export default function MusicPlayer() {
    const player = useMusicPlayer();
    const progressRef = useRef<HTMLDivElement>(null);
    const [isDragging, setIsDragging] = useState(false);
    const [dragTime, setDragTime] = useState(0);
    const [view, setView] = useState<BodyView>("cover");
    const [playerStyle, setPlayerStyle] = useState<PlayerStyle>(() =>
        (typeof window !== "undefined" && kvGet("music-player-style") === "vinyl") ? "vinyl" : "modern");
    const [showQueue, setShowQueue] = useState(false);
    const [showComments, setShowComments] = useState(false);
    const [artistView, setArtistView] = useState<{ id: number; name: string } | null>(null);
    const [palette, setPalette] = useState<CoverPalette>(DEFAULT_COVER_PALETTE);
    const [bgCfg, setBgCfg] = useState<MusicBgConfig>(() => loadMusicBg());
    const [commentTotal, setCommentTotal] = useState(0);
    const listening = useListeningPresence();
    const [selectingLyrics, setSelectingLyrics] = useState(false);
    const [lyricSelection, setLyricSelection] = useState<{ anchor: number; end: number } | null>(null);

    useEffect(() => {
        const handleBgChange = () => setBgCfg(loadMusicBg());
        window.addEventListener(MUSIC_BG_EVENT, handleBgChange);
        return () => window.removeEventListener(MUSIC_BG_EVENT, handleBgChange);
    }, []);

    // kv cache hydrates asynchronously from IndexedDB — the initial read above
    // may run before it's ready, silently dropping the saved vinyl preference
    // and custom background. Re-read a few times until hydration has settled.
    useEffect(() => {
        const timers = [300, 1200, 3000].map(ms => setTimeout(() => {
            const stored = kvGet("music-player-style");
            if (stored === "vinyl" || stored === "modern") {
                setPlayerStyle(prev => (prev === stored ? prev : stored));
            }
            setBgCfg(prev => {
                const fresh = loadMusicBg();
                return JSON.stringify(prev) === JSON.stringify(fresh) ? prev : fresh;
            });
        }, ms));
        return () => timers.forEach(clearTimeout);
    }, []);
    const [musicToast, setMusicToast] = useState<string | null>(null);
    const [pendingPlayTrackId, setPendingPlayTrackId] = useState<string | null>(null);
    const musicToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const musicLoadingFallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const currentTime = isDragging ? dragTime : player.currentTime;
    const progress = player.duration > 0 ? currentTime / player.duration : 0;

    const formatTime = (s: number) => {
        if (!s || !isFinite(s)) return "0:00";
        const m = Math.floor(s / 60);
        const sec = Math.floor(s % 60);
        return `${m}:${sec.toString().padStart(2, "0")}`;
    };

    const clearMusicToast = useCallback(() => {
        if (musicToastTimerRef.current) clearTimeout(musicToastTimerRef.current);
        if (musicLoadingFallbackRef.current) clearTimeout(musicLoadingFallbackRef.current);
        musicToastTimerRef.current = null;
        musicLoadingFallbackRef.current = null;
        setMusicToast(null);
        setPendingPlayTrackId(null);
    }, []);

    const showMusicToast = useCallback((text: string, duration = 2000) => {
        if (musicToastTimerRef.current) clearTimeout(musicToastTimerRef.current);
        if (musicLoadingFallbackRef.current) clearTimeout(musicLoadingFallbackRef.current);
        musicToastTimerRef.current = null;
        musicLoadingFallbackRef.current = null;
        setPendingPlayTrackId(null);
        setMusicToast(text);
        if (duration > 0) {
            musicToastTimerRef.current = setTimeout(() => {
                setMusicToast(null);
                musicToastTimerRef.current = null;
            }, duration);
        }
    }, []);

    const beginMusicLoadingToast = useCallback((trackId: string) => {
        if (musicToastTimerRef.current) clearTimeout(musicToastTimerRef.current);
        if (musicLoadingFallbackRef.current) clearTimeout(musicLoadingFallbackRef.current);
        musicToastTimerRef.current = null;
        setPendingPlayTrackId(trackId);
        setMusicToast("加载音乐中...");
        musicLoadingFallbackRef.current = setTimeout(() => {
            setMusicToast(null);
            setPendingPlayTrackId(null);
            musicLoadingFallbackRef.current = null;
        }, 8000);
    }, []);

    useEffect(() => {
        if (!pendingPlayTrackId || player.currentTrack?.id !== pendingPlayTrackId) return;
        clearMusicToast();
    }, [clearMusicToast, pendingPlayTrackId, player.currentTrack?.id]);

    useEffect(() => () => {
        if (musicToastTimerRef.current) clearTimeout(musicToastTimerRef.current);
        if (musicLoadingFallbackRef.current) clearTimeout(musicLoadingFallbackRef.current);
    }, []);

    // ── Ambient palette from cover art ──
    const coverUrl = player.currentTrack?.coverUrl;
    useEffect(() => {
        let cancelled = false;
        extractCoverPalette(coverUrl).then(p => { if (!cancelled) setPalette(p); });
        return () => { cancelled = true; };
    }, [coverUrl]);

    // ── Comment count for current track ──
    const isNeteaseTrack = player.currentTrack?.id?.startsWith("netease_") ?? false;
    const neteaseId = isNeteaseTrack ? parseInt(player.currentTrack!.id.replace("netease_", ""), 10) : 0;

    useEffect(() => {
        setCommentTotal(0);
        setShowComments(false);
        setArtistView(null);
        if (!neteaseId || !isNeteaseConfigured()) return;
        let cancelled = false;
        getSongCommentPage(neteaseId, 0, 1).then(page => {
            if (!cancelled) setCommentTotal(page.total);
        });
        return () => { cancelled = true; };
    }, [neteaseId]);

    const getTimeFromEvent = useCallback((clientX: number) => {
        const bar = progressRef.current;
        if (!bar || !player.duration) return 0;
        const rect = bar.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
        return ratio * player.duration;
    }, [player.duration]);

    const handleProgressDown = useCallback((e: React.PointerEvent) => {
        e.preventDefault();
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        const time = getTimeFromEvent(e.clientX);
        setDragTime(time);
        setIsDragging(true);
    }, [getTimeFromEvent]);

    const handleProgressMove = useCallback((e: React.PointerEvent) => {
        if (!isDragging) return;
        setDragTime(getTimeFromEvent(e.clientX));
    }, [isDragging, getTimeFromEvent]);

    const handleProgressUp = useCallback((e: React.PointerEvent) => {
        if (!isDragging) return;
        const time = getTimeFromEvent(e.clientX);
        setDragTime(time);
        player.seek(time);
        setIsDragging(false);
    }, [isDragging, getTimeFromEvent, player]);

    const cyclePlayMode = useCallback(() => {
        const modes: PlayMode[] = ["sequence", "shuffle", "repeat-one"];
        const idx = modes.indexOf(player.playMode);
        player.setPlayMode(modes[(idx + 1) % modes.length]);
    }, [player]);

    const togglePlayerStyle = useCallback(() => {
        setPlayerStyle(prev => {
            const next: PlayerStyle = prev === "modern" ? "vinyl" : "modern";
            try { kvSet("music-player-style", next); } catch { /* ignore */ }
            showMusicToast(next === "vinyl" ? "已切换为黑胶唱片样式" : "已切换为现代封面样式");
            return next;
        });
    }, [showMusicToast]);

    // ── Parse LRC lyrics ──
    const parsedLyrics = useRef<TimedLyric[]>([]);
    const [lyricsVersion, setLyricsVersion] = useState(0);
    const [activeLyricIdx, setActiveLyricIdx] = useState(-1);
    const lyricsContainerRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        setSelectingLyrics(false);
        setLyricSelection(null);
    }, [player.currentTrack?.id, view]);

    useEffect(() => {
        const lrc = player.currentTrack?.lyrics || "";
        if (!lrc) {
            parsedLyrics.current = [];
            setLyricsVersion(value => value + 1);
            return;
        }
        const lines: TimedLyric[] = parseTimedLyrics(lrc).filter(line => line.text.trim());
        // 原创歌曲/角色作品存的是纯歌词，没有 LRC 时间轴。至少把歌词完整展示出来。
        if (lines.length === 0) {
            for (const raw of lrc.split("\n")) {
                const text = raw.trim();
                if (!text || /^\[(?:intro|verse\s*\d*|pre-chorus|chorus\s*\d*|interlude|bridge|outro)\]$/i.test(text)) continue;
                lines.push({ time: -1, text });
            }
            const duration = player.duration || player.currentTrack?.duration || 0;
            if (lines.length > 0 && duration > 0) {
                const step = duration / lines.length;
                lines.forEach((line, index) => { line.time = Math.min(duration, step * (index + 0.5)); });
            }
        }
        parsedLyrics.current = lines;
        setLyricsVersion(value => value + 1);
    }, [player.currentTrack?.lyrics, player.currentTrack?.duration, player.duration]);

    useEffect(() => {
        const lyrics = parsedLyrics.current;
        if (lyrics.length === 0 || lyrics.every(line => line.time < 0)) { setActiveLyricIdx(-1); return; }
        setActiveLyricIdx(activeLyricIndex(lyrics, player.currentTime));
    }, [player.currentTime, lyricsVersion]);

    // Auto-scroll lyrics
    useEffect(() => {
        if (view !== "lyrics" || activeLyricIdx < 0 || !lyricsContainerRef.current) return;
        const el = lyricsContainerRef.current.children[activeLyricIdx] as HTMLElement;
        if (el) scrollElementWithinContainer(lyricsContainerRef.current, el, { behavior: "smooth", block: "center" });
    }, [activeLyricIdx, view]);

    const handleLyricClick = useCallback((idx: number, e: React.MouseEvent) => {
        e.stopPropagation();
        if (selectingLyrics) {
            setLyricSelection(prev => {
                if (!prev) return { anchor: idx, end: idx };
                if (prev.anchor === idx && prev.end === idx) return null;
                return { anchor: prev.anchor, end: idx };
            });
            return;
        }
        const line = parsedLyrics.current[idx];
        if (line && line.time >= 0) player.seek(line.time);
    }, [player, selectingLyrics]);

    const handleShareSelectedLyrics = useCallback((e: React.MouseEvent) => {
        e.stopPropagation();
        const current = player.currentTrack;
        if (!current || !lyricSelection) return;
        const selectedLines = lyricRange(parsedLyrics.current, lyricSelection.anchor, lyricSelection.end);
        if (!selectedLines.length) {
            showMusicToast("请先选择至少一句歌词");
            return;
        }
        const text = selectedLines.map(line => line.text).join("\n");
        const bridge = getMusicControlBridge();
        const baseContext = bridge ? createMusicListeningContext(bridge.getState(), null, new Date().toISOString(), selectedLines[0]) : undefined;
        const listeningContext = baseContext ? { ...baseContext, selectedLines } : null;
        const activeRoom = listening.room;
        if (activeRoom && activeRoom.status === "joined" && activeRoom.userJoined !== false) {
            pushChatMessage({
                sessionId: activeRoom.sessionId,
                role: "user",
                content: text,
                mediaType: "lyric_share",
                mediaData: {
                    lyricShare: {
                        title: current.title,
                        artist: current.artist,
                        text,
                        coverUrl: current.coverUrl,
                    },
                },
                ...(listeningContext ? { listeningContext } : {}),
            });
            window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId: activeRoom.sessionId } }));
            requestListeningReply(activeRoom.sessionId);
            setSelectingLyrics(false);
            setLyricSelection(null);
            showMusicToast("已分享歌词卡到一起听聊天");
            return;
        }
        window.dispatchEvent(new CustomEvent("open-mini-chat", {
            detail: {
                share: {
                    type: "lyric_share",
                    title: current.title,
                    artist: current.artist,
                    text,
                    coverUrl: current.coverUrl,
                    listeningContext,
                },
            },
        }));
        setSelectingLyrics(false);
        setLyricSelection(null);
    }, [player.currentTrack, lyricSelection, listening.room, showMusicToast]);

    const [liked, setLiked] = useState(false);
    const [playlistSource, setPlaylistSource] = useState<"shared" | "cloud">("shared");
    const [, refreshLibrary] = useState(0);
    useEffect(() => {
        const update = () => refreshLibrary(n => n + 1);
        window.addEventListener(LISTENING_LIBRARY_EVENT, update);
        return () => window.removeEventListener(LISTENING_LIBRARY_EVENT, update);
    }, []);
    const sharedRoom = listening.room;
    const sharedPlaylists = sharedRoom ? loadListeningLibrary().playlists.filter(p => p.sessionId === sharedRoom.sessionId) : [];
    const [showPlaylistPicker, setShowPlaylistPicker] = useState(false);
    const [playlists, setPlaylists] = useState<NeteasePlaylist[]>([]);
    const [loadingPlaylists, setLoadingPlaylists] = useState(false);
    const [addResult, setAddResult] = useState<{ ok: boolean; message: string } | null>(null);

    // Sync liked state with current track
    useEffect(() => {
        setLiked(player.currentTrack?.liked ?? false);
    }, [player.currentTrack?.id, player.currentTrack?.liked]);

    // Clear add result after 2s
    useEffect(() => {
        if (!addResult) return;
        const t = setTimeout(() => setAddResult(null), 2000);
        return () => clearTimeout(t);
    }, [addResult]);

    useEffect(() => {
        if (!showPlaylistPicker || playlistSource !== "cloud") return;
        let cancelled = false;
        setPlaylists([]);
        if (!isNeteaseTrack || !isNeteaseConfigured()) {
            setLoadingPlaylists(false);
            return;
        }
        setLoadingPlaylists(true);
        getUserPlaylists()
            .then(items => { if (!cancelled) setPlaylists(items); })
            .catch(() => { if (!cancelled) setAddResult({ ok: false, message: "云音乐歌单加载失败" }); })
            .finally(() => { if (!cancelled) setLoadingPlaylists(false); });
        return () => { cancelled = true; };
    }, [showPlaylistPicker, playlistSource, isNeteaseTrack]);

    const handleLike = useCallback(() => {
        if (!player.currentTrack) return;
        setPlaylistSource(getListeningRoom() ? "shared" : "cloud");
        setShowPlaylistPicker(true);
    }, [player.currentTrack]);

    const saveSharedSong = useCallback((playlistId: string) => {
        try {
            const room = getListeningRoom();
            if (!room || room.id !== sharedRoom?.id) throw new Error("一起听会话已变化，请重新选择");
            const list = loadListeningLibrary().playlists.find(p => p.id === playlistId && p.sessionId === room.sessionId);
            if (!list || !player.currentTrack) throw new Error("歌单或歌曲已不可用");
            editListeningPlaylist(room.sessionId, list.id, "self", { add: songForListeningLibrary(player.currentTrack, "self") });
            setLiked(true);
            setShowPlaylistPicker(false);
            setAddResult({ ok: true, message: "已收藏到 " + list.name });
        } catch (e) {
            setAddResult({ ok: false, message: e instanceof Error ? e.message : "收藏失败" });
        }
    }, [player.currentTrack, sharedRoom?.id]);

    const handleAddToPlaylist = useCallback(async (playlist: NeteasePlaylist) => {
        if (!neteaseId) return;
        const result = await addTracksToPlaylist(playlist.id, [neteaseId]);
        if (result.ok) {
            recordTrackPlaylist(neteaseId, playlist.id);
        }
        setAddResult(result);
        setShowPlaylistPicker(false);
    }, [neteaseId]);

    const openShareViaChat = useCallback(() => {
        if (!player.currentTrack) return;
        window.dispatchEvent(new CustomEvent("open-mini-chat", {
            detail: { share: { type: "music", title: player.currentTrack.title, artist: player.currentTrack.artist } },
        }));
    }, [player.currentTrack]);

    const openMiniChat = useCallback(() => {
        window.dispatchEvent(new CustomEvent("open-mini-chat"));
    }, []);

    const openListenTogetherViaChat = useCallback(() => {
        if (!player.currentTrack) return;
        const activeRoom = listening.room;
        if (activeRoom && activeRoom.status !== "declined") {
            leaveListeningRoom(activeRoom.sessionId);
            showMusicToast("已退出一起听");
            return;
        }
        window.dispatchEvent(new CustomEvent("open-mini-chat", {
            detail: {
                share: {
                    type: "listening_invite",
                    title: player.currentTrack.title,
                    artist: player.currentTrack.artist,
                    coverUrl: player.currentTrack.coverUrl,
                },
            },
        }));
    }, [player.currentTrack, listening.room, showMusicToast]);

    const openArtistPage = useCallback(async () => {
        if (!player.currentTrack) return;
        if (!isNeteaseTrack || !isNeteaseConfigured()) {
            showMusicToast("本地歌曲暂无歌手主页");
            return;
        }
        const detail = await getNeteaseSongDetail(neteaseId);
        const first = detail?.artistList?.[0];
        if (!first) {
            showMusicToast("没有找到歌手信息");
            return;
        }
        setArtistView(first);
    }, [player.currentTrack, isNeteaseTrack, neteaseId, showMusicToast]);

    const track = player.currentTrack;
    const waveBars = useMemo(() => waveHeights(track?.id || "lumen"), [track?.id]);

    const getAdjacentTrack = (direction: "prev" | "next") => {
        if (player.queue.length === 0 || !player.currentTrack) return null;
        const idx = player.queue.findIndex(t => t.id === player.currentTrack!.id);
        if (idx < 0) return null;
        if (player.playMode === "shuffle") {
            return player.queue[Math.floor(Math.random() * player.queue.length)] ?? null;
        }
        const offset = direction === "next" ? 1 : -1;
        const nextIdx = (idx + offset + player.queue.length) % player.queue.length;
        return player.queue[nextIdx] ?? null;
    };

    const handleSwitchToTrack = useCallback(async (target: typeof player.currentTrack) => {
        if (!target) return;
        if (target.id.startsWith("netease_")) {
            beginMusicLoadingToast(target.id);
            const nid = parseInt(target.id.replace("netease_", ""), 10);
            const info = await getNeteasePlayInfo(nid);
            if (!info.url) {
                showMusicToast(info.reason || "加载失败，请稍后重试", 2600);
                return;
            }
            player.playUrl(info.url, target);
            if (info.trial) showMusicToast("VIP 歌曲，当前播放 30 秒试听", 2600);
            return;
        }
        player.playTrack(target);
    }, [beginMusicLoadingToast, player, showMusicToast]);

    const handlePrev = useCallback(() => {
        const target = getAdjacentTrack("prev");
        if (target?.id.startsWith("netease_")) {
            void handleSwitchToTrack(target);
            return;
        }
        player.prev();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [handleSwitchToTrack, player]);

    const handleNext = useCallback(() => {
        const target = getAdjacentTrack("next");
        if (target?.id.startsWith("netease_")) {
            void handleSwitchToTrack(target);
            return;
        }
        player.next();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [handleSwitchToTrack, player]);

    if (!track) return null;

    const hasLyrics = parsedLyrics.current.length > 0;
    const modeInfo = PLAY_MODE_ICONS[player.playMode];
    const activeLyricText = activeLyricIdx >= 0 ? parsedLyrics.current[activeLyricIdx]?.text : "";
    const customBg = playerBgStyle(bgCfg);
    const ambientVars = {
        "--mp-c1": palette[0],
        "--mp-c2": palette[1],
        "--mp-c3": palette[2],
        ...(customBg || {}),
    } as React.CSSProperties;

    return (
        <div className="music-player mp-lumen" style={ambientVars}>
            {musicToast && (
                <div className="music-toast-overlay">
                    <div className="music-toast-chip">
                        {musicToast === "加载音乐中..." ? (
                            <span className="ui-loading-toast-content">
                                <span className="ui-loading-spinner" />
                                <span>{musicToast}</span>
                            </span>
                        ) : musicToast}
                    </div>
                </div>
            )}

            {/* Ambient flowing background tinted by cover colors (hidden on custom bg) */}
            <div className="mp-ambient" aria-hidden="true">
                {!customBg && (
                    <>
                        <i className="mp-blob mp-blob-1" />
                        <i className="mp-blob mp-blob-2" />
                        <i className="mp-blob mp-blob-3" />
                    </>
                )}
                <span className="mp-grain" />
                <span className="mp-vignette" />
            </div>

            {/* Header */}
            <div className="mp-top">
                <button className="music-player-close" onClick={player.closeFullPlayer}>
                    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                        <path d="M15 19 8 12l7-7" />
                    </svg>
                </button>
                <div className="mp-titles">
                    <div className="mp-song" {...(view === "lyrics" ? { "data-glow": "" } : {})}>{track.title}</div>
                    <button className="mp-artist" onClick={openArtistPage}>
                        {track.artist || "未知歌手"}
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="m9 5 7 7-7 7" /></svg>
                    </button>
                </div>
                <div className="mp-top-actions">
                    <button className="music-player-ctrl-btn mp-top-btn" onClick={togglePlayerStyle} title={playerStyle === "vinyl" ? "切换现代样式" : "切换黑胶样式"}>
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                            <circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="2.5" fill="currentColor" stroke="none" />
                        </svg>
                    </button>
                    <button className="music-player-ctrl-btn mp-top-btn" onClick={openMiniChat} title="聊天小窗">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                        </svg>
                    </button>
                    <button className="music-player-ctrl-btn mp-top-btn" onClick={openShareViaChat} title="分享到聊天">
                        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                            <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                        </svg>
                    </button>
                </div>
            </div>

            {/* Active Listen Together presence & members modal */}
            <ListeningPlayerPresence />

            {/* Body — cover / vinyl / glow lyrics */}
            <div className="mp-body">
                {view === "lyrics" ? (
                    <div className="mp-lyrics-wrap" onClick={() => { if (!selectingLyrics) setView("cover"); }}>
                        {hasLyrics && (
                            <div className="mp-lyric-share-bar" onClick={e => e.stopPropagation()}>
                                <button
                                    type="button"
                                    className="mp-lyric-share-btn"
                                    data-active={selectingLyrics ? "" : undefined}
                                    onClick={() => {
                                        setSelectingLyrics(v => {
                                            if (v) setLyricSelection(null);
                                            return !v;
                                        });
                                    }}
                                >
                                    {selectingLyrics ? "取消选择" : "分享歌词"}
                                </button>
                                {selectingLyrics && (
                                    <button
                                        type="button"
                                        className="mp-lyric-share-send"
                                        disabled={!lyricSelection}
                                        onClick={handleShareSelectedLyrics}
                                    >
                                        {lyricSelection ? `发送歌词卡 (${Math.abs(lyricSelection.end - lyricSelection.anchor) + 1}行)` : "点击歌词起止行"}
                                    </button>
                                )}
                            </div>
                        )}
                        {hasLyrics ? (
                            <div className="mp-lyrics" ref={lyricsContainerRef} data-lyrics-version={lyricsVersion}>
                                {parsedLyrics.current.map((line, i) => {
                                    const dist = Math.abs(i - activeLyricIdx);
                                    const isSelected = lyricSelection !== null
                                        && i >= Math.min(lyricSelection.anchor, lyricSelection.end)
                                        && i <= Math.max(lyricSelection.anchor, lyricSelection.end);
                                    return (
                                        <div
                                            key={i}
                                            className="mp-lyric-line"
                                            {...(i === activeLyricIdx ? { "data-active": "" } : dist === 1 ? { "data-near": "" } : {})}
                                            {...(isSelected ? { "data-selected": "" } : {})}
                                            onClick={(e) => handleLyricClick(i, e)}
                                        >
                                            {line.text || " "}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="mp-lyrics mp-lyrics-empty">
                                <div className="mp-lyric-line" data-active="">暂无歌词</div>
                            </div>
                        )}
                    </div>
                ) : playerStyle === "vinyl" ? (
                    <div className="music-player-vinyl-area" onClick={() => setView("lyrics")}>
                        <div className="music-player-vinyl-glow" />
                        <div className="music-player-vinyl" {...(player.isPlaying ? { "data-spinning": "" } : {})}>
                            <div className="music-player-vinyl-groove music-player-vinyl-groove-1" />
                            <div className="music-player-vinyl-groove music-player-vinyl-groove-2" />
                            <div className="music-player-vinyl-groove music-player-vinyl-groove-3" />
                            <div className="music-player-vinyl-center">
                                {track.coverUrl ? (
                                    <img src={track.coverUrl} alt="" className="music-player-vinyl-cover" />
                                ) : (
                                    <div className="music-player-vinyl-cover-placeholder">
                                        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
                                            <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                                        </svg>
                                    </div>
                                )}
                            </div>
                            <div className="music-player-vinyl-dot" />
                        </div>
                        <div className="music-player-tonearm" {...(player.isPlaying ? { "data-playing": "" } : {})}>
                            <div className="music-player-tonearm-pivot" />
                            <div className="music-player-tonearm-arm" />
                            <div className="music-player-tonearm-joint" />
                            <div className="music-player-tonearm-head" />
                        </div>
                    </div>
                ) : (
                    <div className="mp-cover-area" onClick={() => setView("lyrics")}>
                        <div className="mp-cover" {...(player.isPlaying ? {} : { "data-paused": "" })}>
                            {track.coverUrl ? (
                                <img src={track.coverUrl} alt="" />
                            ) : (
                                <div className="mp-cover-placeholder">
                                    <svg width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1">
                                        <path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" />
                                    </svg>
                                </div>
                            )}
                        </div>
                        <div className="mp-lyric-peek">
                            {activeLyricText ? (
                                <>「{activeLyricText}」<span>点击查看歌词</span></>
                            ) : hasLyrics ? (
                                <span>点击查看歌词</span>
                            ) : null}
                        </div>
                    </div>
                )}
            </div>

            {/* Waveform progress */}
            <div className="mp-progress-area">
                <div
                    ref={progressRef}
                    className="mp-wave"
                    onPointerDown={handleProgressDown}
                    onPointerMove={handleProgressMove}
                    onPointerUp={handleProgressUp}
                    onPointerCancel={handleProgressUp}
                >
                    {waveBars.map((h, i) => {
                        const lit = (i + 0.5) / WAVE_BAR_COUNT <= progress;
                        const head = Math.abs((i + 0.5) / WAVE_BAR_COUNT - progress) < 0.5 / WAVE_BAR_COUNT;
                        return <i key={i} style={{ height: `${h}px` }} {...(head ? { "data-head": "" } : lit ? { "data-lit": "" } : {})} />;
                    })}
                </div>
                <div className="mp-times">
                    <span>{formatTime(currentTime)}</span>
                    <span>{formatTime(player.duration)}</span>
                </div>
            </div>

            {/* Controls */}
            <div className="mp-controls">
                <button className="music-player-ctrl-btn mp-ctrl-side" onClick={cyclePlayMode} title={modeInfo.label}>
                    <svg width="20" height="20" viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: modeInfo.svg }} />
                </button>
                <button className="music-player-ctrl-btn mp-ctrl" onClick={handlePrev}>
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M6 6h2v12H6zm3.5 6l8.5 6V6z" />
                    </svg>
                </button>
                <button className="music-player-ctrl-btn mp-ctrl-play" onClick={player.togglePlay}>
                    {player.isPlaying ? (
                        <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M6 4h4v16H6zm8 0h4v16h-4z" />
                        </svg>
                    ) : (
                        <svg width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
                            <path d="M8 5v14l11-7z" />
                        </svg>
                    )}
                </button>
                <button className="music-player-ctrl-btn mp-ctrl" onClick={handleNext}>
                    <svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor">
                        <path d="M6 18l8.5-6L6 6v12zm8.5 0h2V6h-2v12z" />
                    </svg>
                </button>
                <button
                    className="music-player-ctrl-btn mp-ctrl-side"
                    onClick={() => setShowQueue(true)}
                    disabled={player.queue.length === 0}
                    title="播放列表"
                >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
                        <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
                    </svg>
                </button>
            </div>

            {/* Social row: like / comments / share */}
            <div className="mp-social">
                <button className="mp-social-btn" {...(liked ? { "data-liked": "" } : {})} onClick={handleLike}>
                    {liked ? (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" stroke="none">
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                    ) : (
                        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
                        </svg>
                    )}
                    <span>喜欢</span>
                </button>
                <button
                    className="mp-social-btn"
                    onClick={() => {
                        if (!isNeteaseTrack) { showMusicToast("本地歌曲暂无评论区"); return; }
                        setShowComments(true);
                    }}
                >
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
                        <path d="M21 12a8.5 8.5 0 0 1-12.4 7.6L4 21l1.5-4.3A8.5 8.5 0 1 1 21 12z" />
                    </svg>
                    <span>{commentTotal > 0 ? formatCount(commentTotal) : "评论"}</span>
                </button>
                <button
                    className="mp-social-btn"
                    {...(listening.room && listening.room.status !== "declined" ? { "data-liked": "" } : {})}
                    onClick={openListenTogetherViaChat}
                >
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3" />
                    </svg>
                    <span>{listening.room && listening.room.status !== "declined" ? "退出一起听" : "一起听"}</span>
                </button>
                <button className="mp-social-btn" onClick={openShareViaChat}>
                    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" />
                        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />
                    </svg>
                    <span>分享</span>
                </button>
            </div>

            {/* Queue drawer */}
            {showQueue && (
                <div className="music-queue-overlay" onClick={() => setShowQueue(false)}>
                    <div className="music-queue-drawer" onClick={e => e.stopPropagation()}>
                        <div className="music-queue-header">
                            <span>播放列表</span>
                            <span className="music-queue-count">{player.queue.length}首</span>
                            <button className="music-playlist-picker-close" onClick={() => setShowQueue(false)}>
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                            </button>
                        </div>
                        <div className="music-queue-list">
                            {player.queue.map((t, idx) => {
                                const isCurrent = t.id === track.id;
                                return (
                                    <div
                                        key={t.id}
                                        className="music-queue-item"
                                        role="button"
                                        tabIndex={0}
                                        {...(isCurrent ? { "data-current": "" } : {})}
                                        onClick={() => { void handleSwitchToTrack(t); }}
                                    >
                                        <span className="music-queue-item-idx">{idx + 1}</span>
                                        <div className="music-queue-item-info">
                                            <div className="music-queue-item-title">{t.title}</div>
                                            <div className="music-queue-item-artist">{t.artist}</div>
                                        </div>
                                        {isCurrent && player.isPlaying && (
                                            <div className="music-wave music-queue-wave">{[0, 1, 2].map(i => <span key={i} className="music-wave-bar" style={{ animationDelay: `${i * 0.15}s` }} />)}</div>
                                        )}
                                        {!isCurrent && (
                                            <button
                                                className="music-queue-item-del"
                                                onClick={e => { e.stopPropagation(); player.removeFromQueue(t.id); }}
                                            >
                                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                                            </button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* Playlist picker overlay (Shared Listening / Netease Cloud) */}
            {showPlaylistPicker && (
                <div className="music-playlist-picker-overlay" onClick={() => setShowPlaylistPicker(false)}>
                    <div className="music-playlist-picker" onClick={e => e.stopPropagation()}>
                        <div className="music-playlist-picker-header">
                            <span>收藏到歌单</span>
                            <div className="mp-playlist-source" role="group" aria-label="歌单来源">
                                <button type="button" aria-pressed={playlistSource === "shared"} onClick={() => setPlaylistSource("shared")}>一起听</button>
                                <button type="button" aria-pressed={playlistSource === "cloud"} onClick={() => setPlaylistSource("cloud")}>云音乐</button>
                            </div>
                            <button className="music-playlist-picker-close" onClick={() => setShowPlaylistPicker(false)}>
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
                            </button>
                        </div>
                        <div className="music-playlist-picker-list">
                            {playlistSource === "shared" ? (
                                <>
                                    <div className="mp-picker-caption">{sharedRoom ? `${listening.name} · 共同歌单` : "先选择一起听的对象"}</div>
                                    {sharedPlaylists.map(pl => (
                                        <button key={pl.id} type="button" className="music-playlist-picker-item" onClick={() => saveSharedSong(pl.id)}>
                                            <span className="mp-shared-cover">♫</span>
                                            <span className="music-playlist-picker-info">
                                                <span className="music-playlist-picker-name">{pl.name}</span>
                                                <small className="music-playlist-picker-count">{pl.songs.length} 首</small>
                                            </span>
                                        </button>
                                    ))}
                                    {sharedRoom && !sharedPlaylists.length && (
                                        <div className="music-playlist-picker-loading">在一起听页面创建一张共同歌单吧</div>
                                    )}
                                </>
                            ) : !isNeteaseTrack ? (
                                <div className="music-playlist-picker-loading">本地歌曲可收藏到一起听歌单</div>
                            ) : !isNeteaseConfigured() ? (
                                <div className="music-playlist-picker-loading">请先在设置中连接云音乐账号</div>
                            ) : loadingPlaylists ? (
                                <div className="music-playlist-picker-loading">加载歌单...</div>
                            ) : playlists.length === 0 ? (
                                <div className="music-playlist-picker-loading">没有找到歌单</div>
                            ) : playlists.map(pl => (
                                <button key={pl.id} type="button" className="music-playlist-picker-item" onClick={() => handleAddToPlaylist(pl)}>
                                    <img src={pl.coverUrl} alt="" className="music-playlist-picker-cover" />
                                    <div className="music-playlist-picker-info">
                                        <div className="music-playlist-picker-name">{pl.name}</div>
                                        <div className="music-playlist-picker-count">{pl.trackCount}首</div>
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* Comments overlay */}
            {showComments && neteaseId > 0 && (
                <MusicCommentsPage
                    songId={neteaseId}
                    title={track.title}
                    artist={track.artist}
                    coverUrl={track.coverUrl}
                    onClose={() => setShowComments(false)}
                />
            )}

            {/* Artist overlay */}
            {artistView && (
                <MusicArtistPage
                    artistId={artistView.id}
                    artistName={artistView.name}
                    onClose={() => setArtistView(null)}
                />
            )}

            {/* Add result toast */}
            {addResult && (
                <div className={`music-toast ${addResult.ok ? "music-toast-ok" : "music-toast-err"}`}>
                    {addResult.ok ? "✓ " : "✗ "}{addResult.message}
                </div>
            )}

        </div>
    );
}
