import { DAY_NAMES } from "./days";

/** 540 → "09:00"; 1440 → "24:00" (midnight at the end of the day). */
export function formatMinute(m: number) {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** "09:30" → 570. An end of "00:00" means midnight at the end of the day. */
export function parseTime(value: string, isEnd = false) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return NaN;
  const m = Number(match[1]) * 60 + Number(match[2]);
  return isEnd && m === 0 ? 1440 : m;
}

/** "Every day", "Weekdays", "Weekends" or "Mon, Wed, Fri" (Monday first). */
export function daysSummary(days: number[]) {
  const set = new Set(days);
  if (set.size === 7) return "Every day";
  if (set.size === 5 && [1, 2, 3, 4, 5].every(d => set.has(d))) return "Weekdays";
  if (set.size === 2 && set.has(0) && set.has(6)) return "Weekends";
  return [1, 2, 3, 4, 5, 6, 0].filter(d => set.has(d)).map(d => DAY_NAMES[d].slice(0, 3)).join(", ");
}

export function timeRange(start: number, end: number) {
  const overnight = end <= start;
  return `${formatMinute(start)}–${formatMinute(end)}${overnight ? " (next day)" : ""}`;
}

/** 75 → "1 min 15 s". */
export function formatSeconds(total: number) {
  const m = Math.floor(total / 60), s = Math.round(total % 60);
  if (!m) return `${s} s`;
  return s ? `${m} min ${s} s` : `${m} min`;
}
