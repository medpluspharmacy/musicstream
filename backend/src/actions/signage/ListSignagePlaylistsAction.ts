import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import SignagePlaylistController from "../../controllers/SignagePlaylistController.js";
import { sendError } from "../../lib/http-error.js";

export class ListSignagePlaylistsAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      res.json(await SignagePlaylistController.list());
    } catch (err) {
      sendError(res, err, "GET /admin/signage/playlists");
    }
  }
}
