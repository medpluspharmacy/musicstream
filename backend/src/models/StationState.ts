import { DataTypes, Model } from "sequelize";
import sequelize from "../db/sequelize.js";

export type StationSource = "playlist" | "azuracast";
/** all: the queue repeats; one: one item repeats; off: the queue plays once, then off air. */
export type LoopMode = "all" | "one" | "off";
export const LOOP_MODES: LoopMode[] = ["all", "one", "off"];

class StationState extends Model {
  declare id: number;
  declare isLive: boolean;
  declare startedAt: Date | null;
  declare source: StationSource;
  declare azuracastUrl: string | null;
  declare azuracastStation: string | null;
  declare azuracastApiKey: string | null;
  declare crossfadeSeconds: number;
  declare gapless: boolean;
  declare timezone: string;
  /** The station-local date (YYYY-MM-DD) whose programme started at started_at. */
  declare anchorDay: string | null;
  declare loopMode: LoopMode;
  /** The playlist item "one" repeats; null repeats the first item of the day. */
  declare repeatItemId: number | null;
  declare updatedAt: Date;
}

StationState.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true },
    isLive: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false, field: "is_live" },
    startedAt: { type: DataTypes.DATE, field: "started_at" },
    source: { type: DataTypes.STRING(16), allowNull: false, defaultValue: "playlist" },
    azuracastUrl: { type: DataTypes.STRING(500), field: "azuracast_url" },
    azuracastStation: { type: DataTypes.STRING(100), field: "azuracast_station" },
    azuracastApiKey: { type: DataTypes.TEXT, field: "azuracast_api_key" },
    crossfadeSeconds: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0, field: "crossfade_seconds" },
    gapless: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    timezone: { type: DataTypes.STRING(64), allowNull: false, defaultValue: "Africa/Lagos" },
    anchorDay: { type: DataTypes.STRING(10), field: "anchor_day" },
    loopMode: { type: DataTypes.STRING(8), allowNull: false, defaultValue: "all", field: "loop_mode" },
    repeatItemId: { type: DataTypes.INTEGER, field: "repeat_item_id" },
    updatedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: "updated_at" },
  },
  { sequelize, tableName: "station_state", timestamps: false }
);

export default StationState;
