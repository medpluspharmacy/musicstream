import { Request, Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import SignagePlaylistController from "../../controllers/SignagePlaylistController.js";
import { sendError } from "../../lib/http-error.js";

const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {});

export class CreateSignagePlaylistAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      res.status(201).json(await SignagePlaylistController.create(body(req).name));
    } catch (err) {
      sendError(res, err, "POST /admin/signage/playlists");
    }
  }
}
