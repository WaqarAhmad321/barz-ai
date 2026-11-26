import { access, constants } from "node:fs/promises";

export interface Storage {
  readonly root: string;
  checkWritable(): Promise<void>;
}

export function createDiskStorage(root: string): Storage {
  return {
    root,
    async checkWritable() {
      await access(root, constants.W_OK);
    },
  };
}
