import type { RequestHandler } from "express";
import {
  API_BASE_PATH,
  draftSaveRequest,
  historyQuery,
  paginationQuery,
  restoreRequest,
  songCreateRequest,
  songListQuery,
  songParams,
  songPatchRequest,
  versionCreateRequest,
  versionParams,
  versionPatchRequest,
} from "@barz/shared";
import { getRequestUser } from "../../core/http/session.js";
import { parseParamsOrNotFound } from "../../core/http/params.js";
import type { SongsModule } from "./index.js";

export function createSongsController(module: SongsModule) {
  const { songs, versions, history } = module;

  const songIdOf = (params: unknown) => parseParamsOrNotFound(songParams, params).song_id;

  const list: RequestHandler = async (req, res) => {
    res.json(await songs.list(getRequestUser(req).id, songListQuery.parse(req.query)));
  };

  const create: RequestHandler = async (req, res) => {
    const song = await songs.create(
      getRequestUser(req).id,
      songCreateRequest.parse(req.body ?? {}),
    );
    res.status(201).location(`${API_BASE_PATH}/songs/${song.id}`).json(song);
  };

  const get: RequestHandler = async (req, res) => {
    res.json(await songs.get(getRequestUser(req).id, songIdOf(req.params)));
  };

  const update: RequestHandler = async (req, res) => {
    const songId = songIdOf(req.params);
    res.json(await songs.update(getRequestUser(req).id, songId, songPatchRequest.parse(req.body)));
  };

  const remove: RequestHandler = async (req, res) => {
    await songs.remove(getRequestUser(req).id, songIdOf(req.params));
    res.status(204).end();
  };

  const copy: RequestHandler = async (req, res) => {
    const song = await songs.copy(getRequestUser(req).id, songIdOf(req.params));
    res.status(201).location(`${API_BASE_PATH}/songs/${song.id}`).json(song);
  };

  const getDraft: RequestHandler = async (req, res) => {
    res.json(await songs.getDraftState(getRequestUser(req).id, songIdOf(req.params)));
  };

  const saveDraft: RequestHandler = async (req, res) => {
    const songId = songIdOf(req.params);
    res.json(
      await songs.saveDraft(getRequestUser(req).id, songId, draftSaveRequest.parse(req.body)),
    );
  };

  const listVersions: RequestHandler = async (req, res) => {
    const songId = songIdOf(req.params);
    const query = paginationQuery.parse(req.query);
    res.json(await versions.list(getRequestUser(req).id, songId, query.limit, query.cursor));
  };

  const createVersion: RequestHandler = async (req, res) => {
    const songId = songIdOf(req.params);
    const body = versionCreateRequest.parse(req.body);
    const version = await versions.create(getRequestUser(req).id, songId, body);
    res
      .status(201)
      .location(`${API_BASE_PATH}/songs/${songId}/versions/${version.id}`)
      .json(version);
  };

  const getVersion: RequestHandler = async (req, res) => {
    const { song_id, version_id } = parseParamsOrNotFound(versionParams, req.params);
    res.json(await versions.get(getRequestUser(req).id, song_id, version_id));
  };

  const renameVersion: RequestHandler = async (req, res) => {
    const { song_id, version_id } = parseParamsOrNotFound(versionParams, req.params);
    const body = versionPatchRequest.parse(req.body);
    res.json(await versions.rename(getRequestUser(req).id, song_id, version_id, body.name));
  };

  const deleteVersion: RequestHandler = async (req, res) => {
    const { song_id, version_id } = parseParamsOrNotFound(versionParams, req.params);
    await versions.remove(getRequestUser(req).id, song_id, version_id);
    res.status(204).end();
  };

  const restore: RequestHandler = async (req, res) => {
    const { song_id, version_id } = parseParamsOrNotFound(versionParams, req.params);
    const body = restoreRequest.parse(req.body);
    res.json(
      await versions.restore(getRequestUser(req).id, song_id, version_id, body.base_revision),
    );
  };

  const getHistory: RequestHandler = async (req, res) => {
    const songId = songIdOf(req.params);
    res.json(await history.history(getRequestUser(req).id, songId, historyQuery.parse(req.query)));
  };

  return {
    list,
    create,
    get,
    update,
    remove,
    copy,
    getDraft,
    saveDraft,
    listVersions,
    createVersion,
    getVersion,
    renameVersion,
    deleteVersion,
    restore,
    getHistory,
  };
}
