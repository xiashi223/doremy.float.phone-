import { kvGet, kvSet, kvSetAsync, registerKvMigration } from "./kv-db";
import { loadCharacters } from "./character-storage";
import type { MomentPost } from "./moments-types";

const KEY = "ai_phone_character_moments_profiles_v1";
const EVENTS_KEY = "ai_phone_character_moments_events_v1";
registerKvMigration(KEY);
registerKvMigration(EVENTS_KEY);

export const CHARACTER_MOMENTS_PROFILE_UPDATED = "character-moments-profile-updated";
export type CharacterMomentsProfile = { coverAssetId?: string; signature?: string };

export type CharacterMomentsProfileEvent = {
    id: string;
    characterId: string;
    sourceDetail: "moments_cover" | "moments_signature";
    timestamp: string;
    content: string;
    author: string;
    actionText: string;
    photoUrl?: string;
    photoDescription?: string;
};

function loadProfiles(): Record<string, CharacterMomentsProfile> {
    try {
        const value = JSON.parse(kvGet(KEY) || "{}");
        return value && typeof value === "object" && !Array.isArray(value) ? value : {};
    } catch { return {}; }
}

function loadProfileEvents(): CharacterMomentsProfileEvent[] {
    try {
        const value = JSON.parse(kvGet(EVENTS_KEY) || "[]");
        return Array.isArray(value) ? value : [];
    } catch { return []; }
}

function appendProfileEvent(event: CharacterMomentsProfileEvent): void {
    const events = loadProfileEvents();
    if (events.some(item => item.id === event.id)) return;
    const next = [...events, event].slice(-400);
    kvSet(EVENTS_KEY, JSON.stringify(next));
}

export function loadCharacterMomentsProfileEvents(characterId: string, afterTimestamp?: string): CharacterMomentsProfileEvent[] {
    return loadProfileEvents().filter(item => {
        if (item.characterId !== characterId) return false;
        if (afterTimestamp && item.timestamp <= afterTimestamp) return false;
        return true;
    });
}

export function loadCharacterMomentsProfile(characterId: string): CharacterMomentsProfile {
    const value = loadProfiles()[characterId];
    return {
        coverAssetId: typeof value?.coverAssetId === "string" ? value.coverAssetId : undefined,
        signature: typeof value?.signature === "string" ? value.signature : undefined,
    };
}

function notifyProfileUpdated(characterId: string): void {
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(CHARACTER_MOMENTS_PROFILE_UPDATED, { detail: { characterId } }));
    }
}

export function saveCharacterMomentsProfile(characterId: string, patch: CharacterMomentsProfile): void {
    if (!characterId) return;
    const profiles = loadProfiles();
    kvSet(KEY, JSON.stringify({ ...profiles, [characterId]: { ...profiles[characterId], ...patch } }));
    notifyProfileUpdated(characterId);
}

function recordCoverMemory(characterId: string, characterName: string, coverAssetId: string, timestamp: string, description?: string): void {
    const id = `moments_cover_${coverAssetId}`;
    const actionText = "更换了朋友圈封面";
    const photoDescription = description?.trim().slice(0, 500) || undefined;
    appendProfileEvent({
        id,
        characterId,
        sourceDetail: "moments_cover",
        timestamp,
        author: characterName,
        actionText,
        content: `[朋友圈] ${characterName}${actionText}${photoDescription ? `：${photoDescription}` : ""}`,
        photoUrl: `asset://${coverAssetId}`,
        photoDescription,
    });
}

export async function saveCharacterMomentsCover(characterId: string, coverAssetId: string, description?: string): Promise<void> {
    if (!characterId) return;
    const profiles = loadProfiles();
    const next = JSON.stringify({ ...profiles, [characterId]: { ...profiles[characterId], coverAssetId } });
    try {
        await kvSetAsync(KEY, next);
    } catch (error) {
        const latest = loadProfiles();
        if (latest[characterId]?.coverAssetId === coverAssetId) {
            const restored = { ...latest[characterId], coverAssetId: profiles[characterId]?.coverAssetId };
            latest[characterId] = restored;
            kvSet(KEY, JSON.stringify(latest));
        }
        throw error;
    }
    const characterName = loadCharacters().find(character => character.id === characterId)?.name || "角色";
    recordCoverMemory(characterId, characterName, coverAssetId, new Date().toISOString(), description);
    notifyProfileUpdated(characterId);
}

export function saveCharacterMomentsSignature(characterId: string, characterName: string, value: string): void {
    const signature = value.trim();
    if (signature === (loadCharacterMomentsProfile(characterId).signature ?? "")) return;
    saveCharacterMomentsProfile(characterId, { signature });
    if (!signature) return;
    const actionText = `更新了个性签名：“${signature}”`;
    appendProfileEvent({
        id: `moments_signature_${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}_${Math.random().toString(36).slice(2)}`}`,
        characterId,
        sourceDetail: "moments_signature",
        timestamp: new Date().toISOString(),
        author: characterName,
        actionText,
        content: `[朋友圈] ${characterName}${actionText}`,
    });
}

export function getCharacterMomentPosts(posts: MomentPost[], characterId: string): MomentPost[] {
    return posts
        .filter(post => post.authorType === "character" && post.authorId === characterId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
