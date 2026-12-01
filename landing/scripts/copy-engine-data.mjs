import { copyFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LANDING = join(dirname(fileURLToPath(import.meta.url)), "..");
const SOURCE = join(LANDING, "..", "shared", "data", "dist");
const TARGET = join(LANDING, "public", "engine");
const BUNDLE = /^engine-data\.[0-9a-f]+\.txt$/;

rmSync(TARGET, { recursive: true, force: true });

let bundles = [];
try {
  bundles = readdirSync(SOURCE).filter((file) => BUNDLE.test(file));
} catch {
  bundles = [];
}

if (bundles.length === 0) {
  console.warn(
    `No engine data bundle in ${SOURCE}. The page builds on the engine's rules alone and leaves out the rhyme finder; run "pnpm --filter @barz/shared build:data" to include it.`,
  );
  process.exit(0);
}
if (bundles.length > 1) {
  console.error(
    `More than one engine data bundle in ${SOURCE}: ${bundles.join(", ")}. Keep only the current one.`,
  );
  process.exit(1);
}

const [bundle] = bundles;
mkdirSync(TARGET, { recursive: true });
copyFileSync(join(SOURCE, bundle), join(TARGET, bundle));
console.log(`Copied ${bundle} into public/engine.`);
