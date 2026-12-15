import { Router } from "express";
import { requireAuth, requirePermission } from "../middlewares/auth.js";
import { ListBlocklistAction } from "../actions/blocklist/ListBlocklistAction.js";
import { AddBlocklistEntryAction } from "../actions/blocklist/AddBlocklistEntryAction.js";
import { RemoveBlocklistEntryAction } from "../actions/blocklist/RemoveBlocklistEntryAction.js";

const router = Router();
const listeners = [requireAuth, requirePermission("listeners")];

// Blocked domains and emails apply to listener accounts only.
router.get("/admin/blocklist", ...listeners, ListBlocklistAction.handle);
router.post("/admin/blocklist", ...listeners, AddBlocklistEntryAction.handle);
router.delete("/admin/blocklist/:id", ...listeners, RemoveBlocklistEntryAction.handle);

export default router;
