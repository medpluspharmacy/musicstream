import { Request, Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import SignageScheduleController from "../../controllers/SignageScheduleController.js";
import { sendError } from "../../lib/http-error.js";

const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {});

export class ReorderSignageSchedulesAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      await SignageScheduleController.reorder(body(req).ids);
      res.json({ success: true });
    } catch (err) {
      sendError(res, err, "PUT /admin/signage/schedules/order");
    }
  }
}
