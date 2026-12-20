import { Request, Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import SignageScheduleController from "../../controllers/SignageScheduleController.js";
import { sendError } from "../../lib/http-error.js";

const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {});

export class CreateSignageScheduleAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      res.status(201).json(await SignageScheduleController.create(body(req)));
    } catch (err) {
      sendError(res, err, "POST /admin/signage/schedules");
    }
  }
}
