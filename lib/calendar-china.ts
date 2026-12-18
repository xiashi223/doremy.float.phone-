import { getLunarInfoByIso } from "./lunar";

export type ChinaCalendarMark = {
  /** 替代日历格底部农历小字的节日名（无节日则 undefined） */
  label?: string;
  /** 法定放假「休」或调休补班「班」 */
  badge?: "休" | "班";
  /** 无障碍与悬停完整说明 */
  description?: string;
};

const SOLAR_FESTIVALS: Record<string, string> = {
  "01-01": "元旦",
  "02-14": "情人节",
  "03-08": "妇女节",
  "03-12": "植树节",
  "04-01": "愚人节",
  "05-01": "劳动节",
  "05-04": "青年节",
  "06-01": "儿童节",
  "07-01": "建党节",
  "08-01": "建军节",
  "09-10": "教师节",
  "10-01": "国庆节",
  "10-31": "万圣夜",
  "11-11": "双十一",
  "12-21": "冬至",
  "12-22": "冬至",
  "12-24": "平安夜",
  "12-25": "圣诞节",
  "12-31": "跨年夜",
};

const LUNAR_FESTIVALS: Record<string, string> = {
  "正月-初一": "春节",
  "正月-十五": "元宵",
  "二月-初二": "龙抬头",
  "五月-初五": "端午",
  "七月-初七": "七夕",
  "七月-十五": "中元",
  "八月-十五": "中秋",
  "九月-初九": "重阳",
  "腊月-初八": "腊八",
  "腊月-廿三": "小年",
};

/** 国务院办公厅法定节假日放假与调休安排（2024–2026） */
const STATUTORY_SCHEDULE: Record<string, { badge: "休" | "班"; name: string; label?: string }> = {
  // 2024
  "2024-01-01": { badge: "休", name: "元旦", label: "元旦" },
  "2024-02-04": { badge: "班", name: "春节调休补班" },
  "2024-02-10": { badge: "休", name: "春节", label: "春节" },
  "2024-02-11": { badge: "休", name: "春节假期" },
  "2024-02-12": { badge: "休", name: "春节假期" },
  "2024-02-13": { badge: "休", name: "春节假期" },
  "2024-02-14": { badge: "休", name: "春节假期" },
  "2024-02-15": { badge: "休", name: "春节假期" },
  "2024-02-16": { badge: "休", name: "春节假期" },
  "2024-02-17": { badge: "休", name: "春节假期" },
  "2024-02-18": { badge: "班", name: "春节调休补班" },
  "2024-04-04": { badge: "休", name: "清明节", label: "清明" },
  "2024-04-05": { badge: "休", name: "清明假期" },
  "2024-04-06": { badge: "休", name: "清明假期" },
  "2024-04-07": { badge: "班", name: "清明调休补班" },
  "2024-04-28": { badge: "班", name: "劳动节调休补班" },
  "2024-05-01": { badge: "休", name: "劳动节", label: "劳动节" },
  "2024-05-02": { badge: "休", name: "劳动节假期" },
  "2024-05-03": { badge: "休", name: "劳动节假期" },
  "2024-05-04": { badge: "休", name: "劳动节假期" },
  "2024-05-05": { badge: "休", name: "劳动节假期" },
  "2024-05-11": { badge: "班", name: "劳动节调休补班" },
  "2024-06-08": { badge: "休", name: "端午假期" },
  "2024-06-09": { badge: "休", name: "端午假期" },
  "2024-06-10": { badge: "休", name: "端午节", label: "端午" },
  "2024-09-14": { badge: "班", name: "中秋调休补班" },
  "2024-09-15": { badge: "休", name: "中秋假期" },
  "2024-09-16": { badge: "休", name: "中秋假期" },
  "2024-09-17": { badge: "休", name: "中秋节", label: "中秋" },
  "2024-09-29": { badge: "班", name: "国庆调休补班" },
  "2024-10-01": { badge: "休", name: "国庆节", label: "国庆" },
  "2024-10-02": { badge: "休", name: "国庆假期" },
  "2024-10-03": { badge: "休", name: "国庆假期" },
  "2024-10-04": { badge: "休", name: "国庆假期" },
  "2024-10-05": { badge: "休", name: "国庆假期" },
  "2024-10-06": { badge: "休", name: "国庆假期" },
  "2024-10-07": { badge: "休", name: "国庆假期" },
  "2024-10-12": { badge: "班", name: "国庆调休补班" },

  // 2025
  "2025-01-01": { badge: "休", name: "元旦", label: "元旦" },
  "2025-01-26": { badge: "班", name: "春节调休补班" },
  "2025-01-28": { badge: "休", name: "除夕", label: "除夕" },
  "2025-01-29": { badge: "休", name: "春节", label: "春节" },
  "2025-01-30": { badge: "休", name: "春节假期" },
  "2025-01-31": { badge: "休", name: "春节假期" },
  "2025-02-01": { badge: "休", name: "春节假期" },
  "2025-02-02": { badge: "休", name: "春节假期" },
  "2025-02-03": { badge: "休", name: "春节假期" },
  "2025-02-04": { badge: "休", name: "春节假期" },
  "2025-02-08": { badge: "班", name: "春节调休补班" },
  "2025-04-04": { badge: "休", name: "清明节", label: "清明" },
  "2025-04-05": { badge: "休", name: "清明假期" },
  "2025-04-06": { badge: "休", name: "清明假期" },
  "2025-04-27": { badge: "班", name: "劳动节调休补班" },
  "2025-05-01": { badge: "休", name: "劳动节", label: "劳动节" },
  "2025-05-02": { badge: "休", name: "劳动节假期" },
  "2025-05-03": { badge: "休", name: "劳动节假期" },
  "2025-05-04": { badge: "休", name: "劳动节假期" },
  "2025-05-05": { badge: "休", name: "劳动节假期" },
  "2025-05-31": { badge: "休", name: "端午节", label: "端午" },
  "2025-06-01": { badge: "休", name: "端午假期" },
  "2025-06-02": { badge: "休", name: "端午假期" },
  "2025-09-28": { badge: "班", name: "国庆中秋调休补班" },
  "2025-10-01": { badge: "休", name: "国庆节", label: "国庆" },
  "2025-10-02": { badge: "休", name: "国庆假期" },
  "2025-10-03": { badge: "休", name: "国庆假期" },
  "2025-10-04": { badge: "休", name: "国庆假期" },
  "2025-10-05": { badge: "休", name: "国庆假期" },
  "2025-10-06": { badge: "休", name: "中秋节", label: "中秋" },
  "2025-10-07": { badge: "休", name: "国庆中秋假期" },
  "2025-10-08": { badge: "休", name: "国庆中秋假期" },
  "2025-10-11": { badge: "班", name: "国庆中秋调休补班" },

  // 2026
  "2026-01-01": { badge: "休", name: "元旦", label: "元旦" },
  "2026-01-02": { badge: "休", name: "元旦假期" },
  "2026-01-03": { badge: "休", name: "元旦假期" },
  "2026-01-04": { badge: "班", name: "元旦调休补班" },
  "2026-02-14": { badge: "班", name: "春节调休补班" },
  "2026-02-15": { badge: "休", name: "春节假期" },
  "2026-02-16": { badge: "休", name: "除夕", label: "除夕" },
  "2026-02-17": { badge: "休", name: "春节", label: "春节" },
  "2026-02-18": { badge: "休", name: "春节假期" },
  "2026-02-19": { badge: "休", name: "春节假期" },
  "2026-02-20": { badge: "休", name: "春节假期" },
  "2026-02-21": { badge: "休", name: "春节假期" },
  "2026-02-22": { badge: "休", name: "春节假期" },
  "2026-02-23": { badge: "休", name: "春节假期" },
  "2026-02-28": { badge: "班", name: "春节调休补班" },
  "2026-04-04": { badge: "休", name: "清明假期" },
  "2026-04-05": { badge: "休", name: "清明节", label: "清明" },
  "2026-04-06": { badge: "休", name: "清明假期" },
  "2026-05-01": { badge: "休", name: "劳动节", label: "劳动节" },
  "2026-05-02": { badge: "休", name: "劳动节假期" },
  "2026-05-03": { badge: "休", name: "劳动节假期" },
  "2026-05-04": { badge: "休", name: "劳动节假期" },
  "2026-05-05": { badge: "休", name: "劳动节假期" },
  "2026-05-09": { badge: "班", name: "劳动节调休补班" },
  "2026-06-19": { badge: "休", name: "端午节", label: "端午" },
  "2026-06-20": { badge: "休", name: "端午假期" },
  "2026-06-21": { badge: "休", name: "端午假期" },
  "2026-09-20": { badge: "班", name: "国庆调休补班" },
  "2026-09-25": { badge: "休", name: "中秋节", label: "中秋" },
  "2026-09-26": { badge: "休", name: "中秋假期" },
  "2026-09-27": { badge: "休", name: "中秋假期" },
  "2026-10-01": { badge: "休", name: "国庆节", label: "国庆" },
  "2026-10-02": { badge: "休", name: "国庆假期" },
  "2026-10-03": { badge: "休", name: "国庆假期" },
  "2026-10-04": { badge: "休", name: "国庆假期" },
  "2026-10-05": { badge: "休", name: "国庆假期" },
  "2026-10-06": { badge: "休", name: "国庆假期" },
  "2026-10-07": { badge: "休", name: "国庆假期" },
  "2026-10-10": { badge: "班", name: "国庆调休补班" },

  // 2027
  "2027-01-01": { badge: "休", name: "元旦", label: "元旦" },
  "2027-01-02": { badge: "休", name: "元旦假期" },
  "2027-01-03": { badge: "休", name: "元旦假期" },
  "2027-01-31": { badge: "班", name: "春节调休补班" },
  "2027-02-05": { badge: "休", name: "除夕", label: "除夕" },
  "2027-02-06": { badge: "休", name: "春节", label: "春节" },
  "2027-02-07": { badge: "休", name: "春节假期" },
  "2027-02-08": { badge: "休", name: "春节假期" },
  "2027-02-09": { badge: "休", name: "春节假期" },
  "2027-02-10": { badge: "休", name: "春节假期" },
  "2027-02-11": { badge: "休", name: "春节假期" },
  "2027-02-12": { badge: "休", name: "春节假期" },
  "2027-02-13": { badge: "班", name: "春节调休补班" },
  "2027-04-03": { badge: "休", name: "清明假期" },
  "2027-04-04": { badge: "休", name: "清明假期" },
  "2027-04-05": { badge: "休", name: "清明节", label: "清明" },
  "2027-04-25": { badge: "班", name: "劳动节调休补班" },
  "2027-05-01": { badge: "休", name: "劳动节", label: "劳动节" },
  "2027-05-02": { badge: "休", name: "劳动节假期" },
  "2027-05-03": { badge: "休", name: "劳动节假期" },
  "2027-05-04": { badge: "休", name: "劳动节假期" },
  "2027-05-05": { badge: "休", name: "劳动节假期" },
  "2027-05-08": { badge: "班", name: "劳动节调休补班" },
  "2027-06-09": { badge: "休", name: "端午节", label: "端午" },
  "2027-06-10": { badge: "休", name: "端午假期" },
  "2027-06-11": { badge: "休", name: "端午假期" },
  "2027-06-12": { badge: "班", name: "端午调休补班" },
  "2027-09-15": { badge: "休", name: "中秋节", label: "中秋" },
  "2027-09-16": { badge: "休", name: "中秋假期" },
  "2027-09-17": { badge: "休", name: "中秋假期" },
  "2027-09-18": { badge: "班", name: "中秋调休补班" },
  "2027-09-26": { badge: "班", name: "国庆调休补班" },
  "2027-10-01": { badge: "休", name: "国庆节", label: "国庆" },
  "2027-10-02": { badge: "休", name: "国庆假期" },
  "2027-10-03": { badge: "休", name: "国庆假期" },
  "2027-10-04": { badge: "休", name: "国庆假期" },
  "2027-10-05": { badge: "休", name: "国庆假期" },
  "2027-10-06": { badge: "休", name: "国庆假期" },
  "2027-10-07": { badge: "休", name: "国庆假期" },
  "2027-10-09": { badge: "班", name: "国庆调休补班" },
};

function getNextDayIso(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const next = new Date(y, (m || 1) - 1, (d || 1) + 1);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`;
}

export function getChinaCalendarMark(iso: string): ChinaCalendarMark {
  const statutory = STATUTORY_SCHEDULE[iso];
  const mmdd = iso.slice(5, 10);
  const solarFestival = SOLAR_FESTIVALS[mmdd];
  const lunar = getLunarInfoByIso(iso);
  let lunarFestival = lunar ? LUNAR_FESTIVALS[`${lunar.monthLabel}-${lunar.dayLabel}`] : undefined;
  if (!lunarFestival && lunar?.monthLabel === "腊月") {
    const tomorrow = getLunarInfoByIso(getNextDayIso(iso));
    if (tomorrow?.monthLabel === "正月" && tomorrow?.dayLabel === "初一") {
      lunarFestival = "除夕";
    }
  }

  const label = statutory?.label || lunarFestival || solarFestival;
  const badge = statutory?.badge;
  const descParts: string[] = [];
  if (statutory?.name) descParts.push(statutory.name);
  else if (lunarFestival) descParts.push(lunarFestival);
  else if (solarFestival) descParts.push(solarFestival);
  if (badge === "休" && !statutory?.name?.includes("假")) descParts.push("法定节假日");
  if (badge === "班" && !statutory?.name?.includes("补班")) descParts.push("调休补班");

  return {
    label,
    badge,
    description: descParts.length > 0 ? descParts.join(" · ") : undefined,
  };
}
