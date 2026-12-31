import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import ScreenController from "../../controllers/ScreenController.js";
import { sendError } from "../../lib/http-error.js";

export class RequestScreenPairingAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      res.setHeader("Cache-Control", "no-store");
      res.status(201).json(await ScreenController.requestPairing());
    } catch (err) {
      sendError(res, err, "POST /screen/pair");
    }
  }
}
