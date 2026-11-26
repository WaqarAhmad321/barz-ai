import { Router } from "express";
import type { ModuleRouterFactory } from "../index.js";

export const createMixRouter: ModuleRouterFactory = () => Router();
