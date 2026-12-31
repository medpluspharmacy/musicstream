import { Request, Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import ScreenController from "../../controllers/ScreenController.js";
import { sendError } from "../../lib/http-error.js";
import { parseId } from "../../lib/params.js";

const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {});

export class UpdateScreenAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const id = parseId(req.params.id);
      const b = body(req);
      const r = id && await ScreenController.update(id, { name: b.name, defaultPlaylistId: b.defaultPlaylistId });
      if (!r) { res.status(404).json({ error: "Screen not found" }); return; }
      res.json(r);
    } catch (err) {
      sendError(res, err, "PATCH /admin/signage/screens/:id");
    }
  }
}
