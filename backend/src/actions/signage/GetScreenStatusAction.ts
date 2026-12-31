import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import ScreenController from "../../controllers/ScreenController.js";
import { sendError } from "../../lib/http-error.js";

export class GetScreenStatusAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const screen = await ScreenController.byKey(req.get("x-screen-key"));
      res.setHeader("Cache-Control", "no-store");
      if (!screen) { res.status(401).json({ error: "This screen isn't paired", reason: "unpaired" }); return; }
      res.json(ScreenController.status(screen));
    } catch (err) {
      sendError(res, err, "GET /screen/status");
    }
  }
}
