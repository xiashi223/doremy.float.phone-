import { kvGet, kvSet } from "./kv-db";
import { DEFAULT_CHECKPHONE_BILINGUAL_PROMPT } from "./bilingual-prompt-defaults";
import { isCheckPhoneAppId, type CheckPhoneAppId } from "./checkphone-config";

const CHECKPHONE_SETTINGS_KEY = "checkphone-settings";

export type ReverseCheckPhonePermissionKey =
  | "chat"
  | "notes"
  | "moments"
  | "calendar"
  | "economy"
  | "wallet"
  | "phone_apps"
  | "music"
  | "device"
  | "leave_tail";

export type ReverseCheckPhonePermissions = Record<ReverseCheckPhonePermissionKey, boolean>;

export const REVERSE_CHECKPHONE_PERMISSION_META: Array<{
  key: ReverseCheckPhonePermissionKey;
  label: string;
  desc: string;
}> = [
  { key: "chat", label: "聊天会话", desc: "读取最近会话列表与条数摘要（不含敏感凭证）" },
  { key: "notes", label: "手记 / 日记", desc: "读取近期个人手记或日记标题摘要" },
  { key: "moments", label: "朋友圈动态", desc: "读取近期朋友圈动态条数与内容摘要" },
  { key: "calendar", label: "日程安排", desc: "读取你本周的日历日程概要" },
  { key: "economy", label: "角色账本", desc: "读取当前角色关联账本余额与最近流水概要" },
  { key: "wallet", label: "我的钱包", desc: "仅读取钱包余额与最近收支类别（不含卡号）" },
  { key: "phone_apps", label: "全 APP 快照", desc: "读取角色手机已同步的全部 23 个子应用摘要（相册/浏览器/阅读/小红书等）" },
  { key: "music", label: "音乐曲库", desc: "读取本地音乐曲库数量与最近常听曲目" },
  { key: "device", label: "设备状态", desc: "读取当前时间、在线状态与屏幕视口信息" },
  { key: "leave_tail", label: "留存互动尾巴", desc: "反查后在备忘录/短期记忆留一条可一键还原的反查小尾巴" },
];

export const DEFAULT_REVERSE_CHECKPHONE_PERMISSIONS: ReverseCheckPhonePermissions = {
  chat: false,
  notes: false,
  moments: false,
  calendar: false,
  economy: false,
  wallet: false,
  phone_apps: false,
  music: false,
  device: false,
  leave_tail: false,
};

export type CheckPhoneSettings = {
  bilingualTranslationEnabled: boolean;
  collapseBilingualTranslation: boolean;
  bilingualTranslationPrompt: string;
  /** 按角色自定义启用的查手机子应用列表；未配置时沿用 AI 默认分配 */
  customAppsByCharacter?: Record<string, CheckPhoneAppId[]>;
  /** 查手机替回复开关：允许用户在角色手机的聊天/短信/小红书等界面替角色发送消息 */
  substituteReplyEnabled: boolean;
  /** 替回复/留痕互动是否写入角色短期记忆（关闭则为无痕模式，仍留操作日志） */
  substituteReplyRecordMemory: boolean;
  /** 动态备注开关：允许刷新查手机聊天时根据情绪/事件随机调整对用户的备注（可一键还原） */
  dynamicUserRemarkEnabled: boolean;
  /** 反查手机独立总开关（默认关闭） */
  reverseCheckPhoneEnabled: boolean;
  /** 反查手机时是否要求用户确认（默认开启） */
  reverseCheckPhoneRequireConfirm: boolean;
  /** 允许反查手机的角色 ID 白名单（空数组 = 全部角色可按权限反查） */
  reverseCheckPhoneAllowedCharacterIds: string[];
  /** 反查手机分项独立权限开关（全部默认关闭） */
  reverseCheckPhonePermissions: ReverseCheckPhonePermissions;
};

export const DEFAULT_CHECKPHONE_SETTINGS: CheckPhoneSettings = {
  bilingualTranslationEnabled: true,
  collapseBilingualTranslation: true,
  bilingualTranslationPrompt: DEFAULT_CHECKPHONE_BILINGUAL_PROMPT,
  customAppsByCharacter: {},
  substituteReplyEnabled: true,
  substituteReplyRecordMemory: true,
  dynamicUserRemarkEnabled: false,
  reverseCheckPhoneEnabled: false,
  reverseCheckPhoneRequireConfirm: true,
  reverseCheckPhoneAllowedCharacterIds: [],
  reverseCheckPhonePermissions: { ...DEFAULT_REVERSE_CHECKPHONE_PERMISSIONS },
};

export const CHECKPHONE_SETTINGS_CHANGED_EVENT = "checkphone-settings-changed";

function normalizeReversePermissions(raw: unknown): ReverseCheckPhonePermissions {
  const src = raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Partial<Record<ReverseCheckPhonePermissionKey, unknown>>)
    : {};
  return {
    chat: src.chat === true,
    notes: src.notes === true,
    moments: src.moments === true,
    calendar: src.calendar === true,
    economy: src.economy === true,
    wallet: src.wallet === true,
    phone_apps: src.phone_apps === true,
    music: src.music === true,
    device: src.device === true,
    leave_tail: src.leave_tail === true,
  };
}

export function isReverseCheckPhoneAllowedForCharacter(
  settings: CheckPhoneSettings,
  characterId: string,
): boolean {
  if (!settings.reverseCheckPhoneEnabled) return false;
  const allowList = settings.reverseCheckPhoneAllowedCharacterIds ?? [];
  if (allowList.length === 0) return true;
  return allowList.includes(characterId);
}

export function getEnabledReverseCheckPhonePermissionKeys(
  settings: CheckPhoneSettings,
): ReverseCheckPhonePermissionKey[] {
  const perms = settings.reverseCheckPhonePermissions ?? DEFAULT_REVERSE_CHECKPHONE_PERMISSIONS;
  return REVERSE_CHECKPHONE_PERMISSION_META
    .map((item) => item.key)
    .filter((key) => perms[key] === true);
}

export function loadCheckPhoneSettings(): CheckPhoneSettings {
  try {
    const raw = kvGet(CHECKPHONE_SETTINGS_KEY);
    if (!raw) {
      return {
        ...DEFAULT_CHECKPHONE_SETTINGS,
        reverseCheckPhonePermissions: { ...DEFAULT_REVERSE_CHECKPHONE_PERMISSIONS },
      };
    }
    const parsed = JSON.parse(raw) as Partial<CheckPhoneSettings>;
    const rawCustom = parsed.customAppsByCharacter;
    const customAppsByCharacter: Record<string, CheckPhoneAppId[]> = {};
    if (rawCustom && typeof rawCustom === "object" && !Array.isArray(rawCustom)) {
      for (const [charId, ids] of Object.entries(rawCustom)) {
        if (!Array.isArray(ids)) continue;
        const cleanIds = Array.from(new Set(ids.filter((id): id is CheckPhoneAppId => typeof id === "string" && isCheckPhoneAppId(id))));
        if (cleanIds.length > 0) customAppsByCharacter[charId] = cleanIds;
      }
    }
    const allowList = Array.isArray(parsed.reverseCheckPhoneAllowedCharacterIds)
      ? Array.from(new Set(parsed.reverseCheckPhoneAllowedCharacterIds.filter((id): id is string => typeof id === "string" && id.trim().length > 0)))
      : [];
    return {
      ...DEFAULT_CHECKPHONE_SETTINGS,
      bilingualTranslationEnabled: parsed.bilingualTranslationEnabled !== false,
      collapseBilingualTranslation: parsed.collapseBilingualTranslation !== false,
      bilingualTranslationPrompt:
        typeof parsed.bilingualTranslationPrompt === "string"
          ? parsed.bilingualTranslationPrompt
          : DEFAULT_CHECKPHONE_BILINGUAL_PROMPT,
      customAppsByCharacter,
      substituteReplyEnabled: parsed.substituteReplyEnabled !== false,
      substituteReplyRecordMemory: parsed.substituteReplyRecordMemory !== false,
      dynamicUserRemarkEnabled: parsed.dynamicUserRemarkEnabled === true,
      reverseCheckPhoneEnabled: parsed.reverseCheckPhoneEnabled === true,
      reverseCheckPhoneRequireConfirm: parsed.reverseCheckPhoneRequireConfirm !== false,
      reverseCheckPhoneAllowedCharacterIds: allowList,
      reverseCheckPhonePermissions: normalizeReversePermissions(parsed.reverseCheckPhonePermissions),
    };
  } catch {
    return {
      ...DEFAULT_CHECKPHONE_SETTINGS,
      reverseCheckPhonePermissions: { ...DEFAULT_REVERSE_CHECKPHONE_PERMISSIONS },
    };
  }
}

export function saveCheckPhoneSettings(settings: CheckPhoneSettings): void {
  kvSet(CHECKPHONE_SETTINGS_KEY, JSON.stringify(settings));
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<CheckPhoneSettings>(CHECKPHONE_SETTINGS_CHANGED_EVENT, {
      detail: settings,
    }),
  );
}
