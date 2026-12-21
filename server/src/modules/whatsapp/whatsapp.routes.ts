import { Router } from "express";
import { API_BASE_PATH, whatsappInboundMessage } from "@barz/shared";
import { methodNotAllowed } from "../../core/http/problem.js";
import { getRequestUser } from "../../core/http/session.js";
import { registerUserDataDeleter } from "../auth/user-data.js";
import type { CoreServices } from "../../app.js";
import { whatsappModule } from "./index.js";

const LINK_CODE_POLICY = { name: "whatsapp_link_code", limit: 5, window_ms: 60 * 60 * 1000 };

export interface WhatsappRouters {
  router: Router;
  integrations: Router;
}

export function createWhatsappModule(core: CoreServices): WhatsappRouters {
  const whatsapp = whatsappModule(core);
  registerUserDataDeleter(core, "whatsapp", (userId) => whatsapp.unlink(userId));
  core.events.setRecipientResolver((userId, event, data) =>
    whatsapp.eventRecipient(userId, event, data),
  );

  const codeLimit = core.rateLimit(LINK_CODE_POLICY, { key: (req) => getRequestUser(req).id });

  const router = Router();
  router
    .route("/me/whatsapp")
    .get(async (req, res) => {
      res.json(await whatsapp.getStatus(getRequestUser(req).id));
    })
    .delete(async (req, res) => {
      await whatsapp.unlink(getRequestUser(req).id);
      res.status(204).end();
    })
    .all(methodNotAllowed(["GET", "HEAD", "DELETE"]));
  router
    .route("/me/whatsapp/link-codes")
    .post(codeLimit, async (req, res) => {
      const code = await whatsapp.createLinkCode(getRequestUser(req).id);
      res.status(201).location(`${API_BASE_PATH}/me/whatsapp`).json(code);
    })
    .all(methodNotAllowed(["POST"]));

  // Mounted by core under /integrations behind the integration token.
  const integrations = Router();
  integrations
    .route("/whatsapp/messages")
    .post(async (req, res) => {
      res.json(await whatsapp.handleInbound(whatsappInboundMessage.parse(req.body)));
    })
    .all(methodNotAllowed(["POST"]));

  return { router, integrations };
}
