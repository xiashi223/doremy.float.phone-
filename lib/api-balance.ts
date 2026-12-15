import { determineBaseUrl } from "./api-helpers";
import { kvGet, kvSet, registerKvMigration } from "./kv-db";
import type { ApiConfig } from "./settings-types";

const API_BALANCE_CACHE_KEY = "ai_phone_api_balance_cache_v1";
registerKvMigration(API_BALANCE_CACHE_KEY);

export type ApiBalanceResult = {
    ok: boolean;
    /** 简短展示，如 "$12.34" / "¥25.60" / "无限额度" */
    shortText: string;
    /** 完整详情说明 */
    detail: string;
    currency?: "USD" | "CNY" | string;
    remaining?: number;
    used?: number;
    total?: number;
    checkedAt: number;
    error?: string;
};

type BalanceCacheMap = Record<string, ApiBalanceResult>;

function loadBalanceCacheMap(): BalanceCacheMap {
    if (typeof window === "undefined") return {};
    try {
        const raw = kvGet(API_BALANCE_CACHE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === "object" ? (parsed as BalanceCacheMap) : {};
    } catch {
        return {};
    }
}

export function loadAllCachedApiBalances(): BalanceCacheMap {
    return loadBalanceCacheMap();
}

export function saveCachedApiBalance(configId: string, result: ApiBalanceResult): void {
    if (typeof window === "undefined") return;
    const map = loadBalanceCacheMap();
    map[configId] = result;
    kvSet(API_BALANCE_CACHE_KEY, JSON.stringify(map));
}

export function removeCachedApiBalance(configId: string): void {
    if (typeof window === "undefined") return;
    const map = loadBalanceCacheMap();
    if (!(configId in map)) return;
    delete map[configId];
    kvSet(API_BALANCE_CACHE_KEY, JSON.stringify(map));
}

function currencySymbol(currency?: string): string {
    if (!currency) return "$";
    const upper = currency.toUpperCase();
    if (upper === "CNY" || upper === "RMB" || upper === "¥") return "¥";
    if (upper === "USD" || upper === "$") return "$";
    return `${upper} `;
}

function formatAmount(value: number, currency = "USD"): string {
    const sym = currencySymbol(currency);
    const abs = Math.abs(value);
    const digits = abs >= 100 ? 2 : abs >= 1 ? 2 : 4;
    return `${value < 0 ? "-" : ""}${sym}${abs.toFixed(digits)}`;
}

function normalizeOriginBase(baseUrl: string): { origin: string; v1Base: string } {
    const clean = baseUrl
        .trim()
        .replace(/\/+$/, "")
        .replace(/\/(chat\/completions|completions|embeddings|messages|models)$/i, "");
    let origin = clean;
    try {
        const u = new URL(clean);
        origin = u.origin;
    } catch {
        origin = clean.replace(/\/v\d+(beta)?$/i, "");
    }
    const v1Base = /\/v\d+(beta)?$/i.test(clean) ? clean : `${clean}/v1`;
    return { origin, v1Base };
}

async function fetchJsonWithProxyFallback(url: string, headers: Record<string, string>): Promise<{ ok: boolean; status: number; data: unknown }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
        const res = await fetch(url, { method: "GET", headers, signal: controller.signal });
        clearTimeout(timer);
        const text = await res.text();
        let data: unknown = null;
        try {
            data = JSON.parse(text);
        } catch {
            data = text;
        }
        return { ok: res.ok, status: res.status, data };
    } catch {
        clearTimeout(timer);
        // CORS 或直连失败时回退站内 /api/tool-proxy
        try {
            const proxyRes = await fetch("/api/tool-proxy", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ url, method: "GET", headers, timeoutMs: 12_000 }),
            });
            const text = await proxyRes.text();
            let data: unknown = null;
            try {
                data = JSON.parse(text);
            } catch {
                data = text;
            }
            return { ok: proxyRes.ok, status: proxyRes.status, data };
        } catch (proxyErr) {
            return {
                ok: false,
                status: 0,
                data: { error: proxyErr instanceof Error ? proxyErr.message : "网络请求失败" },
            };
        }
    }
}

function toFiniteNumber(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
        const n = Number(value.trim());
        if (Number.isFinite(n)) return n;
    }
    return null;
}

function formatDateIso(date: Date): string {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
}

/**
 * 查询 API 余额：
 * 兼容 DeepSeek、OpenRouter、SiliconFlow、Moonshot、OneAPI/NewAPI 及常见 OpenAI 兼容中转站。
 */
export async function queryApiBalance(config: ApiConfig): Promise<ApiBalanceResult> {
    const checkedAt = Date.now();
    const baseUrl = determineBaseUrl(config);
    if (!baseUrl) {
        return { ok: false, shortText: "无地址", detail: "请先填写 Base URL", checkedAt, error: "缺少 Base URL" };
    }
    if (!config.apiKey?.trim()) {
        return { ok: false, shortText: "无 Key", detail: "请先填写 API Key", checkedAt, error: "缺少 API Key" };
    }
    if (config.provider === "Google" && !config.baseUrl) {
        return { ok: false, shortText: "不支持", detail: "Google 官方 Gemini API 不提供 Key 余额查询接口", checkedAt, error: "官方不支持" };
    }
    if (config.provider === "Anthropic" && !config.baseUrl) {
        return { ok: false, shortText: "不支持", detail: "Anthropic 官方 API Key 不支持直接查余额，请在官网控制台查看", checkedAt, error: "官方不支持" };
    }

    const { origin, v1Base } = normalizeOriginBase(baseUrl);
    const lowerBase = baseUrl.toLowerCase();
    const authHeaders: Record<string, string> = {
        Authorization: `Bearer ${config.apiKey.trim()}`,
        Accept: "application/json",
    };

    // 1. DeepSeek 官方
    if (config.provider === "DeepSeek" || lowerBase.includes("api.deepseek.com")) {
        const res = await fetchJsonWithProxyFallback(`${origin}/user/balance`, authHeaders);
        if (res.ok && res.data && typeof res.data === "object") {
            const payload = res.data as {
                is_available?: boolean;
                balance_infos?: Array<{ currency?: string; total_balance?: string; granted_balance?: string; topped_up_balance?: string }>;
            };
            const infos = Array.isArray(payload.balance_infos) ? payload.balance_infos : [];
            const primary = infos.find((i) => toFiniteNumber(i.total_balance) !== null) ?? infos[0];
            const totalNum = primary ? toFiniteNumber(primary.total_balance) : null;
            if (totalNum !== null) {
                const cur = primary?.currency || "CNY";
                const granted = toFiniteNumber(primary?.granted_balance);
                const topped = toFiniteNumber(primary?.topped_up_balance);
                const extra = [topped !== null ? `充值 ${formatAmount(topped, cur)}` : "", granted !== null && granted > 0 ? `赠金 ${formatAmount(granted, cur)}` : ""].filter(Boolean).join(" / ");
                const result: ApiBalanceResult = {
                    ok: true,
                    shortText: formatAmount(totalNum, cur),
                    detail: `DeepSeek 可用余额 ${formatAmount(totalNum, cur)}${extra ? `（${extra}）` : ""}`,
                    currency: cur,
                    remaining: totalNum,
                    checkedAt,
                };
                saveCachedApiBalance(config.id, result);
                return result;
            }
        }
    }

    // 2. OpenRouter
    if (config.provider === "OpenRouter" || lowerBase.includes("openrouter.ai")) {
        const creditsRes = await fetchJsonWithProxyFallback("https://openrouter.ai/api/v1/credits", authHeaders);
        if (creditsRes.ok && creditsRes.data && typeof creditsRes.data === "object") {
            const data = (creditsRes.data as { data?: { total_credits?: unknown; total_usage?: unknown } }).data;
            const total = toFiniteNumber(data?.total_credits);
            const used = toFiniteNumber(data?.total_usage) ?? 0;
            if (total !== null) {
                const remaining = Math.max(0, total - used);
                const result: ApiBalanceResult = {
                    ok: true,
                    shortText: formatAmount(remaining, "USD"),
                    detail: `OpenRouter 剩余 ${formatAmount(remaining, "USD")}（已用 ${formatAmount(used, "USD")} / 总额 ${formatAmount(total, "USD")}）`,
                    currency: "USD",
                    remaining,
                    used,
                    total,
                    checkedAt,
                };
                saveCachedApiBalance(config.id, result);
                return result;
            }
        }
        const keyRes = await fetchJsonWithProxyFallback("https://openrouter.ai/api/v1/auth/key", authHeaders);
        if (keyRes.ok && keyRes.data && typeof keyRes.data === "object") {
            const data = (keyRes.data as { data?: { limit?: unknown; limit_remaining?: unknown; usage?: unknown } }).data;
            const rem = toFiniteNumber(data?.limit_remaining);
            const used = toFiniteNumber(data?.usage) ?? 0;
            const total = toFiniteNumber(data?.limit);
            if (rem !== null) {
                const result: ApiBalanceResult = {
                    ok: true,
                    shortText: formatAmount(rem, "USD"),
                    detail: `OpenRouter Key 剩余 ${formatAmount(rem, "USD")}（已用 ${formatAmount(used, "USD")}${total !== null ? ` / 上限 ${formatAmount(total, "USD")}` : ""}）`,
                    currency: "USD",
                    remaining: rem,
                    used,
                    total: total ?? undefined,
                    checkedAt,
                };
                saveCachedApiBalance(config.id, result);
                return result;
            }
        }
    }

    // 3. SiliconFlow
    if (config.provider === "SiliconFlow" || lowerBase.includes("siliconflow")) {
        const res = await fetchJsonWithProxyFallback(`${v1Base}/user/info`, authHeaders);
        if (res.ok && res.data && typeof res.data === "object") {
            const data = (res.data as { data?: { totalBalance?: unknown; balance?: unknown; chargeBalance?: unknown } }).data;
            const total = toFiniteNumber(data?.totalBalance ?? data?.balance);
            if (total !== null) {
                const charge = toFiniteNumber(data?.chargeBalance);
                const result: ApiBalanceResult = {
                    ok: true,
                    shortText: formatAmount(total, "CNY"),
                    detail: `SiliconFlow 可用余额 ${formatAmount(total, "CNY")}${charge !== null ? `（充值余额 ${formatAmount(charge, "CNY")}）` : ""}`,
                    currency: "CNY",
                    remaining: total,
                    checkedAt,
                };
                saveCachedApiBalance(config.id, result);
                return result;
            }
        }
    }

    // 4. Moonshot (Kimi)
    if (config.provider === "Moonshot" || lowerBase.includes("moonshot.cn")) {
        const res = await fetchJsonWithProxyFallback(`${v1Base}/users/me/balance`, authHeaders);
        if (res.ok && res.data && typeof res.data === "object") {
            const data = (res.data as { data?: { available_balance?: unknown; cash_balance?: unknown; voucher_balance?: unknown } }).data;
            const avail = toFiniteNumber(data?.available_balance);
            if (avail !== null) {
                const result: ApiBalanceResult = {
                    ok: true,
                    shortText: formatAmount(avail, "CNY"),
                    detail: `Moonshot 可用余额 ${formatAmount(avail, "CNY")}`,
                    currency: "CNY",
                    remaining: avail,
                    checkedAt,
                };
                saveCachedApiBalance(config.id, result);
                return result;
            }
        }
    }

    // 5. 通用 OneAPI / NewAPI / OpenAI 兼容中转站账单接口
    const subCandidates = Array.from(new Set([
        `${v1Base}/dashboard/billing/subscription`,
        `${origin}/v1/dashboard/billing/subscription`,
        `${origin}/dashboard/billing/subscription`,
    ]));
    for (const subUrl of subCandidates) {
        const subRes = await fetchJsonWithProxyFallback(subUrl, authHeaders);
        if (!subRes.ok || !subRes.data || typeof subRes.data !== "object") continue;
        const sub = subRes.data as { hard_limit_usd?: unknown; system_hard_limit_usd?: unknown; access_until?: unknown };
        const total = toFiniteNumber(sub.hard_limit_usd ?? sub.system_hard_limit_usd);
        if (total === null) continue;

        // 超大额度常见于无限额度令牌（如 OneAPI >= 100000000）
        if (total >= 100_000_000) {
            const result: ApiBalanceResult = {
                ok: true,
                shortText: "无限额度",
                detail: "当前令牌为无限额度（或按账户总余额计费）",
                currency: "USD",
                checkedAt,
            };
            saveCachedApiBalance(config.id, result);
            return result;
        }

        const now = new Date();
        const start = new Date(now.getTime() - 99 * 24 * 60 * 60 * 1000);
        const end = new Date(now.getTime() + 24 * 60 * 60 * 1000);
        const usageUrl = subUrl.replace(/\/subscription$/i, `/usage?start_date=${formatDateIso(start)}&end_date=${formatDateIso(end)}`);
        const usageRes = await fetchJsonWithProxyFallback(usageUrl, authHeaders);
        let used: number | undefined;
        if (usageRes.ok && usageRes.data && typeof usageRes.data === "object") {
            const totalUsageCents = toFiniteNumber((usageRes.data as { total_usage?: unknown }).total_usage);
            if (totalUsageCents !== null) {
                used = totalUsageCents / 100;
            }
        }
        const remaining = used !== undefined ? Math.max(0, total - used) : total;
        const result: ApiBalanceResult = {
            ok: true,
            shortText: formatAmount(remaining, "USD"),
            detail: used !== undefined
                ? `剩余 ${formatAmount(remaining, "USD")}（已用 ${formatAmount(used, "USD")} / 总额 ${formatAmount(total, "USD")}）`
                : `令牌总额 ${formatAmount(total, "USD")}（未返回已用明细）`,
            currency: "USD",
            remaining,
            used,
            total,
            checkedAt,
        };
        saveCachedApiBalance(config.id, result);
        return result;
    }

    // 6. 兜底 credit_grants
    const grantUrl = `${v1Base}/dashboard/billing/credit_grants`;
    const grantRes = await fetchJsonWithProxyFallback(grantUrl, authHeaders);
    if (grantRes.ok && grantRes.data && typeof grantRes.data === "object") {
        const g = grantRes.data as { total_available?: unknown; total_granted?: unknown; total_used?: unknown };
        const avail = toFiniteNumber(g.total_available);
        const total = toFiniteNumber(g.total_granted);
        const used = toFiniteNumber(g.total_used);
        if (avail !== null || total !== null) {
            const rem = avail ?? Math.max(0, (total ?? 0) - (used ?? 0));
            const result: ApiBalanceResult = {
                ok: true,
                shortText: formatAmount(rem, "USD"),
                detail: `剩余 ${formatAmount(rem, "USD")}${used !== null ? `（已用 ${formatAmount(used, "USD")}` : ""}${total !== null ? ` / 总额 ${formatAmount(total, "USD")}` : ""}${used !== null ? "）" : ""}`,
                currency: "USD",
                remaining: rem,
                used: used ?? undefined,
                total: total ?? undefined,
                checkedAt,
            };
            saveCachedApiBalance(config.id, result);
            return result;
        }
    }

    return {
        ok: false,
        shortText: "不支持",
        detail: "该服务商或中转站未开放标准余额查询接口（或 Key 无账单查询权限）",
        checkedAt,
        error: "不支持余额查询",
    };
}
