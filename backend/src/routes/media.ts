import { Router } from "express";
import { requireAuth, requireAnyPermission } from "../middlewares/auth.js";
import { ListMediaAction } from "../actions/media/ListMediaAction.js";
import { UploadMediaAction } from "../actions/media/UploadMediaAction.js";
import { UpdateMediaAction } from "../actions/media/UpdateMediaAction.js";
import { DeleteMediaAction } from "../actions/media/DeleteMediaAction.js";
import { StreamMediaAction } from "../actions/media/StreamMediaAction.js";
import { AddWebPageAction } from "../actions/media/AddWebPageAction.js";
import { ReplaceMediaFileAction } from "../actions/media/ReplaceMediaFileAction.js";
import { MediaHealthAction } from "../actions/media/MediaHealthAction.js";

const router = Router();
// The library is shared by the music station and the screens.
const library = [requireAuth, requireAnyPermission("station", "signage")];

router.get("/admin/media", ...library, ListMediaAction.handle);
router.post("/admin/media", ...library, UploadMediaAction.handle);
router.get("/admin/media/health", ...library, MediaHealthAction.handle);
router.post("/admin/media/webpage", ...library, AddWebPageAction.handle);
router.post("/admin/media/:id/file", ...library, ReplaceMediaFileAction.handle);
router.patch("/admin/media/:id", ...library, UpdateMediaAction.handle);
router.delete("/admin/media/:id", ...library, DeleteMediaAction.handle);
// Authorised by the signed token in the URL (media elements can't send headers).
router.get("/media/:id/stream", StreamMediaAction.handle);

export default router;
