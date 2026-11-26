import { Router } from "express";
import type { ModuleRouterFactory } from "../index.js";

// Every studio module shares one root Router, so a bare router.use() here runs on other
// modules' requests too: scope middleware per route or to a path prefix only this module serves.
export const createRecordingsRouter: ModuleRouterFactory = () => Router();
