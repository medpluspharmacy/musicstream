import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import SignageScheduleController from "../../controllers/SignageScheduleController.js";
import { sendError } from "../../lib/http-error.js";

export class ListSignageSchedulesAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      res.json(await SignageScheduleController.list());
    } catch (err) {
      sendError(res, err, "GET /admin/signage/schedules");
    }
  }
}
