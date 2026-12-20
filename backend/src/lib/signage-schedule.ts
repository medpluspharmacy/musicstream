import { HttpError } from "./http-error.js";
import { zoned } from "./station-clock.js";

export interface Rule {
  id: number;
  playlistId: number;
  screenIds: number[] | null;
  days: number[];
  startMinute: number;
  endMinute: number;
  position: number;
}

/** The weekday (0 = Sunday) and minute of the day at `ms` in `tz`. */
export function localTime(ms: number, tz: string) {
  const z = zoned(ms, tz);
  return { weekday: z.weekday, minute: Math.min(1439, Math.floor((ms - z.dayStart) / 60_000)) };
}

/**
 * Whether a rule covers this moment. Days name the day a window starts, so a
 * 22:00–02:00 rule on Friday also covers Saturday 00:00–02:00.
 */
export function covers(rule: Rule, weekday: number, minute: number) {
  if (rule.startMinute < rule.endMinute) {
    return rule.days.includes(weekday) && minute >= rule.startMinute && minute < rule.endMinute;
  }
  return (rule.days.includes(weekday) && minute >= rule.startMinute)
    || (rule.days.includes((weekday + 6) % 7) && minute < rule.endMinute);
}

/** The first rule, in list order, that applies to this screen now. */
export function activeRule(rules: Rule[], screenId: number, weekday: number, minute: number): Rule | null {
  return [...rules]
    .sort((a, b) => a.position - b.position)
    .find(r => (r.screenIds === null || r.screenIds.includes(screenId)) && covers(r, weekday, minute)) ?? null;
}

const int = (v: unknown) => (typeof v === "number" && Number.isInteger(v) ? v : NaN);

/** Validates the parts of a rule an admin sends. Screen and playlist ids are checked by the caller. */
export function parseRuleInput(input: Record<string, unknown>) {
  const playlistId = int(input.playlistId);
  if (!(playlistId > 0)) throw new HttpError(400, "Choose an ad playlist");
  if (!Array.isArray(input.days) || input.days.length === 0) throw new HttpError(400, "Choose at least one day");
  const days = [...new Set(input.days.map(int))].sort();
  if (days.some(d => !(d >= 0 && d <= 6))) throw new HttpError(400, "Days must be 0 (Sunday) to 6 (Saturday)");
  const startMinute = int(input.startMinute), endMinute = int(input.endMinute);
  if (!(startMinute >= 0 && startMinute <= 1439) || !(endMinute >= 1 && endMinute <= 1440)) throw new HttpError(400, "Enter a start and end time");
  if (startMinute === endMinute) throw new HttpError(400, "The start and end times must be different");
  let screenIds: number[] | null = null;
  if (input.screenIds !== null && input.screenIds !== undefined) {
    if (!Array.isArray(input.screenIds) || input.screenIds.length === 0 || input.screenIds.length > 500) {
      throw new HttpError(400, "Choose at least one screen, or all screens");
    }
    screenIds = [...new Set(input.screenIds.map(int))];
    if (screenIds.some(id => !(id > 0))) throw new HttpError(400, "Unknown screen");
  }
  return { playlistId, days, startMinute, endMinute, screenIds };
}
