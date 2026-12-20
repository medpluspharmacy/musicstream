import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import SignagePlaylistController from "../../controllers/SignagePlaylistController.js";
import { sendError } from "../../lib/http-error.js";
import { parseId } from "../../lib/params.js";

export class RemoveSignagePlaylistItemAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const id = parseId(req.params.id), itemId = parseId(req.params.itemId);
      if (!id || !itemId || !(await SignagePlaylistController.removeItem(id, itemId))) { res.status(404).json({ error: "Item not found" }); return; }
      res.json({ success: true });
    } catch (err) {
      sendError(res, err, "DELETE /admin/signage/playlists/:id/items/:itemId");
    }
  }
}
