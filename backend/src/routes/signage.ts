import { Router } from "express";
import { requireAuth, requirePermission } from "../middlewares/auth.js";
import { ListSignagePlaylistsAction } from "../actions/signage/ListSignagePlaylistsAction.js";
import { CreateSignagePlaylistAction } from "../actions/signage/CreateSignagePlaylistAction.js";
import { RenameSignagePlaylistAction } from "../actions/signage/RenameSignagePlaylistAction.js";
import { DeleteSignagePlaylistAction } from "../actions/signage/DeleteSignagePlaylistAction.js";
import { ListSignagePlaylistItemsAction } from "../actions/signage/ListSignagePlaylistItemsAction.js";
import { AddSignagePlaylistItemAction } from "../actions/signage/AddSignagePlaylistItemAction.js";
import { UpdateSignagePlaylistItemAction } from "../actions/signage/UpdateSignagePlaylistItemAction.js";
import { RemoveSignagePlaylistItemAction } from "../actions/signage/RemoveSignagePlaylistItemAction.js";
import { ReorderSignagePlaylistItemsAction } from "../actions/signage/ReorderSignagePlaylistItemsAction.js";
import { ListSignageSchedulesAction } from "../actions/signage/ListSignageSchedulesAction.js";
import { CreateSignageScheduleAction } from "../actions/signage/CreateSignageScheduleAction.js";
import { UpdateSignageScheduleAction } from "../actions/signage/UpdateSignageScheduleAction.js";
import { DeleteSignageScheduleAction } from "../actions/signage/DeleteSignageScheduleAction.js";
import { ReorderSignageSchedulesAction } from "../actions/signage/ReorderSignageSchedulesAction.js";
import { ListScreensAction } from "../actions/signage/ListScreensAction.js";
import { ClaimScreenAction } from "../actions/signage/ClaimScreenAction.js";
import { UpdateScreenAction } from "../actions/signage/UpdateScreenAction.js";
import { RemoveScreenAction } from "../actions/signage/RemoveScreenAction.js";
import { RequestScreenPairingAction } from "../actions/signage/RequestScreenPairingAction.js";
import { GetScreenStatusAction } from "../actions/signage/GetScreenStatusAction.js";
import { GetScreenContentAction } from "../actions/signage/GetScreenContentAction.js";

const router = Router();
const signage = [requireAuth, requirePermission("signage")];

router.get("/admin/signage/playlists", ...signage, ListSignagePlaylistsAction.handle);
router.post("/admin/signage/playlists", ...signage, CreateSignagePlaylistAction.handle);
router.patch("/admin/signage/playlists/:id", ...signage, RenameSignagePlaylistAction.handle);
router.delete("/admin/signage/playlists/:id", ...signage, DeleteSignagePlaylistAction.handle);
router.get("/admin/signage/playlists/:id/items", ...signage, ListSignagePlaylistItemsAction.handle);
router.post("/admin/signage/playlists/:id/items", ...signage, AddSignagePlaylistItemAction.handle);
router.put("/admin/signage/playlists/:id/items/order", ...signage, ReorderSignagePlaylistItemsAction.handle);
router.patch("/admin/signage/playlists/:id/items/:itemId", ...signage, UpdateSignagePlaylistItemAction.handle);
router.delete("/admin/signage/playlists/:id/items/:itemId", ...signage, RemoveSignagePlaylistItemAction.handle);

router.get("/admin/signage/schedules", ...signage, ListSignageSchedulesAction.handle);
router.post("/admin/signage/schedules", ...signage, CreateSignageScheduleAction.handle);
router.put("/admin/signage/schedules/order", ...signage, ReorderSignageSchedulesAction.handle);
router.patch("/admin/signage/schedules/:id", ...signage, UpdateSignageScheduleAction.handle);
router.delete("/admin/signage/schedules/:id", ...signage, DeleteSignageScheduleAction.handle);

router.get("/admin/signage/screens", ...signage, ListScreensAction.handle);
router.post("/admin/signage/screens", ...signage, ClaimScreenAction.handle);
router.patch("/admin/signage/screens/:id", ...signage, UpdateScreenAction.handle);
router.delete("/admin/signage/screens/:id", ...signage, RemoveScreenAction.handle);

// The display itself: no user account. It proves who it is with the random key
// it got when it asked for a pairing code, sent in the X-Screen-Key header.
router.post("/screen/pair", RequestScreenPairingAction.handle);
router.get("/screen/status", GetScreenStatusAction.handle);
router.get("/screen/content", GetScreenContentAction.handle);

export default router;
