import { MediaFile, SignagePlaylist, SignagePlaylistItem, sequelize } from "../models/index.js";
import { SCREEN_KINDS } from "../models/MediaFile.js";
import { HttpError } from "../lib/http-error.js";
import { mediaStreamUrl } from "./StationController.js";

const MAX_PLAYLISTS = 200;
const MAX_ITEMS = 500;

function parseName(raw: unknown) {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) throw new HttpError(400, "Give the playlist a name");
  if (name.length > 80) throw new HttpError(400, "Keep the name under 80 characters");
  return name;
}

/** null clears it (a video then plays to its end); otherwise 1–3600 whole seconds. */
function parseDuration(raw: unknown): number | null {
  if (raw === null) return null;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || raw > 3600) {
    throw new HttpError(400, "Seconds on screen must be a whole number from 1 to 3600");
  }
  return raw;
}

/** How long an item stays on screen. A document's time is per page. */
export function itemSeconds(item: SignagePlaylistItem, media: MediaFile) {
  return item.durationSeconds ?? media.durationSeconds;
}

function itemView(i: SignagePlaylistItem) {
  const m = i.media!;
  return {
    id: i.id,
    position: i.position,
    durationSeconds: i.durationSeconds,
    seconds: itemSeconds(i, m),
    media: { id: m.id, title: m.title, kind: m.kind, mimeType: m.mimeType, url: m.url, durationSeconds: m.durationSeconds },
  };
}

export default class SignagePlaylistController {
  static async list() {
    const rows = await SignagePlaylist.findAll({
      include: [{ model: SignagePlaylistItem, as: "items", attributes: ["id", "durationSeconds"], include: [{ model: MediaFile, as: "media", attributes: ["durationSeconds"] }] }],
      order: [["name", "ASC"], ["id", "ASC"]],
    });
    return rows.map(p => {
      const items = (p as any).items as SignagePlaylistItem[];
      return {
        id: p.id,
        name: p.name,
        createdAt: p.createdAt,
        itemCount: items.length,
        totalSeconds: Math.round(items.reduce((t, i) => t + itemSeconds(i, i.media!), 0)),
      };
    });
  }

  static async exists(id: number) {
    return (await SignagePlaylist.count({ where: { id } })) > 0;
  }

  static async create(rawName: unknown) {
    const name = parseName(rawName);
    if ((await SignagePlaylist.count()) >= MAX_PLAYLISTS) throw new HttpError(400, `You can have up to ${MAX_PLAYLISTS} ad playlists`);
    const p = await SignagePlaylist.create({ name });
    return { id: p.id, name: p.name, createdAt: p.createdAt, itemCount: 0, totalSeconds: 0 };
  }

  static async rename(id: number, rawName: unknown) {
    const p = await SignagePlaylist.findByPk(id);
    if (!p) return null;
    p.name = parseName(rawName);
    await p.save();
    return { id: p.id, name: p.name };
  }

  /** Schedule rules using it are removed; screens using it as their default fall back to nothing. */
  static async remove(id: number) {
    return (await SignagePlaylist.destroy({ where: { id } })) > 0;
  }

  static async items(playlistId: number) {
    const rows = await SignagePlaylistItem.findAll({
      where: { playlistId },
      include: [{ model: MediaFile, as: "media" }],
      order: [["position", "ASC"], ["id", "ASC"]],
    });
    return rows.map(itemView);
  }

  /** What a screen plays: items with a short-lived link to each file. */
  static async playable(playlistId: number) {
    const rows = await SignagePlaylistItem.findAll({
      where: { playlistId },
      include: [{ model: MediaFile, as: "media" }],
      order: [["position", "ASC"], ["id", "ASC"]],
    });
    return rows.filter(i => !i.media!.missingAt).map(i => {
      const m = i.media!;
      return {
        id: i.id,
        mediaId: m.id,
        title: m.title,
        kind: m.kind,
        mimeType: m.mimeType,
        // A video with no set time plays to its end.
        seconds: m.kind === "video" && i.durationSeconds === null ? null : itemSeconds(i, m),
        src: m.kind === "webpage" ? m.url : mediaStreamUrl(m.id),
      };
    });
  }

  static async addItem(playlistId: number, input: { mediaId: unknown; durationSeconds?: unknown }) {
    if (!(await SignagePlaylistController.exists(playlistId))) return null;
    const mediaId = typeof input.mediaId === "number" && Number.isInteger(input.mediaId) ? input.mediaId : 0;
    const media = mediaId > 0 ? await MediaFile.findByPk(mediaId) : null;
    if (!media) throw new HttpError(404, "Media not found");
    if (!SCREEN_KINDS.includes(media.kind)) throw new HttpError(400, "Screens show images, videos, documents and web pages. Audio belongs in the music playlists.");
    const durationSeconds = input.durationSeconds === undefined ? null : parseDuration(input.durationSeconds);
    return sequelize.transaction(async (transaction) => {
      const count = await SignagePlaylistItem.count({ where: { playlistId }, transaction });
      if (count >= MAX_ITEMS) throw new HttpError(400, `A playlist can hold up to ${MAX_ITEMS} items`);
      const max = (await SignagePlaylistItem.max("position", { where: { playlistId }, transaction })) as number | null;
      const item = await SignagePlaylistItem.create({ playlistId, mediaId, position: (max ?? -1) + 1, durationSeconds }, { transaction });
      item.media = media;
      return itemView(item);
    });
  }

  static async updateItem(playlistId: number, itemId: number, input: { durationSeconds?: unknown }) {
    const item = await SignagePlaylistItem.findOne({ where: { id: itemId, playlistId }, include: [{ model: MediaFile, as: "media" }] });
    if (!item) return null;
    if (input.durationSeconds !== undefined) item.durationSeconds = parseDuration(input.durationSeconds);
    await item.save();
    return itemView(item);
  }

  static async removeItem(playlistId: number, itemId: number) {
    return (await SignagePlaylistItem.destroy({ where: { id: itemId, playlistId } })) > 0;
  }

  /** `itemIds` must list every item in the playlist exactly once, in the new order. */
  static async reorder(playlistId: number, itemIds: unknown) {
    if (!(await SignagePlaylistController.exists(playlistId))) return null;
    if (!Array.isArray(itemIds) || itemIds.some(id => typeof id !== "number")) throw new HttpError(400, "itemIds must be a list of item ids");
    return sequelize.transaction(async (transaction) => {
      const items = await SignagePlaylistItem.findAll({ where: { playlistId }, attributes: ["id"], transaction, lock: transaction.LOCK.UPDATE });
      const current = new Set(items.map(i => i.id));
      if (itemIds.length !== current.size || new Set(itemIds).size !== itemIds.length || itemIds.some(id => !current.has(id))) {
        throw new HttpError(409, "The playlist changed while you were editing it. Refresh and try again.");
      }
      await Promise.all(itemIds.map((id, position) => SignagePlaylistItem.update({ position }, { where: { id, playlistId }, transaction })));
      return true;
    });
  }
}
