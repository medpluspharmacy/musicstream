import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import ScreenController from "../../controllers/ScreenController.js";
import { sendError } from "../../lib/http-error.js";
import { parseId } from "../../lib/params.js";

export class RemoveScreenAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const id = parseId(req.params.id);
      if (!id || !(await ScreenController.remove(id))) { res.status(404).json({ error: "Screen not found" }); return; }
      res.json({ success: true });
    } catch (err) {
      sendError(res, err, "DELETE /admin/signage/screens/:id");
    }
  }
}
