import { Router } from "express";
import { noSessions } from "../../core/http/session.js";
import type { AuthModuleFactory } from "../index.js";

export const createAuthModule: AuthModuleFactory = () => ({
  router: Router(),
  sessionLoader: noSessions,
});
