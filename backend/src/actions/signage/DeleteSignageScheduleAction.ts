import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import SignageScheduleController from "../../controllers/SignageScheduleController.js";
import { sendError } from "../../lib/http-error.js";
import { parseId } from "../../lib/params.js";

export class DeleteSignageScheduleAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const id = parseId(req.params.id);
      if (!id || !(await SignageScheduleController.remove(id))) { res.status(404).json({ error: "Rule not found" }); return; }
      res.json({ success: true });
    } catch (err) {
      sendError(res, err, "DELETE /admin/signage/schedules/:id");
    }
  }
}
