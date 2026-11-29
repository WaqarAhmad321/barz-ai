import type { RequestHandler } from "express";
import { profilePatch } from "@barz/shared";
import { getRequestUser } from "../../core/http/session.js";
import type { ProfileService } from "./profile.service.js";

export function createProfileController(profiles: ProfileService) {
  const get: RequestHandler = async (req, res) => {
    res.json(await profiles.getProfile(getRequestUser(req).id));
  };

  const update: RequestHandler = async (req, res) => {
    const user = getRequestUser(req);
    res.json(await profiles.updateProfile(user.id, profilePatch.parse(req.body)));
  };

  const uploadAvatar: RequestHandler = async (req, res) => {
    res.json(await profiles.replaceAvatar(getRequestUser(req).id, req));
  };

  const removeAvatar: RequestHandler = async (req, res) => {
    await profiles.removeAvatar(getRequestUser(req).id);
    res.status(204).end();
  };

  return { get, update, uploadAvatar, removeAvatar };
}
