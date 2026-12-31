import { Request, Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import SignagePlaylistController from "../../controllers/SignagePlaylistController.js";
import { sendError } from "../../lib/http-error.js";
import { parseId } from "../../lib/params.js";

const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {});

export class UpdateSignagePlaylistItemAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const id = parseId(req.params.id), itemId = parseId(req.params.itemId);
      const r = id && itemId && await SignagePlaylistController.updateItem(id, itemId, { durationSeconds: body(req).durationSeconds });
      if (!r) { res.status(404).json({ error: "Item not found" }); return; }
      res.json(r);
    } catch (err) {
      sendError(res, err, "PATCH /admin/signage/playlists/:id/items/:itemId");
    }
  }
}
