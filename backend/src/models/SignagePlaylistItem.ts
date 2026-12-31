import { DataTypes, Model } from "sequelize";
import sequelize from "../db/sequelize.js";
import type MediaFile from "./MediaFile.js";

class SignagePlaylistItem extends Model {
  declare id: number;
  declare playlistId: number;
  declare mediaId: number;
  declare position: number;
  /** Seconds on screen; null plays a video to its end. */
  declare durationSeconds: number | null;
  declare media?: MediaFile;
}

SignagePlaylistItem.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    playlistId: { type: DataTypes.INTEGER, allowNull: false, field: "playlist_id" },
    mediaId: { type: DataTypes.INTEGER, allowNull: false, field: "media_id" },
    position: { type: DataTypes.INTEGER, allowNull: false },
    durationSeconds: { type: DataTypes.INTEGER, field: "duration_seconds" },
  },
  { sequelize, tableName: "signage_playlist_items", timestamps: false }
);

export default SignagePlaylistItem;
