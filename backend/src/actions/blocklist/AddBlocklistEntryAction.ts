import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import BlocklistController from "../../controllers/BlocklistController.js";
import { sendError } from "../../lib/http-error.js";

export class AddBlocklistEntryAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const { kind, value, reason } = req.body ?? {};
      res.status(201).json(await BlocklistController.add({ kind, value, reason }, req.user!));
    } catch (err) {
      sendError(res, err, "POST /admin/blocklist");
    }
  }
}
