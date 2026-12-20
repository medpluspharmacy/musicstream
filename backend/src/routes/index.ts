import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import dashboardRouter from "./dashboard";
import listenersRouter from "./listeners";
import mediaRouter from "./media";
import stationRouter from "./station";
import integrationsRouter from "./integrations";
import teamRouter from "./team";
import settingsRouter from "./settings";
import brandingRouter from "./branding";
import passwordResetsRouter from "./password-resets";
import playlistsRouter from "./playlists";
import blocklistRouter from "./blocklist";
import signageRouter from "./signage";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use(dashboardRouter);
router.use(listenersRouter);
router.use(mediaRouter);
router.use(stationRouter);
router.use(integrationsRouter);
router.use(teamRouter);
router.use(settingsRouter);
router.use(brandingRouter);
router.use(passwordResetsRouter);
router.use(playlistsRouter);
router.use(blocklistRouter);
router.use(signageRouter);

export default router;
