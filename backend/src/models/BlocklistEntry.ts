import { DataTypes, Model } from "sequelize";
import sequelize from "../db/sequelize.js";
import type User from "./User.js";

export type BlockKind = "domain" | "email";

class BlocklistEntry extends Model {
  declare id: number;
  declare kind: BlockKind;
  declare value: string;
  declare reason: string | null;
  declare createdAt: Date;
  declare createdById: number | null;
  declare createdBy?: User | null;
}

BlocklistEntry.init(
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    kind: { type: DataTypes.STRING(8), allowNull: false },
    value: { type: DataTypes.STRING(254), allowNull: false },
    reason: { type: DataTypes.STRING(200) },
    createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW, field: "created_at" },
    createdById: { type: DataTypes.INTEGER, field: "created_by_id" },
  },
  { sequelize, tableName: "blocklist_entries", timestamps: false }
);

export default BlocklistEntry;
