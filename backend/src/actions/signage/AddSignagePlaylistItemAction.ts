import { Request, Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import SignagePlaylistController from "../../controllers/SignagePlaylistController.js";
import { sendError } from "../../lib/http-error.js";
import { parseId } from "../../lib/params.js";

const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {});

export class AddSignagePlaylistItemAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const id = parseId(req.params.id);
      const b = body(req);
      const r = id && await SignagePlaylistController.addItem(id, { mediaId: b.mediaId, durationSeconds: b.durationSeconds });
      if (!r) { res.status(404).json({ error: "Playlist not found" }); return; }
      res.status(201).json(r);
    } catch (err) {
      sendError(res, err, "POST /admin/signage/playlists/:id/items");
    }
  }
}
