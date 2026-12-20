import { Response } from "express";
import { AuthRequest } from "../../middlewares/auth.js";
import StorageController from "../../controllers/StorageController.js";
import { sendError } from "../../lib/http-error.js";

export class GetStorageMoveAction {
  static async handle(_req: AuthRequest, res: Response) {
    try {
      res.json(await StorageController.moveStatus());
    } catch (err) {
      sendError(res, err, "GET /admin/settings/storage/move");
    }
  }
}
