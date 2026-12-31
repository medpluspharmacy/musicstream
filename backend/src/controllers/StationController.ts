import { MediaFile, Playlist, PlaylistItem, PlaylistSchedule, StationState, User, sequelize } from "../models/index.js";
import type { LoopMode, StationSource } from "../models/StationState.js";
import { AUDIO_KINDS, playSeconds, type AfterPlay } from "../models/MediaFile.js";
import { generateLiveToken, generateMediaToken } from "../middlewares/auth.js";
import { HttpError } from "../lib/http-error.js";
import { decryptSecret } from "../lib/secret-cipher.js";
import { getNowPlaying as getAzuraCastNowPlaying, type AzuraCastConfig } from "../lib/azuracast.js";
import { logger } from "../lib/logger.js";
import { DEFAULT_DAY, zoned } from "../lib/station-clock.js";

const UP_NEXT_COUNT = 5;
export const MAX_CROSSFADE_SECONDS = 12;
// Days to look back when working out today's start; the anchor is moved forward
// as days pass, so this is only reached after a long time without listeners.
const MAX_DAYS_BACK = 400;

type LoadedItem = PlaylistItem & { media: MediaFile };

/** One entry in a day's programme: a playlist item, with the playlist it came from. */
export interface Slot {
  id: number;
  media: MediaFile;
  playlistId: number;
  playlistName: string;
  /** How long it plays on the station (the trimmed length). */
  seconds: number;
  /** Where in the file it starts. */
  startSeconds: number;
  afterPlay: AfterPlay;
}

/** A day that ends with an item set to stop the station plays once, then goes off air. */
function endsWithStop(slots: Slot[]) {
  return slots.length > 0 && slots[slots.length - 1].afterPlay === "stop";
}

type Programmes = (weekday: number) => Slot[];

export function mediaStreamUrl(mediaId: number) {
  return `/api/media/${mediaId}/stream?t=${encodeURIComponent(generateMediaToken(mediaId))}`;
}

function totalDuration(items: { seconds: number }[]) {
  return items.reduce((sum, i) => sum + i.seconds, 0);
}

/**
 * Seconds that item i overlaps the next one. Capped at half of either item, so
 * a short jingle never fades for longer than it plays. A one-item loop doesn't
 * crossfade into itself, and without `wrap` (played once) the last item doesn't
 * fade into the first.
 */
function overlapAfter(items: { seconds: number }[], i: number, crossfade: number, wrap = true) {
  if (items.length < 2 || crossfade <= 0) return 0;
  if (!wrap && i === items.length - 1) return 0;
  const a = items[i].seconds;
  const b = items[(i + 1) % items.length].seconds;
  return Math.max(0, Math.min(crossfade, a / 2, b / 2));
}

/**
 * The loop's schedule: item i starts at starts[i] and plays its full duration,
 * but the next item starts `overlap` seconds before it ends. Without crossfade
 * this is just the durations end to end.
 */
export function timeline(items: { seconds: number }[], crossfade: number, wrap = true) {
  const starts: number[] = [];
  const overlaps: number[] = [];
  let total = 0;
  for (let i = 0; i < items.length; i++) {
    starts.push(total);
    overlaps.push(overlapAfter(items, i, crossfade, wrap));
    total += items[i].seconds - overlaps[i];
  }
  return { starts, overlaps, total };
}

/**
 * Loads every playlist and the weekly schedule, and returns each weekday's
 * programme: its queue of playlists (or the default queue) laid end to end.
 */
async function loadProgrammes(): Promise<Programmes> {
  const [rows, playlists, items] = await Promise.all([
    PlaylistSchedule.findAll({ order: [["day", "ASC"], ["position", "ASC"], ["id", "ASC"]] }),
    Playlist.findAll({ attributes: ["id", "name"] }),
    PlaylistItem.findAll({ include: [{ model: MediaFile, as: "media" }], order: [["position", "ASC"], ["id", "ASC"]] }),
  ]);
  const names = new Map(playlists.map(p => [p.id, p.name]));
  const byPlaylist = new Map<number, LoadedItem[]>();
  for (const it of items as LoadedItem[]) {
    // A file missing from storage is skipped until it's replaced; it keeps its place.
    if (!it.media || it.media.missingAt) continue;
    const list = byPlaylist.get(it.playlistId) ?? [];
    list.push(it);
    byPlaylist.set(it.playlistId, list);
  }
  const queues = new Map<number, number[]>();
  for (const r of rows) queues.set(r.day, [...(queues.get(r.day) ?? []), r.playlistId]);
  const cache = new Map<number, Slot[]>();
  return (weekday: number) => {
    let slots = cache.get(weekday);
    if (!slots) {
      const own = queues.get(weekday);
      const queue = own && own.length ? own : queues.get(DEFAULT_DAY) ?? [];
      slots = queue.flatMap(pid => (byPlaylist.get(pid) ?? []).flatMap(it => {
        const slot: Slot = {
          id: it.id, media: it.media, playlistId: pid, playlistName: names.get(pid) ?? "",
          seconds: playSeconds(it.media), startSeconds: it.media.trimStartSeconds, afterPlay: it.media.afterPlay,
        };
        // "Repeat" plays it several times in a row, then the queue continues.
        return it.media.afterPlay === "repeat" ? Array.from({ length: it.media.repeatCount }, () => slot) : [slot];
      }));
      // An item set to stop the station ends the day's run there.
      const stop = slots.findIndex(s => s.afterPlay === "stop");
      if (stop >= 0) slots = slots.slice(0, stop + 1);
      cache.set(weekday, slots);
    }
    return slots;
  };
}

/** The weekday (0 = Sunday) of a station-local date key such as "2026-12-31". */
function weekdayOfKey(key: string) {
  return new Date(`${key}T12:00:00Z`).getUTCDay();
}

/**
 * What each day plays under the loop mode. "one" narrows the day to the
 * repeated item (or the day's first item if that item is gone); the other
 * modes play the whole programme.
 */
function applyLoop(state: StationState, prog: Programmes): Programmes {
  if (state.loopMode !== "one") return prog;
  const id = state.repeatItemId;
  return (weekday: number) => {
    // Repeat one keeps going, whatever the item's own setting.
    const keep = (s: Slot): Slot[] => [{ ...s, afterPlay: "next" }];
    if (id !== null) {
      for (const d of [weekday, DEFAULT_DAY, 0, 1, 2, 3, 4, 5, 6]) {
        const hit = prog(d).find(s => s.id === id);
        if (hit) return keep(hit);
      }
    }
    const day = prog(weekday);
    return day.length ? keep(day[0]) : [];
  };
}

/**
 * The universal station plays either the playlist schedule or a connected
 * AzuraCast station. Each day plays that day's programme as a loop, anchored
 * at the moment it started (station_state.started_at for station_state.anchor_day),
 * so every listener derives the same position from the clock alone. When the
 * day changes, the item playing at midnight finishes, then the new day's
 * programme starts from the top. AzuraCast is a live stream that is already in sync.
 */
export default class StationController {
  static async state() {
    const [state] = await StationState.findOrCreate({ where: { id: 1 } });
    return state;
  }

  static azuracastConfig(state: StationState): AzuraCastConfig | null {
    if (!state.azuracastUrl || !state.azuracastStation) return null;
    return {
      baseUrl: state.azuracastUrl,
      station: state.azuracastStation,
      apiKey: state.azuracastApiKey ? decryptSecret(state.azuracastApiKey) : null,
    };
  }

  /** The AzuraCast station to proxy, or null when the station isn't live on AzuraCast. */
  static async liveStreamTarget() {
    const state = await StationController.state();
    const cfg = StationController.azuracastConfig(state);
    if (!state.isLive || state.source !== "azuracast" || !cfg) return null;
    return { cfg, nowPlaying: await getAzuraCastNowPlaying(cfg) };
  }

  /**
   * Where a loop is at `now`: the item that most recently started, seconds
   * into it, how long it fades in and out, and when the next item starts.
   * During a crossfade the incoming item is the current one.
   */
  static locate(items: { seconds: number }[], anchorMs: number, now: number, crossfade = 0, wrap = true) {
    const { starts, overlaps, total } = timeline(items, crossfade, wrap);
    if (items.length === 0 || total <= 0) return null;
    let pos: number;
    if (wrap) {
      pos = ((now - anchorMs) / 1000) % total;
      if (pos < 0) pos += total;
    } else {
      // Played once: nothing before the start or after the end.
      pos = (now - anchorMs) / 1000;
      if (pos < 0 || pos >= total) return null;
    }
    let index = items.length - 1;
    for (let i = 0; i < items.length; i++) {
      if (pos < starts[i] + items[i].seconds - overlaps[i]) { index = i; break; }
    }
    const offset = Math.max(0, pos - starts[index]);
    const slot = items[index].seconds - overlaps[index];
    return {
      index,
      offset,
      fadeInSeconds: overlaps[(index - 1 + items.length) % items.length],
      fadeOutSeconds: overlaps[index],
      nextStartsInSeconds: Math.max(0, slot - offset),
    };
  }

  /**
   * When a day's programme started: the anchor itself on the anchor day, and on
   * later days, when the item playing at midnight finished.
   */
  private static dayAnchor(state: StationState, prog: Programmes, day: ReturnType<typeof zoned>, depth = 0): number | null {
    if (!state.startedAt) return null;
    const anchorDay = state.anchorDay ?? zoned(state.startedAt.getTime(), state.timezone).key;
    if (day.key === anchorDay) return state.startedAt.getTime();
    if (day.key < anchorDay) return null;
    if (depth > MAX_DAYS_BACK) return day.dayStart;
    const prev = zoned(day.dayStart - 1, state.timezone);
    const prevAnchor = StationController.dayAnchor(state, prog, prev, depth + 1);
    if (prevAnchor === null) return day.dayStart;
    const prevSlots = prog(prev.weekday);
    const loc = StationController.locate(prevSlots, prevAnchor, day.dayStart, state.crossfadeSeconds, !endsWithStop(prevSlots));
    return loc ? day.dayStart + loc.nextStartsInSeconds * 1000 : day.dayStart;
  }

  /** What's playing at `t`: the day's programme, its anchor, and the position in it. */
  static at(state: StationState, prog: Programmes, t: number) {
    if (!state.isLive || !state.startedAt) return null;
    if (state.loopMode === "off") {
      // Played once: the anchor day's programme from the anchor, across midnight if need be.
      const dayKey = state.anchorDay ?? zoned(state.startedAt.getTime(), state.timezone).key;
      const slots = prog(weekdayOfKey(dayKey));
      const anchor = state.startedAt.getTime();
      const loc = StationController.locate(slots, anchor, t, state.crossfadeSeconds, false);
      return { slots, loc, anchor, dayKey, carryOver: false, finished: !loc && slots.length > 0 && t >= anchor };
    }
    const day = zoned(t, state.timezone);
    const anchor = StationController.dayAnchor(state, prog, day);
    if (anchor === null) return null;
    if (t < anchor) {
      // Still finishing the item that was playing at midnight.
      const prev = zoned(day.dayStart - 1, state.timezone);
      const prevAnchor = StationController.dayAnchor(state, prog, prev);
      if (prevAnchor !== null) {
        const slots = prog(prev.weekday);
        const loc = StationController.locate(slots, prevAnchor, t, state.crossfadeSeconds, !endsWithStop(slots));
        return { slots, loc, anchor: prevAnchor, dayKey: prev.key, carryOver: true, finished: !loc && endsWithStop(slots) };
      }
    }
    const slots = prog(day.weekday);
    const once = endsWithStop(slots);
    const loc = StationController.locate(slots, anchor, t, state.crossfadeSeconds, !once);
    return { slots, loc, anchor, dayKey: day.key, carryOver: false, finished: once && !loc && t >= anchor };
  }

  /**
   * Runs a playlist, schedule or playback change, then re-anchors today's
   * programme so whatever is playing keeps playing at the same point. If it was
   * removed, today's programme restarts from the top.
   */
  static async mutate<T>(change: () => Promise<T>): Promise<T> {
    const stateBefore = await StationController.state();
    const progBefore = applyLoop(stateBefore, await loadProgrammes());
    const now = Date.now();
    // A play-once run that has ended goes off air first, so a change doesn't restart it.
    await StationController.settle(stateBefore, progBefore, now);
    const before = StationController.at(stateBefore, progBefore, now);
    const result = await change();
    const state = await StationController.state();
    if (state.isLive && !before?.carryOver) {
      const prog = applyLoop(state, await loadProgrammes());
      const today = zoned(now, state.timezone);
      // Played once, it carries on with the programme it started, even past midnight.
      const dayKey = state.loopMode === "off" && before?.loc ? before.dayKey : today.key;
      const slots = prog(weekdayOfKey(dayKey));
      let startedAt = now;
      if (before?.loc) {
        // The same entry: the n-th time this item appears, in case a playlist is queued twice.
        const id = before.slots[before.loc.index].id;
        const nth = before.slots.slice(0, before.loc.index).filter(s => s.id === id).length;
        const matches = slots.flatMap((s, i) => (s.id === id ? [i] : []));
        const idx = matches[Math.min(nth, matches.length - 1)] ?? -1;
        if (idx >= 0) startedAt = now - (timeline(slots, state.crossfadeSeconds).starts[idx] + before.loc.offset) * 1000;
      }
      state.startedAt = new Date(startedAt);
      state.anchorDay = dayKey;
      state.updatedAt = new Date();
      await state.save();
    }
    return result;
  }

  /**
   * Takes the station off air once a run that plays once has finished: Play
   * once, or a queue ending with an item set to stop the station. Returns true if it did.
   */
  private static async settle(state: StationState, prog: Programmes, now: number) {
    if (!state.isLive || state.source !== "playlist") return false;
    const pos = StationController.at(state, prog, now);
    if (!pos?.finished) return false;
    state.isLive = false;
    state.startedAt = null;
    state.anchorDay = null;
    state.updatedAt = new Date();
    await state.save();
    logger.info("The queue played to its end; the station is off air");
    return true;
  }

  private static nowItem(slot: Slot) {
    return {
      itemId: slot.id,
      mediaId: slot.media.id,
      title: slot.media.title,
      kind: slot.media.kind,
      mimeType: slot.media.mimeType,
      durationSeconds: slot.seconds,
      startSeconds: slot.startSeconds,
      streamUrl: mediaStreamUrl(slot.media.id),
      playlistName: slot.playlistName,
    };
  }

  static async nowPlaying(viewer: { id: number }) {
    const state = await StationController.state();
    if (state.source === "azuracast") return StationController.azuracastNowPlaying(state, viewer);
    const now = Date.now();
    const prog = applyLoop(state, await loadProgrammes());
    await StationController.settle(state, prog, now);
    const base = { live: state.isLive, source: state.source, serverTime: new Date(now).toISOString(), stream: null, gapless: state.gapless, loop: state.loopMode };
    const pos = StationController.at(state, prog, now);
    if (!pos?.loc) return { ...base, current: null, next: null, upNext: [] };

    // Move the anchor forward to today, so later days don't recompute from an old one.
    if (!pos.carryOver && pos.dayKey !== state.anchorDay) {
      state.startedAt = new Date(pos.anchor);
      state.anchorDay = pos.dayKey;
      await state.save();
    }

    const slot = pos.slots[pos.loc.index];
    // What follows, even across midnight into the next day's programme.
    const following: Slot[] = [];
    let t = now + pos.loc.nextStartsInSeconds * 1000;
    const count = Math.min(UP_NEXT_COUNT, Math.max(1, pos.slots.length - 1));
    for (let k = 0; k < count; k++) {
      const q = StationController.at(state, prog, t + 1);
      if (!q?.loc) break;
      following.push(q.slots[q.loc.index]);
      t = t + 1 + q.loc.nextStartsInSeconds * 1000;
    }
    return {
      ...base,
      current: {
        ...StationController.nowItem(slot),
        offsetSeconds: pos.loc.offset,
        fadeInSeconds: pos.loc.fadeInSeconds,
        fadeOutSeconds: pos.loc.fadeOutSeconds,
        nextStartsInSeconds: pos.loc.nextStartsInSeconds,
      },
      // Lets players load the next item early, for gapless playback and crossfades.
      next: following[0] ? StationController.nowItem(following[0]) : null,
      upNext: (pos.slots.length > 1 ? following : []).map(s => ({ title: s.media.title, kind: s.media.kind, durationSeconds: s.seconds })),
    };
  }

  private static async azuracastNowPlaying(state: StationState, viewer: { id: number }) {
    const base = { live: state.isLive, source: state.source, serverTime: new Date().toISOString(), current: null, next: null, gapless: state.gapless };
    const cfg = StationController.azuracastConfig(state);
    if (!state.isLive || !cfg) return { ...base, stream: null, upNext: [] };
    const user = await User.findByPk(viewer.id, { attributes: ["id", "tokenVersion"] });
    if (!user) throw new HttpError(401, "Invalid token");
    let np;
    try {
      np = await getAzuraCastNowPlaying(cfg);
    } catch (err) {
      logger.warn({ err }, "AzuraCast now-playing failed");
      return { ...base, stream: null, upNext: [], unavailable: true };
    }
    const t = encodeURIComponent(generateLiveToken(user));
    return {
      ...base,
      stream: {
        stationName: np.stationName,
        title: np.title,
        artist: np.artist,
        liveDj: np.liveDj,
        elapsedSeconds: np.elapsedSeconds,
        durationSeconds: np.durationSeconds,
        streamUrl: `/api/station/live?t=${t}`,
        artUrl: np.artUrl ? `/api/station/live/art?t=${t}` : null,
      },
      upNext: np.next
        ? [{ title: np.next.artist ? `${np.next.artist} – ${np.next.title}` : np.next.title, kind: "audio", durationSeconds: np.next.durationSeconds }]
        : [],
    };
  }

  /** The playlist the older single-playlist endpoints use: the first in the default queue. */
  static async defaultPlaylistId(): Promise<number> {
    const first = await PlaylistSchedule.findOne({ where: { day: DEFAULT_DAY }, order: [["position", "ASC"], ["id", "ASC"]] });
    if (first) return first.playlistId;
    const any = await Playlist.findOne({ order: [["id", "ASC"]] });
    if (any) return any.id;
    return (await Playlist.create({ name: "Main playlist" })).id;
  }

  static async listPlaylist(playlistId?: number) {
    const id = playlistId ?? await StationController.defaultPlaylistId();
    const items = (await PlaylistItem.findAll({
      where: { playlistId: id },
      include: [{ model: MediaFile, as: "media" }],
      order: [["position", "ASC"], ["id", "ASC"]],
    })) as LoadedItem[];
    return items.map(i => ({
      id: i.id,
      position: i.position,
      media: { id: i.media.id, title: i.media.title, kind: i.media.kind, durationSeconds: i.media.durationSeconds },
    }));
  }

  static async addItem(mediaId: number, playlistId?: number) {
    const id = playlistId ?? await StationController.defaultPlaylistId();
    const media = await MediaFile.findByPk(mediaId);
    if (!media) throw new HttpError(404, "Media not found");
    if (!AUDIO_KINDS.includes(media.kind)) throw new HttpError(400, "Only audio and video can go in music playlists. Use Screens → Ad playlists for images, documents and web pages.");
    return StationController.mutate(async () => {
      const max = (await PlaylistItem.max("position", { where: { playlistId: id } })) as number | null;
      return PlaylistItem.create({ mediaId, playlistId: id, position: (max ?? -1) + 1 });
    });
  }

  /** Removes an item; with `playlistId`, only if it belongs to that playlist. */
  static async removeItem(itemId: number, playlistId?: number) {
    return StationController.mutate(async () => {
      const where = playlistId === undefined ? { id: itemId } : { id: itemId, playlistId };
      const count = await PlaylistItem.destroy({ where });
      return count === 0 ? null : true;
    });
  }

  /** `itemIds` must list every item in the playlist exactly once, in the new order. */
  static async reorder(itemIds: number[], playlistId?: number) {
    const id = playlistId ?? await StationController.defaultPlaylistId();
    const existing = (await PlaylistItem.findAll({ where: { playlistId: id }, attributes: ["id"] })).map(i => i.id);
    const same = itemIds.length === existing.length
      && new Set(itemIds).size === itemIds.length
      && itemIds.every(i => existing.includes(i));
    if (!same) throw new HttpError(400, "Order must include every playlist item exactly once");
    await StationController.mutate(() => sequelize.transaction(async (transaction) => {
      for (let i = 0; i < itemIds.length; i++) {
        await PlaylistItem.update({ position: i }, { where: { id: itemIds[i], playlistId: id }, transaction });
      }
    }));
    return StationController.listPlaylist(id);
  }

  /** Today's programme in the station's time zone, for the admin pages. */
  static async status() {
    const [state, prog] = await Promise.all([StationController.state(), loadProgrammes()]);
    const now = Date.now();
    const played = applyLoop(state, prog);
    await StationController.settle(state, played, now);
    const today = zoned(now, state.timezone);
    const slots = prog(today.weekday);
    const playlists: { id: number; name: string }[] = [];
    for (const s of slots) if (playlists[playlists.length - 1]?.id !== s.playlistId) playlists.push({ id: s.playlistId, name: s.playlistName });
    return {
      live: state.isLive,
      startedAt: state.startedAt,
      source: state.source,
      azuracastStation: state.azuracastUrl ? state.azuracastStation : null,
      itemCount: slots.length,
      totalDurationSeconds: totalDuration(slots),
      today: { date: today.key, weekday: today.weekday, playlists },
      timezone: state.timezone,
      playback: { crossfadeSeconds: state.crossfadeSeconds, gapless: state.gapless },
      loop: StationController.loopInfo(state, played, now),
    };
  }

  /** The loop mode, and what it means right now: the repeated item, or when a play-once run ends. */
  private static loopInfo(state: StationState, played: Programmes, now: number) {
    const pos = state.source === "playlist" ? StationController.at(state, played, now) : null;
    const repeating = state.loopMode === "one"
      ? (pos?.loc ? pos.slots[pos.loc.index] : played(zoned(now, state.timezone).weekday)[0]) ?? null
      : null;
    // A run that plays once: Play once, or the queue reaching an item set to stop the station.
    const once = state.loopMode === "off" || (state.loopMode === "all" && !!pos && endsWithStop(pos.slots));
    let playOnceEndsAt: string | null = null;
    if (once && pos?.loc) {
      playOnceEndsAt = new Date(pos.anchor + timeline(pos.slots, state.crossfadeSeconds, false).total * 1000).toISOString();
    }
    const today = played(zoned(now, state.timezone).weekday);
    const stopper = state.loopMode !== "one" && endsWithStop(today) ? today[today.length - 1] : null;
    return {
      mode: state.loopMode,
      repeating: repeating ? { itemId: repeating.id, title: repeating.media.title, playlistName: repeating.playlistName } : null,
      playOnceEndsAt,
      /** Today's queue stops the station after this item. */
      stopsAfter: stopper ? { title: stopper.media.title } : null,
    };
  }

  /**
   * Sets how the day's programme repeats. Whatever is playing carries on at
   * the same point: "one" repeats the item playing now (or the day's first
   * item when off air), "off" plays to the end of today's queue, then stops.
   */
  static async setLoopMode(mode: LoopMode) {
    await StationController.mutate(async () => {
      const state = await StationController.state();
      let repeatItemId: number | null = null;
      if (mode === "one") {
        const pos = StationController.at(state, applyLoop(state, await loadProgrammes()), Date.now());
        repeatItemId = pos?.loc ? pos.slots[pos.loc.index].id : null;
      }
      state.loopMode = mode;
      state.repeatItemId = repeatItemId;
      state.updatedAt = new Date();
      await state.save();
    });
    return StationController.status();
  }

  /** Changes how the playlist plays. A live station carries on from the same point in the current item. */
  static async setPlayback(input: { crossfadeSeconds: number; gapless: boolean }) {
    await StationController.mutate(async () => {
      const state = await StationController.state();
      state.crossfadeSeconds = input.crossfadeSeconds;
      state.gapless = input.gapless;
      state.updatedAt = new Date();
      await state.save();
    });
    return StationController.status();
  }

  /** Starts today's programme from the top, now. */
  private static anchorNow(state: StationState) {
    const now = Date.now();
    state.startedAt = new Date(now);
    state.anchorDay = zoned(now, state.timezone).key;
  }

  /** Checks the chosen source can play right now; AzuraCast errors explain what's wrong. */
  private static async assertPlayable(state: StationState, source: StationSource) {
    if (source === "azuracast") {
      const cfg = StationController.azuracastConfig(state);
      if (!cfg) throw new HttpError(400, "Connect AzuraCast on the Integrations page first");
      await getAzuraCastNowPlaying(cfg, { fresh: true });
    } else {
      const prog = await loadProgrammes();
      if (prog(zoned(Date.now(), state.timezone).weekday).length === 0) {
        throw new HttpError(400, "Nothing is scheduled for today. Add a playlist with media to today's queue, or to the default queue, on the Playlists page.");
      }
    }
  }

  /** Switches what the station plays. While live, listeners move over on their next poll. */
  static async setSource(source: StationSource) {
    const state = await StationController.state();
    if (state.source !== source) {
      if (state.isLive) await StationController.assertPlayable(state, source);
      else if (source === "azuracast" && !StationController.azuracastConfig(state)) {
        throw new HttpError(400, "Connect AzuraCast on the Integrations page first");
      }
      state.source = source;
      if (state.isLive) StationController.anchorNow(state);
      state.updatedAt = new Date();
      await state.save();
    }
    return StationController.status();
  }

  static async start() {
    const state = await StationController.state();
    if (!state.isLive) {
      await StationController.assertPlayable(state, state.source);
      state.isLive = true;
      StationController.anchorNow(state);
      state.updatedAt = new Date();
      await state.save();
    }
    return StationController.status();
  }

  static async stop() {
    const state = await StationController.state();
    state.isLive = false;
    state.startedAt = null;
    state.anchorDay = null;
    state.updatedAt = new Date();
    await state.save();
    return StationController.status();
  }
}
