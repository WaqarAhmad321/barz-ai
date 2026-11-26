import type { Request, RequestHandler, Response } from "express";
import { ForbiddenError, UnauthenticatedError } from "./errors.js";

export interface SessionUser {
  id: string;
  email_verified: boolean;
}

// Auth resolves the session cookie; core mounts the loader and keeps the result per request.
export type SessionLoader = (req: Request, res: Response) => Promise<SessionUser | null>;

export const noSessions: SessionLoader = () => Promise.resolve(null);

const sessionUsers = new WeakMap<Request, SessionUser>();

export function loadSession(loader: SessionLoader): RequestHandler {
  return async (req, res, next) => {
    const user = await loader(req, res);
    if (user !== null) {
      sessionUsers.set(req, user);
    }
    next();
  };
}

export function findRequestUser(req: Request): SessionUser | null {
  return sessionUsers.get(req) ?? null;
}

export function getRequestUser(req: Request): SessionUser {
  const user = sessionUsers.get(req);
  if (user === undefined) {
    throw new UnauthenticatedError();
  }
  return user;
}

export const requireUser: RequestHandler = (req, _res, next) => {
  getRequestUser(req);
  next();
};

export const requireVerifiedUser: RequestHandler = (req, _res, next) => {
  if (!getRequestUser(req).email_verified) {
    throw new ForbiddenError(
      "email_not_verified",
      "Verify your email to use the studio. Check your inbox for the link.",
    );
  }
  next();
};
