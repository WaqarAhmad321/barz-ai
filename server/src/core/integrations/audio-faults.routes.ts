import { Router } from "express";
import { audioFaultRequest } from "@barz/shared";
import { methodNotAllowed } from "../http/problem.js";
import { getRequestUser } from "../http/session.js";
import type { AudioFaults } from "./audio-faults.js";

export function createAudioFaultsRouter(faults: AudioFaults): Router {
  const router = Router();
  router
    .route("/test/audio-faults")
    .post((req, res) => {
      const user = getRequestUser(req);
      const { mode, count } = audioFaultRequest.parse(req.body);
      faults.arm(user.id, mode, count);
      res.status(204).end();
    })
    .delete((req, res) => {
      faults.clear(getRequestUser(req).id);
      res.status(204).end();
    })
    .all(methodNotAllowed(["POST", "DELETE"]));
  return router;
}
