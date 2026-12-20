import { createHash, randomBytes, randomInt } from "node:crypto";
import { Op, UniqueConstraintError } from "sequelize";
import { Screen, SignagePlaylist, SignageSchedule, sequelize } from "../models/index.js";
import { HttpError } from "../lib/http-error.js";
import { activeRule, localTime, type Rule } from "../lib/signage-schedule.js";
import StationController from "./StationController.js";
import SignagePlaylistController from "./SignagePlaylistController.js";

// No 0/O, 1/I/L: easy to read off a TV across a room.
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 6;
const CODE_TTL_MS = 15 * 60 * 1000;
const MAX_PENDING = 200;
const MAX_SCREENS = 500;
/** A screen checks in every minute; after this long without one it shows as offline. */
const ONLINE_MS = 3 * 60 * 1000;
const HEARTBEAT_WRITE_MS = 20 * 1000;
export const REFRESH_SECONDS = 60;

const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");
const newCode = () => Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join("");

function parseName(raw: unknown) {
  const name = typeof raw === "string" ? raw.trim() : "";
  if (!name) throw new HttpError(400, "Give the screen a name, e.g. Reception TV");
  if (name.length > 80) throw new HttpError(400, "Keep the name under 80 characters");
  return name;
}

async function parsePlaylistId(raw: unknown): Promise<number | null> {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < 1 || !(await SignagePlaylistController.exists(raw))) {
    throw new HttpError(400, "Choose an existing ad playlist");
  }
  return raw;
}

async function timezone() {
  return (await StationController.state()).timezone || "Africa/Lagos";
}

async function rules(): Promise<Rule[]> {
  return (await SignageSchedule.findAll()).map(r => r.get({ plain: true }) as Rule);
}

/** Which ad playlist this screen plays at `ms`, and why. */
function resolve(screen: Screen, all: Rule[], tz: string, ms: number) {
  const { weekday, minute } = localTime(ms, tz);
  const rule = activeRule(all, screen.id, weekday, minute);
  if (rule) return { playlistId: rule.playlistId, source: "schedule" as const, ruleId: rule.id };
  if (screen.defaultPlaylistId) return { playlistId: screen.defaultPlaylistId, source: "default" as const, ruleId: null };
  return null;
}

export default class ScreenController {
  /** A display opening the player asks for a pairing code. Its key is shown only to it, once. */
  static async requestPairing() {
    await Screen.destroy({ where: { status: "pending", codeExpiresAt: { [Op.lt]: new Date() } } });
    if ((await Screen.count({ where: { status: "pending" } })) >= MAX_PENDING) {
      throw new HttpError(503, "Too many screens are waiting to be paired. Try again in a few minutes.");
    }
    const deviceKey = randomBytes(32).toString("base64url");
    const expiresAt = new Date(Date.now() + CODE_TTL_MS);
    for (let attempt = 0; attempt < 8; attempt++) {
      const code = newCode();
      try {
        await Screen.create({ status: "pending", pairingCode: code, codeExpiresAt: expiresAt, deviceKeyHash: hashKey(deviceKey) });
        return { deviceKey, code, expiresAt };
      } catch (err) {
        if (!(err instanceof UniqueConstraintError)) throw err;
      }
    }
    throw new HttpError(503, "Couldn't create a pairing code. Try again.");
  }

  static async byKey(key: unknown) {
    if (typeof key !== "string" || key.length < 20 || key.length > 100) return null;
    return Screen.findOne({ where: { deviceKeyHash: hashKey(key) } });
  }

  /** What the player should show: its code while waiting, or that it's paired. */
  static status(screen: Screen) {
    if (screen.status === "paired") return { status: "paired" as const, name: screen.name };
    if (!screen.codeExpiresAt || screen.codeExpiresAt.getTime() < Date.now()) return { status: "expired" as const };
    return { status: "pending" as const, code: screen.pairingCode, expiresAt: screen.codeExpiresAt };
  }

  /** An admin types the code shown on a display to add it as a screen. */
  static async claim(input: { code: unknown; name: unknown; defaultPlaylistId?: unknown }) {
    const code = typeof input.code === "string" ? input.code.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
    if (code.length !== CODE_LENGTH) throw new HttpError(400, `Enter the ${CODE_LENGTH}-character code shown on the screen`);
    const name = parseName(input.name);
    const defaultPlaylistId = await parsePlaylistId(input.defaultPlaylistId);
    if ((await Screen.count({ where: { status: "paired" } })) >= MAX_SCREENS) throw new HttpError(400, `You can pair up to ${MAX_SCREENS} screens`);
    const [count, rows] = await Screen.update(
      { status: "paired", name, pairingCode: null, codeExpiresAt: null, pairedAt: new Date(), lastSeenAt: new Date(), defaultPlaylistId },
      { where: { status: "pending", pairingCode: code, codeExpiresAt: { [Op.gt]: new Date() } }, returning: true },
    );
    if (count === 0) throw new HttpError(404, "No screen is showing that code. Check it, or reload the screen to get a new one.");
    return (await ScreenController.list()).find(s => s.id === rows[0].id)!;
  }

  static async list() {
    const [screens, all, tz, playlists] = await Promise.all([
      Screen.findAll({ where: { status: "paired" }, order: [["name", "ASC"], ["id", "ASC"]] }),
      rules(),
      timezone(),
      SignagePlaylist.findAll({ attributes: ["id", "name"] }),
    ]);
    const names = new Map(playlists.map(p => [p.id, p.name]));
    const now = Date.now();
    return screens.map(s => {
      const playing = resolve(s, all, tz, now);
      return {
        id: s.id,
        name: s.name,
        online: !!s.lastSeenAt && now - s.lastSeenAt.getTime() < ONLINE_MS,
        lastSeenAt: s.lastSeenAt,
        pairedAt: s.pairedAt,
        defaultPlaylistId: s.defaultPlaylistId,
        playing: playing ? { playlistId: playing.playlistId, name: names.get(playing.playlistId) ?? "", source: playing.source } : null,
      };
    });
  }

  static async update(id: number, input: { name?: unknown; defaultPlaylistId?: unknown }) {
    const s = await Screen.findOne({ where: { id, status: "paired" } });
    if (!s) return null;
    if (input.name !== undefined) s.name = parseName(input.name);
    if (input.defaultPlaylistId !== undefined) s.defaultPlaylistId = await parsePlaylistId(input.defaultPlaylistId);
    await s.save();
    return (await ScreenController.list()).find(x => x.id === id)!;
  }

  /** Unpairs: the display goes back to showing a pairing code. Rules only for this screen go too. */
  static async remove(id: number) {
    return sequelize.transaction(async (transaction) => {
      const count = await Screen.destroy({ where: { id, status: "paired" }, transaction });
      if (count === 0) return false;
      await sequelize.query(
        `UPDATE signage_schedules SET screen_ids = array_remove(screen_ids, :id) WHERE :id = ANY(screen_ids);
         DELETE FROM signage_schedules WHERE screen_ids = '{}';`,
        { replacements: { id }, transaction },
      );
      return true;
    });
  }

  /** The player's regular check-in: what to play now. Also marks the screen as online. */
  static async content(screen: Screen) {
    const now = Date.now();
    if (!screen.lastSeenAt || now - screen.lastSeenAt.getTime() > HEARTBEAT_WRITE_MS) {
      await Screen.update({ lastSeenAt: new Date(now) }, { where: { id: screen.id } });
    }
    const playing = resolve(screen, await rules(), await timezone(), now);
    const playlist = playing ? await SignagePlaylist.findByPk(playing.playlistId) : null;
    return {
      screen: { id: screen.id, name: screen.name },
      playlist: playlist ? { id: playlist.id, name: playlist.name, source: playing!.source } : null,
      items: playlist ? await SignagePlaylistController.playable(playlist.id) : [],
      refreshSeconds: REFRESH_SECONDS,
    };
  }
}
