import { kvGet, kvSet, registerKvMigration } from "./kv-db";

const VOICE_TAP_TO_TEXT_KEY = "ai_phone_voice_tap_to_text_v1";
export const VOICE_TAP_TO_TEXT_CHANGED_EVENT = "ai-phone-voice-tap-to-text-changed";
registerKvMigration(VOICE_TAP_TO_TEXT_KEY);

/** 是否开启「语音条单击转文字、长按菜单才播放」（默认 false，保持单击直接播放） */
export function loadVoiceTapToText(): boolean {
    if (typeof window === "undefined") return false;
    return kvGet(VOICE_TAP_TO_TEXT_KEY) === "1";
}

export function saveVoiceTapToText(enabled: boolean): void {
    if (typeof window === "undefined") return;
    kvSet(VOICE_TAP_TO_TEXT_KEY, enabled ? "1" : "0");
    window.dispatchEvent(new CustomEvent(VOICE_TAP_TO_TEXT_CHANGED_EVENT, { detail: { enabled } }));
}
