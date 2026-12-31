import { DataTypes, Model } from "sequelize";
import sequelize from "../db/sequelize.js";

export type MediaKind = "audio" | "video" | "image" | "document" | "webpage";
/** Kinds that can play on the music station. */
export const AUDIO_KINDS: MediaKind[] = ["audio", "video"];
/** Kinds that can play on screens. */
export const SCREEN_KINDS: MediaKind[] = ["image", "video", "document", "webpage"];

/**
 * Which kinds an admin may see and manage in the media library: music admins
 * (station) get audio and video, screen admins (signage) get what screens show.
 */
export function kindsFor(permissions: string[]): MediaKind[] {
  const kinds = new Set<MediaKind>();
  if (permissions.includes("station")) AUDIO_KINDS.forEach(k => kinds.add(k));
  if (permissions.includes("signage")) SCREEN_KINDS.forEach(k => kinds.add(k));
  return [...kinds];
}

class MediaFile extends Model {
  // Where a file is stored is the server's business, not part of the API.
  toJSON() {
    const { storageKey: _key, storageBackendId: _backend, ...rest } = super.toJSON() as Record<string, unknown>;
    return rest;
  }

  declare id: number;
  declare title: string;
  declare kind: MediaKind;
  declare provider: string;
  declare providerRef: string | null;
  declare mimeType: string;
  declare sizeBytes: number;
  declare durationSeconds: number;
  /** Web pages only: the address shown on screen. */
  declare url: string | null;
  declare storageKey: string | null;
  declare storageBackendId: number | null;
  declare originalName: string | null;
  /** When the file was found missing from storage; null while it's there. */
  declare missingAt: Date | null;
  declare uploadedById: number | null;
  declare createdAt: Date;
}

MediaFile.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    title: { type: DataTypes.TEXT, allowNull: false },
    kind: { type: DataTypes.TEXT, allowNull: false },
    provider: { type: DataTypes.TEXT, allowNull: false, defaultValue: "upload" },
    providerRef: { type: DataTypes.TEXT, field: "provider_ref" },
    mimeType: { type: DataTypes.TEXT, allowNull: false, field: "mime_type" },
    // BIGINT comes back from pg as a string; expose it as a number.
    sizeBytes: {
      type: DataTypes.BIGINT, allowNull: false, defaultValue: 0, field: "size_bytes",
      get() { return Number(this.getDataValue("sizeBytes")); },
    },
    durationSeconds: { type: DataTypes.DOUBLE, allowNull: false, field: "duration_seconds" },
    url: { type: DataTypes.TEXT },
    storageKey: { type: DataTypes.TEXT, field: "storage_key" },
    storageBackendId: { type: DataTypes.INTEGER, field: "storage_backend_id" },
    originalName: { type: DataTypes.TEXT, field: "original_name" },
    missingAt: { type: DataTypes.DATE, field: "missing_at" },
    uploadedById: { type: DataTypes.INTEGER, field: "uploaded_by_id" },
    createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: "created_at" },
  },
  { sequelize, tableName: "media_files", timestamps: false }
);

export default MediaFile;
