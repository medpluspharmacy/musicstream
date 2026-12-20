import { Screen, SignagePlaylist, SignageSchedule, sequelize } from "../models/index.js";
import { HttpError } from "../lib/http-error.js";
import { parseRuleInput } from "../lib/signage-schedule.js";
import StationController from "./StationController.js";

const MAX_RULES = 200;

function view(r: SignageSchedule, playlistName: string | undefined) {
  return {
    id: r.id,
    playlistId: r.playlistId,
    playlistName: playlistName ?? "",
    screenIds: r.screenIds,
    days: r.days.map(Number),
    startMinute: r.startMinute,
    endMinute: r.endMinute,
    position: r.position,
  };
}

/** Checks the playlist and screens named by a rule exist. */
async function validated(input: Record<string, unknown>) {
  const rule = parseRuleInput(input);
  if (!(await SignagePlaylist.count({ where: { id: rule.playlistId } }))) throw new HttpError(400, "Choose an existing ad playlist");
  if (rule.screenIds) {
    const found = await Screen.count({ where: { id: rule.screenIds, status: "paired" } });
    if (found !== rule.screenIds.length) throw new HttpError(400, "One of the chosen screens no longer exists. Refresh and try again.");
  }
  return rule;
}

export default class SignageScheduleController {
  static async list() {
    const [rows, playlists, state] = await Promise.all([
      SignageSchedule.findAll({ order: [["position", "ASC"], ["id", "ASC"]] }),
      SignagePlaylist.findAll({ attributes: ["id", "name"] }),
      StationController.state(),
    ]);
    const names = new Map(playlists.map(p => [p.id, p.name]));
    return { timezone: state.timezone, rules: rows.map(r => view(r, names.get(r.playlistId))) };
  }

  static async create(input: Record<string, unknown>) {
    const rule = await validated(input);
    return sequelize.transaction(async (transaction) => {
      if ((await SignageSchedule.count({ transaction })) >= MAX_RULES) throw new HttpError(400, `You can have up to ${MAX_RULES} schedule rules`);
      const max = (await SignageSchedule.max("position", { transaction })) as number | null;
      const row = await SignageSchedule.create({ ...rule, position: (max ?? -1) + 1 }, { transaction });
      return view(row, (await SignagePlaylist.findByPk(rule.playlistId, { transaction }))?.name);
    });
  }

  static async update(id: number, input: Record<string, unknown>) {
    const row = await SignageSchedule.findByPk(id);
    if (!row) return null;
    const rule = await validated(input);
    await row.update(rule);
    return view(row, (await SignagePlaylist.findByPk(rule.playlistId))?.name);
  }

  static async remove(id: number) {
    return (await SignageSchedule.destroy({ where: { id } })) > 0;
  }

  /** `ids` must list every rule exactly once, highest priority first. */
  static async reorder(ids: unknown) {
    if (!Array.isArray(ids) || ids.some(id => typeof id !== "number")) throw new HttpError(400, "ids must be a list of rule ids");
    return sequelize.transaction(async (transaction) => {
      const rows = await SignageSchedule.findAll({ attributes: ["id"], transaction, lock: transaction.LOCK.UPDATE });
      const current = new Set(rows.map(r => r.id));
      if (ids.length !== current.size || new Set(ids).size !== ids.length || ids.some(id => !current.has(id))) {
        throw new HttpError(409, "The schedule changed while you were editing it. Refresh and try again.");
      }
      await Promise.all(ids.map((id, position) => SignageSchedule.update({ position }, { where: { id }, transaction })));
      return true;
    });
  }
}
