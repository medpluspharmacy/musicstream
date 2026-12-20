import { DataTypes, Model } from "sequelize";
import sequelize from "../db/sequelize.js";

/** A rule: play `playlistId` on these screens, on these days, between these times. */
class SignageSchedule extends Model {
  declare id: number;
  declare playlistId: number;
  /** null means every screen. */
  declare screenIds: number[] | null;
  /** 0 = Sunday … 6 = Saturday, the day the window starts. */
  declare days: number[];
  declare startMinute: number;
  /** Exclusive; smaller than startMinute when the window runs past midnight. */
  declare endMinute: number;
  declare position: number;
  declare createdAt: Date;
}

SignageSchedule.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    playlistId: { type: DataTypes.INTEGER, allowNull: false, field: "playlist_id" },
    screenIds: { type: DataTypes.ARRAY(DataTypes.INTEGER), field: "screen_ids" },
    days: { type: DataTypes.ARRAY(DataTypes.SMALLINT), allowNull: false },
    startMinute: { type: DataTypes.SMALLINT, allowNull: false, field: "start_minute" },
    endMinute: { type: DataTypes.SMALLINT, allowNull: false, field: "end_minute" },
    position: { type: DataTypes.INTEGER, allowNull: false },
    createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: "created_at" },
  },
  { sequelize, tableName: "signage_schedules", timestamps: false }
);

export default SignageSchedule;
