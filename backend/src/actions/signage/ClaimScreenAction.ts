import { Request, Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import ScreenController from "../../controllers/ScreenController.js";
import { sendError } from "../../lib/http-error.js";

const body = (req: Request): Record<string, unknown> => (req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {});

export class ClaimScreenAction {
  static async handle(req: AuthRequest, res: Response) {
    try {
      const b = body(req);
      res.status(201).json(await ScreenController.claim({ code: b.code, name: b.name, defaultPlaylistId: b.defaultPlaylistId }));
    } catch (err) {
      sendError(res, err, "POST /admin/signage/screens");
    }
  }
}
