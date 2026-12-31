import { DataTypes, Model } from "sequelize";
import sequelize from "../db/sequelize.js";

/** An advert playlist for screens (separate from the music station's playlists). */
class SignagePlaylist extends Model {
  declare id: number;
  declare name: string;
  declare createdAt: Date;
}

SignagePlaylist.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING(80), allowNull: false },
    createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: "created_at" },
  },
  { sequelize, tableName: "signage_playlists", timestamps: false }
);

export default SignagePlaylist;
