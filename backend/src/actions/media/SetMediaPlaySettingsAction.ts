import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import MediaController from "../../controllers/MediaController.js";
import { sendError } from "../../lib/http-error.js";
import { parseId } from "../../lib/params.js";

export class SetMediaPlaySettingsAction {
  static async handle(req: AuthRequest, res: Response): Promise<void> {
    try {
      const id = parseId(req.params.id);
      const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
      const updated = id && await MediaController.setPlaySettings(id, body, req.user!);
      if (!updated) { res.status(404).json({ error: "Media not found" }); return; }
      res.json(updated);
    } catch (err) {
      sendError(res, err, "PUT /admin/media/:id/play-settings");
    }
  }
}
