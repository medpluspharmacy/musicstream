import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import StationController from "../../controllers/StationController.js";
import { LOOP_MODES, type LoopMode } from "../../models/StationState.js";
import { sendError } from "../../lib/http-error.js";

export class SetLoopModeAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const mode = req.body?.mode;
      if (!LOOP_MODES.includes(mode)) {
        res.status(400).json({ error: "mode must be all, one or off" });
        return;
      }
      res.json(await StationController.setLoopMode(mode as LoopMode));
    } catch (err) {
      sendError(res, err, "PUT /admin/station/loop");
    }
  }
}
