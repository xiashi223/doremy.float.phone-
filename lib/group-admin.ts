// lib/group-admin.ts
// Group admin roles: owner / admin / member, mute state, permission checks,
// action application and the {{groupRoster}} prompt macro.
// Member keys: "self" = the user, otherwise characterId.

import { ChatSession, loadChatSessions, saveChatSessions } from "./chat-storage";
import { loadCharacters } from "./character-storage";

export const GROUP_SELF_KEY = "self";

export type GroupAdminAction =
    | "transfer_owner"
    | "set_admin"
    | "unset_admin"
    | "kick"
    | "invite"
    | "mute"
    | "unmute";

export type GroupRole = "owner" | "admin" | "member";

// ── Roles ──────────────────────────────────────────────

export function getGroupOwnerKey(session: ChatSession): string {
    if (session.groupOwnerId) return session.groupOwnerId;
    // Legacy groups (created before roles existed): the user is the owner.
    // Spectator groups without an explicit owner: first member owns the group.
    if (session.isSpectator) return session.participantIds?.[0] || GROUP_SELF_KEY;
    return GROUP_SELF_KEY;
}

export function getGroupRole(session: ChatSession, key: string): GroupRole {
    if (getGroupOwnerKey(session) === key) return "owner";
    if ((session.groupAdminIds || []).includes(key)) return "admin";
    return "member";
}

/** Is this key currently part of the group? ("self" counts unless spectator) */
export function isGroupMemberKey(session: ChatSession, key: string): boolean {
    if (key === GROUP_SELF_KEY) return !session.isSpectator;
    return (session.participantIds || []).includes(key);
}

// ── Mute state ─────────────────────────────────────────

export function getGroupMuteRemainingMs(session: ChatSession, key: string, now?: number): number {
    const until = session.groupMutes?.[key];
    if (!until) return 0;
    const ms = new Date(until).getTime() - (now ?? Date.now());
    return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export function isGroupMuted(session: ChatSession, key: string, now?: number): boolean {
    return getGroupMuteRemainingMs(session, key, now) > 0;
}

export function formatMuteDurationLabel(minutes: number): string {
    if (minutes % 1440 === 0 && minutes >= 1440) return `${minutes / 1440}天`;
    if (minutes % 60 === 0 && minutes >= 60) return `${minutes / 60}小时`;
    return `${minutes}分钟`;
}

export function formatMuteRemainingLabel(ms: number): string {
    const totalMinutes = Math.ceil(ms / 60000);
    if (totalMinutes >= 1440) return `${Math.ceil(totalMinutes / 1440)}天`;
    if (totalMinutes >= 60) return `${Math.ceil(totalMinutes / 60)}小时`;
    return `${Math.max(totalMinutes, 1)}分钟`;
}

// ── Permission matrix ──────────────────────────────────

/**
 * Whether `actorKey` may perform `action` on `targetKey`.
 * Rules mirror WeChat: owner may do everything; admins may kick/invite/mute
 * plain members only; nobody targets the owner; admins don't target admins.
 * Characters may not target the user unless the session opts in.
 */
export function canGroupAdminAct(
    session: ChatSession,
    actorKey: string,
    action: GroupAdminAction,
    targetKey: string,
): boolean {
    if (!actorKey || !targetKey) return false;
    if (!isGroupMemberKey(session, actorKey)) return false;
    const actorRole = getGroupRole(session, actorKey);
    if (actorRole === "member") return false;
    if (actorKey === targetKey && action !== "unmute") return false;

    // Characters targeting the user: kicking is never allowed (the session
    // can't lose its user), muting requires the opt-in switch; handing the
    // user ownership/admin is harmless and follows the normal matrix.
    if (targetKey === GROUP_SELF_KEY && actorKey !== GROUP_SELF_KEY) {
        if (action === "kick") return false;
        if (action === "mute" && session.allowAdminActionsOnUser !== true) return false;
    }

    switch (action) {
        case "transfer_owner":
        case "set_admin":
        case "unset_admin": {
            if (actorRole !== "owner") return false;
            if (!isGroupMemberKey(session, targetKey)) return false;
            const targetRole = getGroupRole(session, targetKey);
            if (action === "set_admin") return targetRole === "member";
            if (action === "unset_admin") return targetRole === "admin";
            return true; // transfer_owner: any member/admin target
        }
        case "kick":
        case "mute": {
            if (!isGroupMemberKey(session, targetKey)) return false;
            const targetRole = getGroupRole(session, targetKey);
            if (targetRole === "owner") return false;
            if (actorRole === "admin" && targetRole === "admin") return false;
            if (action === "mute" && isGroupMuted(session, targetKey)) return false;
            return true;
        }
        case "unmute": {
            if (!isGroupMuted(session, targetKey)) return false;
            const targetRole = getGroupRole(session, targetKey);
            if (actorRole === "admin" && targetRole === "admin" && actorKey !== targetKey) return false;
            return true;
        }
        case "invite": {
            // Target must be an existing character not already in the group
            if (targetKey === GROUP_SELF_KEY) return false;
            if ((session.participantIds || []).includes(targetKey)) return false;
            return true;
        }
        default:
            return false;
    }
}

// ── Name resolution ────────────────────────────────────

/** Resolve a display name from AI output to a member key. Returns null if unknown. */
export function getGroupNickname(session: ChatSession, key: string): string {
    return (session.groupNicknames?.[key] || "").trim();
}

export function getGroupTitle(session: ChatSession, key: string): string {
    return (session.groupTitles?.[key] || "").trim();
}

export function getGroupMemberPreferredName(session: ChatSession, key: string, userName: string): string {
    const nick = getGroupNickname(session, key);
    if (nick) return nick;
    return getGroupMemberDisplayName(key, userName);
}

/**
 * Who may edit `targetKey`'s group nickname?
 * Owner can edit anyone; admin can edit self and plain members;
 * plain members can only edit their own nickname.
 */
export function canEditGroupMemberNickname(
    session: ChatSession,
    actorKey: string,
    targetKey: string,
): boolean {
    if (!actorKey || !targetKey || !isGroupMemberKey(session, actorKey)) return false;
    if (actorKey === targetKey) return true;
    const actorRole = getGroupRole(session, actorKey);
    const targetRole = getGroupRole(session, targetKey);
    if (actorRole === "owner") return true;
    if (actorRole === "admin") return targetRole === "member";
    return false;
}

/**
 * Who may edit `targetKey`'s custom group title (头衔)?
 * Owner can set any member's title; admin can set self & plain members' titles;
 * plain members cannot grant or modify titles.
 */
export function canEditGroupMemberTitle(
    session: ChatSession,
    actorKey: string,
    targetKey: string,
): boolean {
    if (!actorKey || !targetKey || !isGroupMemberKey(session, actorKey)) return false;
    const actorRole = getGroupRole(session, actorKey);
    const targetRole = getGroupRole(session, targetKey);
    if (actorRole === "owner") return true;
    if (actorRole === "admin") return targetKey === actorKey || targetRole === "member";
    return false;
}

export function setGroupMemberProfile(
    session: ChatSession,
    key: string,
    profile: { nickname?: string; title?: string },
): Partial<ChatSession> {
    const updates: Partial<ChatSession> = {};
    if (profile.nickname !== undefined) {
        const next = { ...(session.groupNicknames || {}) };
        const clean = profile.nickname.trim().slice(0, 24);
        if (clean) next[key] = clean;
        else delete next[key];
        updates.groupNicknames = next;
    }
    if (profile.title !== undefined) {
        const next = { ...(session.groupTitles || {}) };
        const clean = profile.title.trim().slice(0, 16);
        if (clean) next[key] = clean;
        else delete next[key];
        updates.groupTitles = next;
    }
    const sessions = loadChatSessions();
    const idx = sessions.findIndex(s => s.id === session.id);
    if (idx !== -1) {
        sessions[idx] = { ...sessions[idx], ...updates };
        saveChatSessions(sessions);
    }
    Object.assign(session, updates);
    return updates;
}

export type GroupCoupGame = "dice" | "rps";
export type GroupCoupRpsChoice = "rock" | "paper" | "scissors";
export type GroupCoupResult = {
    game: GroupCoupGame;
    won: boolean;
    draw: boolean;
    challengerDetail: string;
    defenderDetail: string;
    swappedRole?: "owner" | "admin";
    winTitle: string;
    loseTitle: string;
    noticeText: string;
};

const RPS_LABEL: Record<GroupCoupRpsChoice, string> = {
    rock: "石头",
    paper: "布",
    scissors: "剪刀",
};

export function resolveGroupCoupDuel(
    session: ChatSession,
    challengerKey: string,
    defenderKey: string,
    game: GroupCoupGame,
    userName: string,
    rpsChoice?: GroupCoupRpsChoice,
): GroupCoupResult {
    const winTitle = (session.groupCoupWinTitle || "").trim() || "新任掌权者";
    const loseTitle = (session.groupCoupLoseTitle || "").trim() || "手下败将";
    const challengerName = getGroupMemberPreferredName(session, challengerKey, userName);
    const defenderName = getGroupMemberPreferredName(session, defenderKey, userName);

    let won = false;
    let draw = false;
    let challengerDetail = "";
    let defenderDetail = "";
    if (game === "dice") {
        const cRoll = Math.floor(Math.random() * 6) + 1;
        const dRoll = Math.floor(Math.random() * 6) + 1;
        challengerDetail = `🎲 ${cRoll} 点`;
        defenderDetail = `🎲 ${dRoll} 点`;
        draw = cRoll === dRoll;
        won = cRoll > dRoll;
    } else {
        const choices: GroupCoupRpsChoice[] = ["rock", "paper", "scissors"];
        const cPick = rpsChoice && choices.includes(rpsChoice) ? rpsChoice : choices[Math.floor(Math.random() * 3)];
        const dPick = choices[Math.floor(Math.random() * 3)];
        challengerDetail = RPS_LABEL[cPick];
        defenderDetail = RPS_LABEL[dPick];
        if (cPick === dPick) {
            draw = true;
        } else {
            won = (cPick === "rock" && dPick === "scissors")
                || (cPick === "scissors" && dPick === "paper")
                || (cPick === "paper" && dPick === "rock");
        }
    }

    if (draw) {
        return {
            game,
            won: false,
            draw: true,
            challengerDetail,
            defenderDetail,
            winTitle,
            loseTitle,
            noticeText: `【谋权篡位】${challengerName}挑战${defenderName}（${challengerDetail} vs ${defenderDetail}），打成平手，职位不变！`,
        };
    }

    const updates: Partial<ChatSession> = {};
    const nextTitles = { ...(session.groupTitles || {}) };
    let swappedRole: "owner" | "admin" | undefined;

    if (won) {
        const defRole = getGroupRole(session, defenderKey);
        const chalRole = getGroupRole(session, challengerKey);
        const nextAdmins = new Set((session.groupAdminIds || []).filter(id => id !== challengerKey && id !== defenderKey));
        if (defRole === "owner") {
            updates.groupOwnerId = challengerKey;
            if (chalRole === "admin") nextAdmins.add(defenderKey);
            swappedRole = "owner";
        } else if (defRole === "admin") {
            nextAdmins.add(challengerKey);
            if (chalRole === "owner") updates.groupOwnerId = defenderKey;
            swappedRole = "admin";
        }
        updates.groupAdminIds = [...nextAdmins];
        nextTitles[challengerKey] = winTitle;
        nextTitles[defenderKey] = loseTitle;
    } else {
        nextTitles[challengerKey] = loseTitle;
    }
    updates.groupTitles = nextTitles;

    const sessions = loadChatSessions();
    const idx = sessions.findIndex(s => s.id === session.id);
    if (idx !== -1) {
        sessions[idx] = { ...sessions[idx], ...updates };
        saveChatSessions(sessions);
    }
    Object.assign(session, updates);

    const gameLabel = game === "dice" ? "骰子比大小" : "石头剪刀布";
    const noticeText = won
        ? `【谋权篡位】${challengerName}在${gameLabel}中击败了${defenderName}（${challengerDetail} vs ${defenderDetail}）！${swappedRole === "owner" ? "双方互换群主职位" : "双方互换管理员职位"}，${challengerName}获得头衔「${winTitle}」，${defenderName}挂上「${loseTitle}」。`
        : `【谋权篡位】${challengerName}挑战${defenderName}（${gameLabel}：${challengerDetail} vs ${defenderDetail}）惨遭反杀，自动挂上头衔「${loseTitle}」！`;

    return { game, won, draw: false, challengerDetail, defenderDetail, swappedRole, winTitle, loseTitle, noticeText };
}

export function resolveGroupMemberKeyByName(
    session: ChatSession,
    name: string,
    userName: string,
    options?: { includeOutsiders?: boolean },
): string | null {
    const trimmed = name.trim();
    if (!trimmed) return null;
    const selfNick = getGroupNickname(session, GROUP_SELF_KEY);
    if (trimmed === userName || trimmed === "你" || (selfNick && trimmed === selfNick)) return GROUP_SELF_KEY;
    const chars = loadCharacters();
    const inGroup = (session.participantIds || [])
        .map(id => chars.find(c => c.id === id))
        .find(c => c && (c.name === trimmed || getGroupNickname(session, c.id) === trimmed));
    if (inGroup) return inGroup.id;
    if (options?.includeOutsiders) {
        const outsider = chars.find(c => c.name === trimmed);
        if (outsider) return outsider.id;
    }
    return null;
}

export function getGroupMemberDisplayName(key: string, userName: string): string {
    if (key === GROUP_SELF_KEY) return userName;
    const char = loadCharacters().find(c => c.id === key);
    return char?.name || "未知";
}

// ── Notice text (third person; the UI converts the user's name to 你) ──

export function buildGroupAdminNoticeText(
    action: GroupAdminAction,
    actorName: string,
    targetName: string,
    muteMinutes?: number,
): string {
    switch (action) {
        case "transfer_owner":
            if (actorName === targetName) return `${actorName}收回了群主身份`;
            return `${actorName}将群主转让给了${targetName}`;
        case "set_admin": return `${actorName}将${targetName}设为了管理员`;
        case "unset_admin": return `${actorName}取消了${targetName}的管理员`;
        case "kick": return `${actorName}将${targetName}移出了群聊`;
        case "invite": return `${actorName}邀请${targetName}加入了群聊`;
        case "mute": return `${actorName}将${targetName}禁言${formatMuteDurationLabel(muteMinutes || 10)}`;
        case "unmute": return `${actorName}解除了${targetName}的禁言`;
    }
}

/**
 * Canonical protocol tag for prompt history — same bracket format the AI is
 * taught to output, so user actions and AI actions read identically in context
 * (mirrors how [A领取了B的红包] / call tags replay through history).
 */
export function buildGroupAdminBracketText(
    action: GroupAdminAction,
    actorName: string,
    targetName: string,
    muteMinutes?: number,
): string {
    switch (action) {
        case "transfer_owner":
            // 上帝按钮收回群主：非协议动作，写成事实陈述即可
            if (actorName === targetName) return `[${actorName}收回了群主身份]`;
            return `[${actorName}将群主转让给了${targetName}]`;
        case "set_admin": return `[${actorName}将${targetName}设为了管理员]`;
        case "unset_admin": return `[${actorName}取消了${targetName}的管理员]`;
        case "kick": return `[${actorName}将${targetName}移出了群聊]`;
        case "invite": return `[${actorName}邀请${targetName}加入了群聊]`;
        case "mute": return `[${actorName}禁言了${targetName}:${formatMuteDurationLabel(muteMinutes || 10)}]`;
        case "unmute": return `[${actorName}解除了${targetName}的禁言]`;
    }
}

// ── Action application ─────────────────────────────────

/**
 * Apply a permitted admin action to the persisted session.
 * Does NOT check permission — call canGroupAdminAct first.
 * Returns the updated fields (also merged into the passed session object).
 */
export function applyGroupAdminAction(
    session: ChatSession,
    action: GroupAdminAction,
    actorKey: string,
    targetKey: string,
    muteMinutes?: number,
): Partial<ChatSession> {
    const updates: Partial<ChatSession> = {};
    switch (action) {
        case "transfer_owner": {
            updates.groupOwnerId = targetKey;
            // New owner leaves the admin list; ex-owner becomes a plain member
            updates.groupAdminIds = (session.groupAdminIds || []).filter(id => id !== targetKey);
            break;
        }
        case "set_admin": {
            const admins = new Set(session.groupAdminIds || []);
            admins.add(targetKey);
            updates.groupAdminIds = [...admins];
            break;
        }
        case "unset_admin": {
            updates.groupAdminIds = (session.groupAdminIds || []).filter(id => id !== targetKey);
            break;
        }
        case "kick": {
            if (targetKey !== GROUP_SELF_KEY) {
                updates.participantIds = (session.participantIds || []).filter(id => id !== targetKey);
            }
            updates.groupAdminIds = (session.groupAdminIds || []).filter(id => id !== targetKey);
            if (session.groupMutes?.[targetKey]) {
                const mutes = { ...session.groupMutes };
                delete mutes[targetKey];
                updates.groupMutes = mutes;
            }
            break;
        }
        case "invite": {
            const ids = session.participantIds || [];
            if (!ids.includes(targetKey)) updates.participantIds = [...ids, targetKey];
            break;
        }
        case "mute": {
            const until = new Date(Date.now() + (muteMinutes || 10) * 60000).toISOString();
            updates.groupMutes = { ...(session.groupMutes || {}), [targetKey]: until };
            break;
        }
        case "unmute": {
            const mutes = { ...(session.groupMutes || {}) };
            delete mutes[targetKey];
            updates.groupMutes = mutes;
            break;
        }
    }

    const sessions = loadChatSessions();
    const idx = sessions.findIndex(s => s.id === session.id);
    if (idx !== -1) {
        sessions[idx] = { ...sessions[idx], ...updates };
        saveChatSessions(sessions);
    }
    Object.assign(session, updates);
    return updates;
}

/** Drop expired mute entries from storage (passive expiry). */
export function pruneExpiredGroupMutes(session: ChatSession): void {
    const mutes = session.groupMutes;
    if (!mutes) return;
    const now = Date.now();
    const active: Record<string, string> = {};
    let changed = false;
    for (const [key, until] of Object.entries(mutes)) {
        const ms = new Date(until).getTime() - now;
        if (Number.isFinite(ms) && ms > 0) active[key] = until;
        else changed = true;
    }
    if (!changed) return;
    const sessions = loadChatSessions();
    const idx = sessions.findIndex(s => s.id === session.id);
    if (idx !== -1) {
        sessions[idx] = { ...sessions[idx], groupMutes: active };
        saveChatSessions(sessions);
    }
    session.groupMutes = active;
}

// ── {{groupRoster}} macro ──────────────────────────────

/**
 * Build the roster block injected via the {{groupRoster}} preset macro.
 * Pure data: who owns the group, who administrates, who is muted.
 */
export function buildGroupRosterMacro(
    session: ChatSession,
    memberNames: { id: string; name: string }[],
    userName: string,
): string {
    pruneExpiredGroupMutes(session);
    const nameOf = (key: string): string => {
        const raw = key === GROUP_SELF_KEY ? `${userName}（用户本人）` : (memberNames.find(m => m.id === key)?.name || "未知");
        const nick = getGroupNickname(session, key);
        const title = getGroupTitle(session, key);
        const withNick = nick ? `${nick}（原名：${raw}）` : raw;
        return title ? `${withNick}〔头衔：${title}〕` : withNick;
    };
    const ownerKey = getGroupOwnerKey(session);
    const adminKeys = (session.groupAdminIds || []).filter(key => key !== ownerKey && isGroupMemberKey(session, key));
    const allKeys: string[] = [
        ...(session.isSpectator ? [] : [GROUP_SELF_KEY]),
        ...memberNames.map(m => m.id),
    ];
    const plainKeys = allKeys.filter(key => key !== ownerKey && !adminKeys.includes(key));

    const lines: string[] = ["<group_roster>"];
    lines.push(`群主：${nameOf(ownerKey)}`);
    if (adminKeys.length > 0) lines.push(`管理员：${adminKeys.map(nameOf).join("、")}`);
    if (plainKeys.length > 0) lines.push(`普通成员：${plainKeys.map(nameOf).join("、")}`);
    const mutedEntries = Object.keys(session.groupMutes || {})
        .filter(key => isGroupMemberKey(session, key))
        .map(key => {
            const ms = getGroupMuteRemainingMs(session, key);
            return ms > 0 ? `${nameOf(key)}（剩余${formatMuteRemainingLabel(ms)}）` : "";
        })
        .filter(Boolean);
    if (mutedEntries.length > 0) {
        lines.push(`禁言中：${mutedEntries.join("、")}（被禁言者在解除前不得发出任何群消息，线下场景不受影响）`);
    }
    if (session.groupCoupEnabled) {
        const winTitle = (session.groupCoupWinTitle || "").trim() || "新任掌权者";
        const loseTitle = (session.groupCoupLoseTitle || "").trim() || "手下败将";
        lines.push(`本群已开启「谋权篡位」小玩法：成员间可向群主/管理员发起骰子或石头剪刀布挑战；胜者获得「${winTitle}」并接管职位，败者挂上「${loseTitle}」。遇到谋权篡位系统通知时，请群友自然围观调侃。若用户当前是群主/管理员，你也可以在合适气氛下起哄或表示想发起造反（在发言中写 [发起造反] 即可触发用户的应战卡）。`);
    }
    lines.push("</group_roster>");
    return lines.join("\n");
}
