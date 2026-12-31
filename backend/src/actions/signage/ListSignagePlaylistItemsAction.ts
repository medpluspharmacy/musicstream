import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import SignagePlaylistController from "../../controllers/SignagePlaylistController.js";
import { sendError } from "../../lib/http-error.js";
import { parseId } from "../../lib/params.js";

export class ListSignagePlaylistItemsAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const id = parseId(req.params.id);
      if (!id || !(await SignagePlaylistController.exists(id))) { res.status(404).json({ error: "Playlist not found" }); return; }
      res.json(await SignagePlaylistController.items(id));
    } catch (err) {
      sendError(res, err, "GET /admin/signage/playlists/:id/items");
    }
  }
}
