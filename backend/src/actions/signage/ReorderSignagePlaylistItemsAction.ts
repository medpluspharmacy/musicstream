import { Request, Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import SignagePlaylistController from "../../controllers/SignagePlaylistController.js";
import { sendError } from "../../lib/http-error.js";
import { parseId } from "../../lib/params.js";

const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {});

export class ReorderSignagePlaylistItemsAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const id = parseId(req.params.id);
      if (!id || !(await SignagePlaylistController.reorder(id, body(req).itemIds))) { res.status(404).json({ error: "Playlist not found" }); return; }
      res.json({ success: true });
    } catch (err) {
      sendError(res, err, "PUT /admin/signage/playlists/:id/items/order");
    }
  }
}
