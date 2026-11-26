import type { Request, Response } from "express";
import type { FileKind, UploadKind } from "@barz/shared";
import type { Clock } from "../clock.js";
import { NotFoundError, PayloadTooLargeError } from "../http/errors.js";
import type { Logger } from "../logger.js";
import type { Storage } from "../storage/storage.js";
import type { FileRecord, FilesRepository, NewFileRecord } from "./files.repository.js";
import { wouldExceedQuota } from "./quota.js";
import { sendStoredFile, type SendFileOptions } from "./send-file.js";
import { receiveUpload, type ReceivedUpload } from "./upload.js";

export interface StoreBufferMeta {
  mime: string;
  ext: string;
  download_name?: string | null;
  duration_ms?: number | null;
}

export interface FilesService {
  receiveUpload(req: Request, ownerId: string, kind: UploadKind): Promise<ReceivedUpload>;
  storeUpload(ownerId: string, received: ReceivedUpload): Promise<FileRecord>;
  discardUpload(received: ReceivedUpload): Promise<void>;
  storeBuffer(
    ownerId: string,
    kind: FileKind,
    buffer: Buffer,
    meta: StoreBufferMeta,
  ): Promise<FileRecord>;
  createFileRecord(ownerId: string, input: NewFileRecord): Promise<FileRecord>;
  getFileForOwner(ownerId: string, fileId: string): Promise<FileRecord | null>;
  sendFile(
    req: Request,
    res: Response,
    ownerId: string,
    fileId: string,
    options?: SendFileOptions,
  ): Promise<void>;
  checkQuota(ownerId: string, bytes: number): Promise<void>;
  usedBytes(ownerId: string): Promise<number>;
  deleteFileForOwner(ownerId: string, fileId: string): Promise<boolean>;
  deleteAllForUser(ownerId: string): Promise<void>;
}

export interface FilesServiceDeps {
  repository: FilesRepository;
  storage: Storage;
  clock: Clock;
  logger: Logger;
  quotaBytes: number;
}

export function createFilesService(deps: FilesServiceDeps): FilesService {
  const { repository, storage, clock, logger, quotaBytes } = deps;

  async function checkQuota(ownerId: string, bytes: number): Promise<void> {
    const used = await repository.sumBytesForOwner(ownerId);
    if (wouldExceedQuota(used, bytes, quotaBytes)) {
      throw new PayloadTooLargeError(
        "quota_exceeded",
        "Your studio storage is full. Delete takes, beats or renders you no longer need, then try again.",
      );
    }
  }

  async function unlinkQuietly(fileId: string, key: string): Promise<void> {
    try {
      await storage.delete(key);
    } catch (error) {
      logger.error({ err: error, file_id: fileId }, "deleting a stored file failed");
    }
  }

  async function recordStoredFile(ownerId: string, input: NewFileRecord): Promise<FileRecord> {
    try {
      return await repository.create(ownerId, input, clock.now());
    } catch (error) {
      await storage.delete(input.storage_key);
      throw error;
    }
  }

  return {
    receiveUpload(req, ownerId, kind) {
      return receiveUpload({ storage, checkQuota }, req, ownerId, kind);
    },

    async storeUpload(ownerId, received) {
      try {
        await checkQuota(ownerId, received.bytes);
      } catch (error) {
        await storage.deleteTemp(received.temp_path);
        throw error;
      }
      const key = storage.newKey(received.kind, received.ext);
      await storage.moveIn(received.temp_path, key);
      return recordStoredFile(ownerId, {
        kind: received.kind,
        storage_key: key,
        mime: received.mime,
        ext: received.ext,
        bytes: received.bytes,
        sha256: received.sha256,
        download_name: received.download_name,
      });
    },

    discardUpload(received) {
      return storage.deleteTemp(received.temp_path);
    },

    async storeBuffer(ownerId, kind, buffer, meta) {
      await checkQuota(ownerId, buffer.length);
      const key = storage.newKey(kind, meta.ext);
      const stored = await storage.put(key, buffer);
      return recordStoredFile(ownerId, {
        kind,
        storage_key: key,
        mime: meta.mime,
        ext: meta.ext,
        bytes: stored.bytes,
        sha256: stored.sha256,
        duration_ms: meta.duration_ms ?? null,
        download_name: meta.download_name ?? null,
      });
    },

    async createFileRecord(ownerId, input) {
      const info = await storage.stat(input.storage_key);
      if (info?.bytes !== input.bytes) {
        throw new Error(
          `Storage has no file of ${String(input.bytes)} bytes at the key to register.`,
        );
      }
      return repository.create(ownerId, input, clock.now());
    },

    getFileForOwner(ownerId, fileId) {
      return repository.findForOwner(ownerId, fileId);
    },

    async sendFile(req, res, ownerId, fileId, options = {}) {
      const file = await repository.findForOwner(ownerId, fileId);
      if (file === null) {
        throw new NotFoundError();
      }
      const info = await storage.stat(file.storage_key);
      if (info === null) {
        logger.error({ file_id: file.id }, "a file record points at a missing stored file");
        throw new NotFoundError();
      }
      await sendStoredFile({ storage, req, res, file, options });
    },

    checkQuota,

    usedBytes(ownerId) {
      return repository.sumBytesForOwner(ownerId);
    },

    async deleteFileForOwner(ownerId, fileId) {
      const deleted = await repository.deleteForOwner(ownerId, fileId);
      if (deleted === null) {
        return false;
      }
      await unlinkQuietly(deleted.id, deleted.storage_key);
      return true;
    },

    async deleteAllForUser(ownerId) {
      for (;;) {
        const batch = await repository.batchForOwner(ownerId);
        if (batch.length === 0) {
          return;
        }
        await repository.deleteManyForOwner(
          ownerId,
          batch.map((file) => file.id),
        );
        for (const file of batch) {
          await unlinkQuietly(file.id, file.storage_key);
        }
      }
    },
  };
}
