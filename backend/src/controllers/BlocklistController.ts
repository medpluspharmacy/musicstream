import { Op, UniqueConstraintError, col, fn, where, type WhereOptions } from "sequelize";
import { BlocklistEntry, User, sequelize } from "../models/index.js";
import { HttpError } from "../lib/http-error.js";
import { domainCandidates, matches, normalizeBlockValue } from "../lib/blocklist.js";
import { forget } from "../lib/presence.js";
import { ADMIN_ROLES } from "../middlewares/auth.js";

const MAX_ENTRIES = 1000;

type Actor = { id: number };

/** Listener accounts an entry applies to. Admin accounts are never blocked. */
function listenersMatching(entry: { kind: string; value: string }): WhereOptions {
  if (entry.kind === "email") return { role: "user", email: entry.value };
  const domain = fn("lower", fn("split_part", col("email"), "@", 2));
  // The domain is validated to letters, digits, dots and hyphens, so it has no LIKE wildcards.
  return {
    role: "user",
    [Op.or]: [where(domain, entry.value), where(domain, { [Op.like]: `%.${entry.value}` })],
  };
}

function view(e: BlocklistEntry, listeners: number) {
  return {
    id: e.id,
    kind: e.kind,
    value: e.value,
    reason: e.reason,
    createdAt: e.createdAt,
    createdBy: e.createdBy ? { id: e.createdBy.id, name: e.createdBy.name } : null,
    listeners,
  };
}

export default class BlocklistController {
  /** True when a listener with this email may not sign up, sign in or reset their password. */
  static async isBlocked(email: string) {
    const e = email.trim().toLowerCase();
    const count = await BlocklistEntry.count({
      where: { [Op.or]: [{ kind: "email", value: e }, { kind: "domain", value: domainCandidates(e) }] },
    });
    return count > 0;
  }

  /** Throws for a blocked listener account. Admin accounts pass. */
  static async assertNotBlocked(user: { role: string; email: string }) {
    if (ADMIN_ROLES.includes(user.role)) return;
    if (await BlocklistController.isBlocked(user.email)) {
      throw new HttpError(403, "This account has been blocked. Contact an administrator if you think this is a mistake.");
    }
  }

  static async list() {
    const rows = await BlocklistEntry.findAll({
      include: [{ model: User, as: "createdBy", attributes: ["id", "name"], required: false }],
      order: [["createdAt", "DESC"]],
    });
    const counts = await Promise.all(rows.map(r => User.count({ where: listenersMatching(r) })));
    return rows.map((r, i) => view(r, counts[i]));
  }

  /** Emails of listeners currently blocked, for marking them in the Listeners list. */
  static async blockedAmong(emails: string[]) {
    const entries = await BlocklistEntry.findAll({ attributes: ["kind", "value"] });
    return new Set(emails.filter(e => matches(e, entries)));
  }

  /**
   * Blocks a domain or email and signs out every listener it matches. Admin
   * accounts are left alone; they're managed under Admin team.
   */
  static async add(input: { kind: unknown; value: unknown; reason: unknown }, actor: Actor) {
    const { kind, value } = normalizeBlockValue(input.kind, input.value);
    const reason = typeof input.reason === "string" && input.reason.trim() ? input.reason.trim().slice(0, 200) : null;
    if (kind === "email") {
      const existing = await User.findOne({ where: { email: value }, attributes: ["role"] });
      if (existing && ADMIN_ROLES.includes(existing.role)) {
        throw new HttpError(400, "That's an admin account. Admins are managed under Admin team.");
      }
    }
    if ((await BlocklistEntry.count()) >= MAX_ENTRIES) throw new HttpError(400, `The blocklist is full (${MAX_ENTRIES} entries). Remove some first.`);

    const { entry, signedOut } = await sequelize.transaction(async (transaction) => {
      let entry: BlocklistEntry;
      try {
        entry = await BlocklistEntry.create({ kind, value, reason, createdById: actor.id }, { transaction });
      } catch (err) {
        if (err instanceof UniqueConstraintError) throw new HttpError(409, `${value} is already blocked`);
        throw err;
      }
      const affected = await User.findAll({ where: listenersMatching(entry), attributes: ["id"], transaction });
      if (affected.length) {
        await User.increment("tokenVersion", { where: { id: affected.map(u => u.id) }, transaction });
      }
      return { entry, signedOut: affected.map(u => u.id) };
    });
    signedOut.forEach(forget);
    return { ...view(entry, signedOut.length), signedOut: signedOut.length };
  }

  static async remove(id: number) {
    return (await BlocklistEntry.destroy({ where: { id } })) > 0;
  }
}
