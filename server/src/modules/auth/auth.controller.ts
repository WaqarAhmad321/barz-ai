import type { RequestHandler } from "express";
import {
  accountDeletionRequest,
  API_BASE_PATH,
  paginationQuery,
  passwordChange,
  passwordReset,
  passwordResetRequest,
  sessionParams,
  signInRequest,
  signUpRequest,
  verifyEmailRequest,
} from "@barz/shared";
import { parseParamsOrNotFound } from "../../core/http/params.js";
import { getRequestUser } from "../../core/http/session.js";
import type { AccountsService } from "./accounts.service.js";
import type { createDeletionService } from "./deletion.service.js";
import type { SessionsService } from "./sessions.service.js";

interface AuthServices {
  accounts: AccountsService;
  sessions: SessionsService;
  deletion: ReturnType<typeof createDeletionService>;
}

export function createAuthController({ accounts, sessions, deletion }: AuthServices) {
  const signUp: RequestHandler = async (req, res) => {
    await accounts.signUp(signUpRequest.parse(req.body));
    res.status(202).json({ status: "check_email" });
  };

  const verifyEmail: RequestHandler = async (req, res) => {
    await accounts.verifyEmail(verifyEmailRequest.parse(req.body).token);
    res.json({ email_verified: true });
  };

  const resendVerification: RequestHandler = async (req, res) => {
    res.status(202).json(await accounts.resendVerification(getRequestUser(req).id));
  };

  const signIn: RequestHandler = async (req, res) => {
    const { account, session_id } = await sessions.signIn(req, res, signInRequest.parse(req.body));
    res.status(201).location(`${API_BASE_PATH}/auth/sessions/${session_id}`).json(account);
  };
  
  const listSessions: RequestHandler = async (req, res) => {
    const user = getRequestUser(req);
    const query = paginationQuery.parse(req.query);
    res.json(await sessions.list(req, user.id, query.limit, query.cursor));
  };

  const signOut: RequestHandler = async (req, res) => {
    await sessions.signOut(req, res);
    res.status(204).end();
  };

  const endSession: RequestHandler = async (req, res) => {
    const user = getRequestUser(req);
    const { session_id } = parseParamsOrNotFound(sessionParams, req.params);
    await sessions.revoke(req, res, user.id, session_id);
    res.status(204).end();
  };

  const signOutEverywhere: RequestHandler = async (req, res) => {
    await sessions.signOutEverywhere(res, getRequestUser(req).id);
    res.status(204).end();
  };

  const requestPasswordReset: RequestHandler = async (req, res) => {
    await accounts.requestPasswordReset(passwordResetRequest.parse(req.body));
    res.status(202).json({ status: "check_email" });
  };

  const resetPassword: RequestHandler = async (req, res) => {
    await accounts.resetPassword(passwordReset.parse(req.body));
    res.status(204).end();
  };

  const currentAccount: RequestHandler = async (req, res) => {
    res.json(await accounts.currentAccount(getRequestUser(req).id));
  };

  const changePassword: RequestHandler = async (req, res) => {
    const user = getRequestUser(req);
    await accounts.changePassword(req, res, user.id, passwordChange.parse(req.body));
    res.status(204).end();
  };

  const deleteAccount: RequestHandler = async (req, res) => {
    const user = getRequestUser(req);
    await deletion.requestDeletion(res, user.id, accountDeletionRequest.parse(req.body).password);
    res.status(202).json({ status: "scheduled" });
  };

  return {
    signUp,
    verifyEmail,
    resendVerification,
    signIn,
    listSessions,
    signOut,
    endSession,
    signOutEverywhere,
    requestPasswordReset,
    resetPassword,
    currentAccount,
    changePassword,
    deleteAccount,
  };
}
