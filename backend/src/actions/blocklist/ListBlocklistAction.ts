import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import BlocklistController from "../../controllers/BlocklistController.js";
import { sendError } from "../../lib/http-error.js";

export class ListBlocklistAction {
  static async handle(_req: AuthRequest, res: Response) {
    try {
      res.json(await BlocklistController.list());
    } catch (err) {
      sendError(res, err, "GET /admin/blocklist");
    }
  }
}
