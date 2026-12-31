import path from "node:path";
import fsp from "node:fs/promises";
import { MediaFile, PlaylistItem, SignagePlaylistItem } from "../models/index.js";
import { AFTER_PLAY, AUDIO_KINDS, MAX_REPEAT, kindsFor, playSeconds, type AfterPlay, type MediaKind } from "../models/MediaFile.js";
import { HttpError } from "../lib/http-error.js";
import { logger } from "../lib/logger.js";
import { isMissingFileError } from "../lib/storage.js";
import { DEFAULT_SECONDS, normalizeWebPageUrl, sniffScreenFile } from "../lib/screen-media.js";
import StationController, { mediaStreamUrl } from "./StationController.js";
import StorageController from "./StorageController.js";

const MAX_DURATION_SECONDS = 24 * 60 * 60;
const HEALTH_CONCURRENCY = 6;

export interface UploadedFile {
  path: string;
  originalname: string;
  mimetype: string;
  size: number;
}

/** Whose library this is: the kinds their account manages. */
export type Viewer = { permissions: string[] };

const KIND_NAMES: Record<MediaKind, string> = { audio: "audio", video: "video", image: "images", document: "documents", webpage: "web pages" };

function assertKind(viewer: Viewer, kind: MediaKind) {
  if (!kindsFor(viewer.permissions).includes(kind)) {
    throw new HttpError(403, `Your account doesn't manage ${KIND_NAMES[kind]}. Ask the super admin to change your account type.`);
  }
}

/** Finds a media item the viewer may manage; other kinds look like they don't exist. */
async function findFor(viewer: Viewer, id: number) {
  const media = await MediaFile.findByPk(id);
  return media && kindsFor(viewer.permissions).includes(media.kind) ? media : null;
}

/** Works out what an uploaded file is. Audio and video need their length; images and PDFs are checked by their bytes. */
async function inspect(file: UploadedFile, rawDuration: unknown) {
  if (file.mimetype.startsWith("audio/") || file.mimetype.startsWith("video/")) {
    const durationSeconds = Number(rawDuration);
    if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || durationSeconds > MAX_DURATION_SECONDS) {
      throw new HttpError(400, "Could not read the media duration. Check the file plays in your browser.");
    }
    const kind: MediaKind = file.mimetype.startsWith("audio/") ? "audio" : "video";
    return { kind, mimeType: file.mimetype, ext: path.extname(file.originalname).toLowerCase(), durationSeconds };
  }
  const sniffed = await sniffScreenFile(file.path);
  if (!sniffed) throw new HttpError(400, "Upload audio, video, a JPEG, PNG, WebP or GIF image, or a PDF document");
  return { kind: sniffed.kind as MediaKind, mimeType: sniffed.mime, ext: sniffed.ext, durationSeconds: DEFAULT_SECONDS[sniffed.kind] };
}

async function store(file: UploadedFile, ext: string, mimeType: string) {
  try {
    const target = await StorageController.forUpload();
    return { storageKey: await target.storage.saveFromPath(file.path, ext, mimeType), storageBackendId: target.backendId };
  } catch (err) {
    // Usually wrong storage settings; say so instead of a bare "Server error".
    logger.error({ err }, "Couldn't save an upload to storage");
    throw new HttpError(502, "The file couldn't be saved to storage. A super admin should check Settings → Storage (use Test and save).");
  }
}

/** Records a missing or found-again file. The station re-plans around it without jumping. */
async function setMissing(media: MediaFile, missing: boolean) {
  if (!!media.missingAt === missing) return;
  await StationController.mutate(async () => {
    media.missingAt = missing ? new Date() : null;
    await media.save();
  });
}

export default class MediaController {
  static async listAll(viewer: Viewer) {
    const kinds = kindsFor(viewer.permissions);
    const [media, playlist, adItems] = await Promise.all([
      MediaFile.findAll({ where: { kind: kinds }, order: [["createdAt", "DESC"]] }),
      PlaylistItem.findAll({ attributes: ["mediaId"] }),
      SignagePlaylistItem.findAll({ attributes: ["mediaId"] }),
    ]);
    const inPlaylist = new Set(playlist.map(p => p.mediaId));
    const inAdPlaylist = new Set(adItems.map(p => p.mediaId));
    return media.map(m => ({
      id: m.id,
      title: m.title,
      kind: m.kind,
      provider: m.provider,
      mimeType: m.mimeType,
      sizeBytes: m.sizeBytes,
      durationSeconds: m.durationSeconds,
      originalName: m.originalName,
      createdAt: m.createdAt,
      inPlaylist: inPlaylist.has(m.id),
      inAdPlaylist: inAdPlaylist.has(m.id),
      missing: !!m.missingAt,
      ...MediaController.playSettings(m),
      url: m.url,
      streamUrl: m.storageKey ? mediaStreamUrl(m.id) : null,
    }));
  }

  static async create(file: UploadedFile, rawTitle: unknown, rawDuration: unknown, uploadedById: number, viewer: Viewer) {
    try {
      const { kind, mimeType, ext, durationSeconds } = await inspect(file, rawDuration);
      assertKind(viewer, kind);
      const title = (typeof rawTitle === "string" && rawTitle.trim())
        || path.basename(file.originalname, path.extname(file.originalname));
      const stored = await store(file, ext, mimeType);
      return await MediaFile.create({
        title, kind, mimeType, sizeBytes: file.size, durationSeconds, ...stored, originalName: file.originalname, uploadedById,
      });
    } finally {
      // No-op once the file has been moved into storage.
      await fsp.rm(file.path, { force: true });
    }
  }

  /**
   * Puts a new file into an existing item, e.g. one whose file went missing.
   * It keeps its title and its place in every playlist. Audio and video can
   * swap; other kinds must stay the same kind.
   */
  static async replaceFile(id: number, file: UploadedFile, rawDuration: unknown, viewer: Viewer) {
    try {
      const media = await findFor(viewer, id);
      if (!media) return null;
      if (media.kind === "webpage") throw new HttpError(400, "Web pages have an address, not a file. Edit the address instead.");
      const next = await inspect(file, rawDuration);
      const compatible = next.kind === media.kind || (AUDIO_KINDS.includes(next.kind) && AUDIO_KINDS.includes(media.kind));
      if (!compatible) throw new HttpError(400, `Replace it with the same kind of file (${KIND_NAMES[media.kind]}).`);
      assertKind(viewer, next.kind);
      const stored = await store(file, next.ext, next.mimeType);
      const old = { key: media.storageKey, backendId: media.storageBackendId };
      // A trim that no longer fits the new file is dropped.
      const trimFits = media.trimStartSeconds < next.durationSeconds - 1 && (media.trimEndSeconds ?? 0) <= next.durationSeconds;
      const trims = trimFits ? {} : { trimStartSeconds: 0, trimEndSeconds: null };
      // A new length changes the station's timing; re-plan without a jump.
      await StationController.mutate(async () => {
        Object.assign(media, {
          kind: next.kind, mimeType: next.mimeType, durationSeconds: next.durationSeconds, sizeBytes: file.size,
          originalName: file.originalname, missingAt: null, ...trims, ...stored,
        });
        await media.save();
      });
      if (old.key) {
        (await StorageController.forBackend(old.backendId)).remove(old.key).catch((err: unknown) => logger.warn({ err, mediaId: id }, "Couldn't remove the replaced file"));
      }
      return media;
    } finally {
      await fsp.rm(file.path, { force: true });
    }
  }

  /** How an item plays on the station, as the media list and settings show it. */
  static playSettings(m: MediaFile) {
    return {
      trimStartSeconds: m.trimStartSeconds,
      trimEndSeconds: m.trimEndSeconds,
      playSeconds: playSeconds(m),
      afterPlay: m.afterPlay,
      repeatCount: m.repeatCount,
    };
  }

  /**
   * Sets how an audio or video item plays on the station: which part of the
   * file plays, and what happens after it (continue, repeat, or stop the
   * station). The station re-plans around it without a jump.
   */
  static async setPlaySettings(id: number, input: Record<string, unknown>, viewer: Viewer) {
    const media = await findFor(viewer, id);
    if (!media) return null;
    if (!AUDIO_KINDS.includes(media.kind)) throw new HttpError(400, "Only audio and video have play settings. Set how long images and documents show in their ad playlist.");
    const duration = media.durationSeconds;
    const tenth = (n: number) => Math.round(n * 10) / 10;

    const rawStart = input.trimStartSeconds ?? 0;
    if (typeof rawStart !== "number" || !Number.isFinite(rawStart) || rawStart < 0) throw new HttpError(400, "Start must be 0 seconds or later");
    const start = tenth(rawStart);
    if (start > duration - 1) throw new HttpError(400, "Start must be at least 1 second before the end of the file");

    const rawEnd = input.trimEndSeconds ?? null;
    let end: number | null = null;
    if (rawEnd !== null) {
      if (typeof rawEnd !== "number" || !Number.isFinite(rawEnd)) throw new HttpError(400, "End must be a time in seconds, or empty to play to the end");
      end = tenth(rawEnd);
      if (end > duration + 0.05) throw new HttpError(400, `End can't be after the end of the file (${tenth(duration)} s)`);
      if (end - start < 1) throw new HttpError(400, "End must be at least 1 second after the start");
      if (end >= duration - 0.05) end = null; // The end of the file: keep "to the end".
    }

    const afterPlay = input.afterPlay ?? "next";
    if (!AFTER_PLAY.includes(afterPlay as AfterPlay)) throw new HttpError(400, "After it plays must be next, repeat or stop");
    let repeatCount = 1;
    if (afterPlay === "repeat") {
      const n = input.repeatCount;
      if (typeof n !== "number" || !Number.isInteger(n) || n < 2 || n > MAX_REPEAT) throw new HttpError(400, `Repeat it 2 to ${MAX_REPEAT} times`);
      repeatCount = n;
    }

    await StationController.mutate(async () => {
      Object.assign(media, { trimStartSeconds: start, trimEndSeconds: end, afterPlay, repeatCount });
      await media.save();
    });
    return { id: media.id, ...MediaController.playSettings(media) };
  }

  /** A web page to show on screens. It has an address instead of a file. */
  static async createWebPage(rawTitle: unknown, rawUrl: unknown, uploadedById: number, viewer: Viewer) {
    assertKind(viewer, "webpage");
    const url = normalizeWebPageUrl(rawUrl);
    const title = typeof rawTitle === "string" && rawTitle.trim() ? rawTitle.trim().slice(0, 200) : new URL(url).hostname;
    return MediaFile.create({
      title, kind: "webpage", mimeType: "text/html", sizeBytes: 0, durationSeconds: DEFAULT_SECONDS.webpage, url, uploadedById,
    });
  }

  /** Renames; for a web page, can also change its address. */
  static async update(id: number, input: { title?: unknown; url?: unknown }, viewer: Viewer) {
    const media = await findFor(viewer, id);
    if (!media) return null;
    if (input.title !== undefined) {
      if (typeof input.title !== "string" || !input.title.trim()) throw new HttpError(400, "Title is required");
      media.title = input.title.trim().slice(0, 200);
    }
    if (input.url !== undefined) {
      if (media.kind !== "webpage") throw new HttpError(400, "Only web pages have an address");
      media.url = normalizeWebPageUrl(input.url);
    }
    await media.save();
    return media;
  }

  static async delete(id: number, viewer: Viewer) {
    const media = await findFor(viewer, id);
    if (!media) return null;
    // Playlist rows cascade; re-anchor the station around the removal.
    await StationController.mutate(() => media.destroy());
    if (media.storageKey) {
      (await StorageController.forMedia(media)).remove(media.storageKey).catch((err: unknown) => logger.warn({ err, mediaId: id }, "Couldn't remove a deleted file"));
    }
    return true;
  }

  /**
   * Checks every file the viewer manages is still in storage, marks missing
   * ones (the station and screens skip them) and clears any that came back.
   * Also says whether new uploads go somewhere a redeploy will wipe.
   */
  static async health(viewer: Viewer) {
    const media = await MediaFile.findAll({ where: { kind: kindsFor(viewer.permissions) } });
    const files = media.filter(m => m.storageKey);
    const missing: number[] = [];
    let unknown = 0;
    let next = 0;
    await Promise.all(Array.from({ length: HEALTH_CONCURRENCY }, async () => {
      while (next < files.length) {
        const m = files[next++];
        try {
          await (await StorageController.forMedia(m)).size(m.storageKey!);
          await setMissing(m, false);
        } catch (err) {
          if (isMissingFileError(err)) { missing.push(m.id); await setMissing(m, true); }
          else unknown++; // Storage didn't answer: say nothing rather than guess.
        }
      }
    }));
    return { checked: files.length, missing, unreachable: unknown, storage: await StorageController.uploadRisk() };
  }

  static async openForStreaming(id: number) {
    const media = await MediaFile.findByPk(id);
    if (!media?.storageKey) return null;
    const storage = await StorageController.forMedia(media);
    try {
      const size = await storage.size(media.storageKey);
      await setMissing(media, false);
      return { media, storage, size };
    } catch (err) {
      if (!isMissingFileError(err)) throw err;
      logger.warn({ mediaId: media.id }, "Media file is missing from storage");
      await setMissing(media, true);
      throw new HttpError(410, "This file is missing from storage, for example because the server's disk was wiped by a redeploy. Use Replace file in the Media Library; it keeps its place in playlists.");
    }
  }
}
