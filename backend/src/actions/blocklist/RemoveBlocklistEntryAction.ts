import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import BlocklistController from "../../controllers/BlocklistController.js";
import { sendError } from "../../lib/http-error.js";
import { parseId } from "../../lib/params.js";

export class RemoveBlocklistEntryAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const id = parseId(req.params.id);
      if (!id || !(await BlocklistController.remove(id))) { res.status(404).json({ error: "Not on the blocklist" }); return; }
      res.json({ success: true });
    } catch (err) {
      sendError(res, err, "DELETE /admin/blocklist/:id");
    }
  }
}
