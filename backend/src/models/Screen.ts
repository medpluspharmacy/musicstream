import { DataTypes, Model } from "sequelize";
import sequelize from "../db/sequelize.js";

export type ScreenStatus = "pending" | "paired";

class Screen extends Model {
  // The device key hash and pairing code never leave the server in admin responses.
  toJSON() {
    const { deviceKeyHash: _h, pairingCode: _c, codeExpiresAt: _e, ...rest } = super.toJSON() as Record<string, unknown>;
    return rest;
  }

  declare id: number;
  declare name: string | null;
  declare status: ScreenStatus;
  declare pairingCode: string | null;
  declare codeExpiresAt: Date | null;
  declare deviceKeyHash: string;
  declare defaultPlaylistId: number | null;
  declare lastSeenAt: Date | null;
  declare pairedAt: Date | null;
  declare createdAt: Date;
}

Screen.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING(80) },
    status: { type: DataTypes.STRING(8), allowNull: false, defaultValue: "pending" },
    pairingCode: { type: DataTypes.STRING(8), field: "pairing_code" },
    codeExpiresAt: { type: DataTypes.DATE, field: "code_expires_at" },
    deviceKeyHash: { type: DataTypes.CHAR(64), allowNull: false, field: "device_key_hash" },
    defaultPlaylistId: { type: DataTypes.INTEGER, field: "default_playlist_id" },
    lastSeenAt: { type: DataTypes.DATE, field: "last_seen_at" },
    pairedAt: { type: DataTypes.DATE, field: "paired_at" },
    createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: "created_at" },
  },
  { sequelize, tableName: "screens", timestamps: false }
);

export default Screen;
