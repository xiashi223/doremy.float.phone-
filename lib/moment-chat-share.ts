import { formatMomentShareForPrompt, type MomentShareSnapshot } from "./chat-share";
import { createOrGetSession, loadChatContacts, loadChatSessions, pushChatMessage, resolveSessionCharacterId } from "./chat-storage";
import { loadCharacters } from "./character-storage";
import { loadMomentPosts } from "./moments-storage";
import { resolveUserIdentity } from "./settings-storage";

export function loadMomentShareContacts() {
    const contacts = new Map(loadChatContacts().map(contact => [contact.characterId, contact]));
    const sessions = new Map(
        loadChatSessions()
            .filter(session => !session.isGroup)
            .map(session => [resolveSessionCharacterId(session) || session.contactId, session]),
    );
    return loadCharacters()
        .filter(character => contacts.has(character.id))
        .map(character => ({
            id: character.id,
            name: sessions.get(character.id)?.alias || contacts.get(character.id)?.nickname || character.name,
            originalName: character.name,
            avatar: character.avatar || undefined,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
}

export function shareMomentToPrivateChat(postId: string, recipientId: string) {
    const recipient = loadMomentShareContacts().find(contact => contact.id === recipientId);
    if (!recipient) throw new Error("此联系人已不可用，请重新选择");
    const post = loadMomentPosts().find(item => item.id === postId);
    if (!post) throw new Error("这条朋友圈已删除");

    const authorName = post.authorType === "character"
        ? loadCharacters().find(character => character.id === post.authorId)?.name || "角色"
        : resolveUserIdentity()?.name || "用户";
    const snapshot: MomentShareSnapshot = {
        authorName,
        body: post.content,
        createdAt: post.createdAt,
        location: post.location,
        photoDescription: post.photoDescription,
    };
    const session = createOrGetSession(recipient.id);
    if (session.isGroup) throw new Error("请选择一个私聊联系人");
    pushChatMessage({
        sessionId: session.id,
        role: "user",
        content: formatMomentShareForPrompt(snapshot, Boolean(post.photoUrl)),
        mediaType: "moment_share",
        mediaUrl: post.photoUrl,
        mediaData: { momentShare: snapshot },
    });
    window.dispatchEvent(new CustomEvent("chat-messages-updated", { detail: { sessionId: session.id } }));
    return recipient.name;
}
