"use client";
import { useEffect, useState, useRef, useMemo, type CSSProperties, type ReactNode } from "react";
import { listeningEntryTiming } from "@/lib/listening-motion";
import { createPortal } from "react-dom";
import { ArrowLeft, Plus, Play, Pause, Trash2, Pencil, ChevronDown, Check, Music2 } from "lucide-react";
import { useMusicControlsOptional } from "@/lib/music-context";
import { loadChatSessions, resolveSessionCharacterId } from "@/lib/chat-storage";
import { loadCharacters } from "@/lib/character-storage";
import { activateListeningSong } from "@/lib/listening-playback";
import { resolveListeningSongCover } from "@/lib/listening-song-cover";
import { getListeningRoom, sendListeningInvitation } from "@/lib/listen-together";
import { ListeningSongPicker } from "./listening-song-picker";
import type { MusicTrack } from "@/lib/music-storage";
import {
    createListeningPlaylist,
    editListeningPlaylist,
    deleteListeningPlaylist,
    loadListeningLibrary,
    LISTENING_LIBRARY_EVENT,
    type SharedListeningSong,
} from "@/lib/listening-library";
import { ListeningAvatar, ListeningPlayerPresence, useListeningPresence } from "./listening-presence";
import styles from "./listening-library.module.css";
import ListeningAlbumShelf from "./listening-album-shelf";

function PlaylistCover({ songs, name }: { songs: SharedListeningSong[]; name: string }) {
    const latest = songs.reduce<SharedListeningSong | undefined>((a, b) => !a || b.addedAt >= a.addedAt ? b : a, undefined);
    const [cover, setCover] = useState<string>();
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        let active = true; setCover(latest?.coverUrl); setFailed(false);
        if (latest && !latest.coverUrl) void resolveListeningSongCover(latest).then(url => { if (active) setCover(url); });
        return () => { active = false; };
    }, [latest?.id, latest?.coverUrl]);
    return <span className={styles.albumArt + " " + styles.songCover}>{cover && !failed ? <img src={cover} alt="" loading="lazy" onError={() => setFailed(true)} /> : <span>{name.slice(0, 12)}</span>}</span>;
}

function ListeningTrackCover({ song, currentCover }: { song: SharedListeningSong; currentCover?: string }) {
    const ref = useRef<HTMLSpanElement>(null);
    const [resolved, setResolved] = useState<string>();
    const [failed, setFailed] = useState(false);
    const supplied = currentCover || song.coverUrl;
    const cover = supplied || resolved;
    useEffect(() => {
        let alive = true; setResolved(undefined);
        if (supplied) return;
        const load = () => { void resolveListeningSongCover(song).then(url => { if (alive) setResolved(url); }); };
        const node = ref.current;
        if (!node || typeof IntersectionObserver === "undefined") { load(); return () => { alive = false; }; }
        const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) { observer.disconnect(); load(); } }, { rootMargin: "80px" });
        observer.observe(node);
        return () => { alive = false; observer.disconnect(); };
    }, [song.id, supplied]);
    useEffect(() => setFailed(false), [cover]);
    return <span ref={ref} className={styles.songCoverImage}>{cover && !failed && <img src={cover} alt="" loading="lazy" onError={() => setFailed(true)} />}</span>;
}

export default function ListeningLibrary({
    sessionId,
    heroActions,
    heroSessionId,
    onToast,
}: {
    sessionId?: string;
    heroActions?: ReactNode;
    heroSessionId?: string;
    onToast?: (text: string) => void;
}) {
    const rootRef = useRef<HTMLElement>(null);
    const detailRef = useRef<HTMLDivElement>(null);
    const draftRef = useRef<HTMLInputElement>(null);
    const savingDraft = useRef(false);
    const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
    const pressStart = useRef({ x: 0, y: 0 });
    const held = useRef(false);
    const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
    const clearHold = () => { if (hold.current) clearTimeout(hold.current); hold.current = null; };
    useEffect(() => () => clearHold(), []);
    const player = useMusicControlsOptional();
    const [invitePicker, setInvitePicker] = useState(false);
    const presence = useListeningPresence();
    const [expanded, setExpanded] = useState<string | null>(null);
    const [album, setAlbum] = useState<string | null>(null);
    const [, refresh] = useState(0);
    const [tab] = useState<"rank" | "library">(sessionId ? "library" : "rank");
    const [scope, setScope] = useState(sessionId || getListeningRoom()?.sessionId || "");
    const [picker, setPicker] = useState(false);
    const [editing, setEditing] = useState<string | null>(null);
    const [name, setName] = useState("");
    const [notice, setNotice] = useState("");
    const [busy, setBusy] = useState(false);
    const [songPickerSessionId, setSongPickerSessionId] = useState<string | null>(null);

    useEffect(() => {
        const update = () => refresh(n => n + 1);
        const events = [LISTENING_LIBRARY_EVENT, "settings-bindings-updated", "chat-sessions-updated"];
        events.forEach(e => window.addEventListener(e, update));
        return () => events.forEach(e => window.removeEventListener(e, update));
    }, []);

    const chars = loadCharacters();
    const sessions = loadChatSessions().filter(s => !s.isSpectator);
    const session = sessions.find(s => s.id === scope);
    const getCharAvatar = (contactId?: string) => {
        const c = chars.find(item => item.id === contactId);
        return c?.avatar ?? null;
    };
    const sessionCharId = (s: typeof sessions[0]) => resolveSessionCharacterId(s) || s.contactId;
    const sessionName = (id: string) => {
        const s = sessions.find(item => item.id === id);
        if (!s) return "选择聊天";
        if (s.isGroup) return s.groupName || "群聊";
        const cid = sessionCharId(s);
        return s.alias || chars.find(c => c.id === cid)?.name || "选择聊天";
    };
    const sessionAvatar = (s: typeof sessions[0]) => s.isGroup ? null : getCharAvatar(sessionCharId(s));
    const actorName = (id: string) => id === "self" ? "你" : chars.find(c => c.id === id)?.name || "成员";
    const libraryData = loadListeningLibrary();
    const playlists = libraryData.playlists.filter(p => p.sessionId === scope && session);
    const chatContactIds = sessions.filter(s => !s.isGroup).map(s => sessionCharId(s)).filter(Boolean);
    const candidateIds = Array.from(new Set([...Object.keys(libraryData.totals), ...chatContactIds])).filter(id => chars.some(c => c.id === id));
    const ranking = candidateIds.map(characterId => ({
        characterId,
        milliseconds: libraryData.totals[characterId] || 0,
    })).filter(item => item.milliseconds > 0)
      .sort((a, b) => b.milliseconds - a.milliseconds || a.characterId.localeCompare(b.characterId))
      .map((item, i, all) => ({
          ...item,
          rank: all.findIndex(x => x.milliseconds === item.milliseconds) + 1,
      }));
    const heroRoom = (!heroSessionId || presence.room?.sessionId === heroSessionId) ? presence.room : null;
    const hasListeningState = !!heroRoom && heroRoom.status !== "declined";
    const joined = hasListeningState && heroRoom?.userJoined !== false && (heroRoom?.isGroup ? presence.members.some(m => m.status === "joined") : heroRoom?.status === "joined");
    const partnerAvatar = presence.avatar;
    const entry = useMemo(() => listeningEntryTiming(joined, heroRoom?.lastGlowAt), [joined, heroRoom?.id, heroRoom?.lastGlowAt, heroRoom?.glowEpoch]);

    const showNotice = (msg: string) => {
        setNotice(msg);
        if (msg) onToast?.(msg);
    };

    const handlePickTrackForSession = (track: MusicTrack, playUrl?: string) => {
        const targetSessionId = songPickerSessionId;
        setSongPickerSessionId(null);
        if (player) {
            if (!player.queue.some(t => t.id === track.id)) {
                player.setQueue([track, ...player.queue]);
            }
            if (playUrl) {
                player.playUrl(playUrl, track);
            } else {
                player.playTrack(track);
            }
        }
        if (targetSessionId) {
            setTimeout(() => {
                invite(targetSessionId, track);
            }, 80);
        }
    };

    const invite = (id: string, customTrack?: MusicTrack) => {
        try {
            const track = customTrack || player?.currentTrack;
            if (!track) {
                setSongPickerSessionId(id);
                return;
            }
            const target = sessions.find(s => s.id === id);
            if (!target) return;
            sendListeningInvitation(id, { title: track.title, artist: track.artist, coverUrl: track.coverUrl });
            setInvitePicker(false);
            showNotice("邀请已发送，等待角色回应");
        } catch (e) {
            showNotice(e instanceof Error ? e.message : "邀请失败");
        }
    };
    const act = (fn: () => void) => { try { fn(); setNotice(""); } catch (e) { showNotice(e instanceof Error ? e.message : "操作失败"); } };
    const saveDraft = () => {
        if (editing !== "new" || savingDraft.current) return;
        savingDraft.current = true;
        try {
            if (name.trim()) createListeningPlaylist(scope, name.trim(), "self");
            setEditing(null); setName(""); setNotice("");
        } catch (e) {
            savingDraft.current = false;
            showNotice(e instanceof Error ? e.message : "保存失败");
        }
    };
    useEffect(() => { if (editing === "new") draftRef.current?.focus({ preventScroll: true }); }, [editing]);
    useEffect(() => {
        if (!album || player?.showFullPlayer) return;
        const node = detailRef.current; if (!node) return;
        node.focus({ preventScroll: true });
    }, [album, player?.showFullPlayer]);
    const play = async (song: SharedListeningSong, action: "toggle" | "open" = "toggle") => {
        if (busy) return;
        setBusy(true); setNotice("");
        try { await activateListeningSong(song, action, () => player?.openFullPlayer()); }
        catch (e) { showNotice(e instanceof Error ? e.message : "暂时无法播放"); }
        finally { setBusy(false); }
    };

    return <section ref={rootRef} className={styles.page} data-listening-home={!sessionId || undefined} data-listening-active={!sessionId && hasListeningState || undefined} data-entry-ready={entry.ready} data-entry-animate={entry.animate} style={{ "--listening-page-delay": `${entry.delayMs}ms` } as CSSProperties} aria-label="一起听榜单与歌单">
        {!sessionId && <div className={styles.hero} key={`${heroRoom?.id}:${heroRoom?.lastGlowAt || 0}`}>
            {entry.ready && <div className={styles.starField} aria-hidden="true">{[[9, 25, 16], [86, 14, 9], [15, 67, 11], [90, 66, 18], [28, 8, 5], [71, 39, 8], [6, 48, 5], [74, 83, 6], [32, 89, 4], [59, 19, 3], [81, 55, 3], [23, 41, 3], [65, 70, 4], [45, 53, 2], [93, 37, 2], [12, 80, 2], [55, 92, 3], [38, 30, 2]].map(([x, y, size], i) => <span key={i} data-dot={size < 5} style={{ left: `${x}%`, top: `${y}%`, right: "auto", fontSize: `${size}px`, width: size < 5 ? `${size}px` : undefined, height: size < 5 ? `${size}px` : undefined, animationDuration: `${2.8 + i % 6 * 0.57}s`, animationDelay: `${-i * 0.93}s` } as CSSProperties}>{size < 5 ? "" : "✦"}</span>)}</div>}
            <div className={styles.recordTitle}><span className={styles.titleStars} aria-hidden="true" style={{ visibility: entry.ready ? "visible" : "hidden" }}><i>✦</i> <i>·</i> <i>✦</i></span><strong>THE SOUND</strong><em>of our time</em></div>
            <div className={styles.photoReveal} data-expanded={hasListeningState}><div className={styles.photoStage}>
                {hasListeningState && <div className={styles.pair} data-joined={joined}><span className={styles.heroAvatar}><span className={styles.heroPhoto}><ListeningAvatar src={presence.userAvatar} name={presence.userName} /></span></span><span className={styles.heroAvatar}><span className={styles.heroPhoto}><ListeningAvatar src={partnerAvatar} name={presence.name} /></span></span></div>}
            </div></div>
            {heroRoom && <ListeningPlayerPresence />}
            {heroActions ? <div className={styles.heroActions}>{heroActions}</div> : <><button type="button" className={styles.inviteButton} disabled={!!presence.room && presence.room.status !== "declined"} onClick={() => heroSessionId ? invite(heroSessionId) : setInvitePicker(!invitePicker)} aria-expanded={invitePicker}>{presence.room && presence.room.status !== "declined" ? (joined ? (heroRoom?.startedAt ? `一起听了${Math.max(0, Math.floor((Date.now() - heroRoom.startedAt) / 60000))}分钟` : "一起听进行中") : "等待加入") : "邀请一起听"}</button>{invitePicker && <div className={styles.invitePicker} role="group" aria-label="邀请一起听的聊天" onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); setInvitePicker(false); } }}><div className={styles.inviteHeading}>邀请谁来听<button type="button" aria-label="收起邀请列表" onClick={() => setInvitePicker(false)}>×</button></div>{sessions.map(s => <button type="button" className={styles.inviteRow} key={s.id} onClick={() => invite(s.id)}><span className={styles.avatar}><ListeningAvatar src={sessionAvatar(s)} name={sessionName(s.id)} /></span><span className={styles.inviteLabel}><strong>{sessionName(s.id)}</strong><small>{s.isGroup ? "群聊 · 一起分享此刻" : "一起听同一首歌"}</small></span><Plus size={16} /></button>)}{!sessions.length && <p>先建立一个聊天室</p>}</div>}</>}
        </div>}
        {!sessionId && <div className={styles.sectionHead}><h3>陪伴时光</h3></div>}
        {tab === "rank" ? <>
            {!ranking.length && <div className={styles.empty}>还没有一起听的时光<br /><small>下一首歌，和喜欢的人一起听。</small></div>}
            {heroSessionId && sessions.some(s => s.id === heroSessionId && (s.isGroup || !ranking.some(r => r.characterId === sessionCharId(s)))) && <details className={styles.currentLibrary}><summary>{sessionName(heroSessionId)} · 共同歌单</summary><ListeningLibrary sessionId={heroSessionId} onToast={onToast} /></details>}
            <ol className={styles.ranking}>{ranking.map(r => {
                const c = chars.find(item => item.id === r.characterId)!; const chats = sessions.filter(s => !s.isGroup && sessionCharId(s) === c.id); return <li key={c.id} className={styles.person}>
                    <button type="button" className={styles.rankButton} aria-expanded={expanded === c.id} onClick={() => setExpanded(expanded === c.id ? null : c.id)}><span className={styles.rank}>{r.rank}</span><span className={styles.avatar}><ListeningAvatar src={c.avatar} name={c.name} /></span><strong>{c.name}<small>累计一起听时光</small></strong><span className={styles.time}>{r.milliseconds > 0 && r.milliseconds < 60000 ? <small>不足1分钟</small> : <>{Math.floor(r.milliseconds / 60000)}<small> 分钟</small></>}</span></button>
                    {expanded === c.id && <div className={styles.expanded}>{chats.length ? chats.map(s => <ListeningLibrary key={s.id} sessionId={s.id} onToast={onToast} />) : <p className={styles.hint}>暂无可访问的共同歌单</p>}</div>}
                </li>;
            })}</ol></> : <>
            <div className={styles.scope}><button type="button" aria-expanded={picker} aria-controls="listening-session-picker" onClick={() => setPicker(!picker)}>{sessionName(scope)}<ChevronDown size={16} /></button>
                {picker && <div id="listening-session-picker" className={styles.picker} role="group" aria-label="选择聊天" onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); setPicker(false); } }}>{sessions.map(s => <button type="button" key={s.id} onClick={() => { setScope(s.id); setPicker(false); setEditing(null); }}>{sessionName(s.id)}{s.id === scope && <Check size={16} />}</button>)}</div>}</div>
            {!session && <div className={styles.empty}>先选择一个聊天，建立你们的歌单。</div>}
            {session && <ListeningAlbumShelf><div className={styles.albumCard + " " + styles.createAlbum}><button type="button" className={styles.albumArt} aria-label="创建歌单" onClick={() => { savingDraft.current = false; setEditing("new"); setName(""); }}><Plus size={30} /></button>{editing === "new" ? <input ref={draftRef} className={styles.albumNameInput} data-listening-name aria-label="新歌单名称" placeholder="歌单名称" value={name} maxLength={60} onChange={e => setName(e.target.value)} onBlur={saveDraft} onKeyDown={e => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); saveDraft(); } if (e.key === "Escape") { e.stopPropagation(); savingDraft.current = true; setEditing(null); } }} /> : <button type="button" className={styles.createName} onClick={() => { savingDraft.current = false; setEditing("new"); setName(""); }}>创建歌单</button>}</div>{playlists.map(p => <div key={p.id} className={styles.albumCard}>
                <button type="button" className={styles.albumOpen} onPointerDown={e => { if (e.button !== 0) return; held.current = false; pressStart.current = { x: e.clientX, y: e.clientY }; clearHold(); hold.current = setTimeout(() => { held.current = true; setDeleteTarget(p.id); }, 550); }} onPointerMove={e => { if (Math.hypot(e.clientX - pressStart.current.x, e.clientY - pressStart.current.y) > 8) clearHold(); }} onPointerUp={clearHold} onPointerCancel={clearHold} onPointerLeave={clearHold} onContextMenu={e => { e.preventDefault(); clearHold(); held.current = true; setDeleteTarget(p.id); }} onKeyDown={e => { if (e.key === "Delete") { e.preventDefault(); setDeleteTarget(p.id); } }} onClick={() => { if (held.current) { held.current = false; return; } setAlbum(p.id); }}><PlaylistCover songs={p.songs} name={p.name} /><strong>{p.name}</strong><small>{p.songs.length} 首 · {actorName(p.updatedBy)}最近整理</small></button>
                {deleteTarget === p.id && <div className={styles.deleteMenu}><button type="button" onClick={() => act(() => { deleteListeningPlaylist(scope, p.id); setDeleteTarget(null); })}><Trash2 size={14} />删除歌单</button><button type="button" onClick={() => setDeleteTarget(null)}>取消</button></div>}
            </div>)}</ListeningAlbumShelf>}
            {playlists.filter(p => p.id === album).map(p => createPortal(<div ref={detailRef} className={styles.albumDetail} hidden={!!player?.showFullPlayer} tabIndex={-1} role="dialog" aria-modal="true" aria-label={p.name} onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); setEditing(null); setAlbum(null); } }}><div className={styles.detailHeader + " music-header"}><button type="button" className="music-header-action" aria-label="返回共同歌单" onClick={() => setAlbum(null)}><ArrowLeft size={25} strokeWidth={1.8} /></button><span className="music-header-title">共同歌单</span><button type="button" className="music-header-action" aria-label={`修改${p.name}名称`} onClick={() => { setEditing(p.id); setName(p.name); }}><Pencil size={21} strokeWidth={1.8} /></button></div><article className={styles.playlist} key={p.id}><div className={styles.detailIdentity}><PlaylistCover songs={p.songs} name={p.name} /><h3>{p.name}</h3><small>{p.songs.length} 首 · {actorName(p.updatedBy)}最近整理</small></div>
                {editing && editing !== "new" && <form className={styles.edit} onSubmit={e => { e.preventDefault(); act(() => { editListeningPlaylist(scope, editing, "self", { name }); setEditing(null); }); }}><input aria-label="歌单名称" placeholder="给歌单起个名字" value={name} maxLength={60} onChange={e => setName(e.target.value)} /><button type="submit" disabled={!name.trim()}>保存</button><button type="button" onClick={() => setEditing(null)}>取消</button></form>}
                {!p.songs.length && <p className={styles.hint}>还没有歌曲，等一首让你们心动的。</p>}
                <div className={styles.songList}>{p.songs.map((song, index) => <div className={styles.song} key={song.id}><button type="button" className={styles.songArtwork} disabled={busy} aria-label={`${player?.currentTrack?.id === song.id && player.isPlaying ? "暂停" : "播放"}${song.title}`} aria-pressed={player?.currentTrack?.id === song.id && !!player.isPlaying} onClick={() => void play(song)}><Music2 size={18} /><ListeningTrackCover song={song} currentCover={player?.currentTrack?.id === song.id ? player.currentTrack.coverUrl : undefined} /><span className={styles.songPlay}>{player?.currentTrack?.id === song.id && player.isPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" />}</span></button><button type="button" className={styles.songLabel} disabled={busy} aria-label={`打开${song.title}播放详情`} onClick={() => void play(song, "open")}><strong>{song.title}</strong><small>{song.artist}</small><span className={styles.songCredit}>{actorName(song.addedBy)}加入</span></button><span className={styles.songNumber} aria-hidden="true">{String(index + 1).padStart(2, "0")}</span><button type="button" className={styles.songRemove} aria-label={`从${p.name}移除${song.title}`} onClick={() => act(() => editListeningPlaylist(scope, p.id, "self", { removeId: song.id }))}><Trash2 size={16} /></button></div>)}</div>
            </article>{notice && <p role="status" className={styles.notice}>{notice}</p>}</div>, rootRef.current?.closest(".music-app") || rootRef.current!, p.id))}
        </>}
        {notice && <p role="status" className={styles.notice}>{notice}</p>}
        {songPickerSessionId && <ListeningSongPicker onClose={() => setSongPickerSessionId(null)} onSelectTrack={handlePickTrackForSession} />}
    </section>;
}
