import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import MediaController from "../../controllers/MediaController.js";
import { sendError } from "../../lib/http-error.js";

export class AddWebPageAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const { title, url } = req.body ?? {};
      res.status(201).json(await MediaController.createWebPage(title, url, req.user!.id, req.user!));
    } catch (err) {
      sendError(res, err, "POST /admin/media/webpage");
    }
  }
}
