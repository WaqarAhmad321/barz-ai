import { Router } from "express";
import type { ModuleRouterFactory } from "../index.js";

export const createDashboardRouter: ModuleRouterFactory = () => Router();
