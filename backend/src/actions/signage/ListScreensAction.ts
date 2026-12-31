import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import ScreenController from "../../controllers/ScreenController.js";
import { sendError } from "../../lib/http-error.js";

export class ListScreensAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      res.json(await ScreenController.list());
    } catch (err) {
      sendError(res, err, "GET /admin/signage/screens");
    }
  }
}
