import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createEngine, loadEngineData, type Engine } from "@barz/shared/engine";

// The same bundle the browser worker loads; from src/ and dist/ alike it sits four folders up.
const DATA_DIR = path.resolve(
  import.meta.dirname,
  "..",
  "..",
  "..",
  "..",
  "shared",
  "data",
  "dist",
);
const BUNDLE = /^engine-data\.[0-9a-f]+\.txt$/u;

let loading: Promise<Engine> | null = null;

async function load(): Promise<Engine> {
  const files = await readdir(DATA_DIR).catch(() => []);
  const bundle = files.find((name) => BUNDLE.test(name));
  if (bundle === undefined) {
    return createEngine();
  }
  return createEngine(loadEngineData(await readFile(path.join(DATA_DIR, bundle), "utf8")));
}

// Parsed once per process, on first use; without the bundle the rules alone answer.
export function lyricEngine(): Promise<Engine> {
  loading ??= load();
  return loading;
}
