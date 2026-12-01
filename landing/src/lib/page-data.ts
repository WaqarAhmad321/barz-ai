import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createEngine, loadEngineData, type EngineData } from "@barz/shared/engine";
import { hero, writeSection } from "@/content/home";
import { exampleTrack } from "./examples";
import { analyzeBars, finderDemo } from "./rhymes";

export const ENGINE_PUBLIC_DIR = "engine";
const ENGINE_BUNDLE = /^engine-data\.[0-9a-f]+\.txt$/;

function engineBundleFile(): string | null {
  const directory = join(process.cwd(), "public", ENGINE_PUBLIC_DIR);
  let files: string[];
  try {
    files = readdirSync(directory);
  } catch {
    return null;
  }
  return files.find((file) => ENGINE_BUNDLE.test(file)) ?? null;
}

export interface BuildEngineData {
  file: string | null;
  data: EngineData | null;
}

export function buildEngineData(): BuildEngineData {
  const file = engineBundleFile();
  if (!file) return { file: null, data: null };
  const bundle = readFileSync(join(process.cwd(), "public", ENGINE_PUBLIC_DIR, file), "utf8");
  return { file, data: loadEngineData(bundle) };
}

const NOTICE_PATH = join(process.cwd(), "..", "shared", "data", "NOTICE.md");

export function engineDataNotice(): string | null {
  try {
    return readFileSync(NOTICE_PATH, "utf8");
  } catch {
    return null;
  }
}

export function pageData() {
  const { file, data } = buildEngineData();
  const engine = createEngine(data);
  return {
    engineDataUrl: file ? `/${ENGINE_PUBLIC_DIR}/${file}` : null,
    headline: analyzeBars(engine, hero.headline, null),
    tracks: hero.examples.map((bars) => exampleTrack(engine, bars)),
    finder: finderDemo(engine, writeSection.query),
  };
}
