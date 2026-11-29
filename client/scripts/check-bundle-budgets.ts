import { readFileSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { z } from "zod";

const KIB = 1024;
const SIGN_IN_BUDGET_BYTES = 220 * KIB;
const ROUTE_CHUNK_BUDGET_BYTES = 250 * KIB;
const ENTRY_KEY = "index.html";
const APP_KEYS = ["src/app/app.tsx", "src/app/router.tsx"];
const SIGN_IN_KEY = "src/features/auth/routes/sign-in-page.tsx";

const manifestEntry = z.object({
  file: z.string(),
  isEntry: z.boolean().optional(),
  isDynamicEntry: z.boolean().optional(),
  imports: z.array(z.string()).optional(),
});
const manifestSchema = z.record(z.string(), manifestEntry);
type Manifest = z.infer<typeof manifestSchema>;

const distDir = path.resolve(import.meta.dirname, "..", "dist");
const manifest = manifestSchema.parse(
  JSON.parse(readFileSync(path.join(distDir, ".vite", "manifest.json"), "utf8")),
);

function staticClosure(keys: readonly string[], source: Manifest): Set<string> {
  const files = new Set<string>();
  const pending = [...keys];
  const seen = new Set<string>();
  while (pending.length > 0) {
    const key = pending.pop();
    if (key === undefined || seen.has(key)) {
      continue;
    }
    seen.add(key);
    const entry = source[key];
    if (entry === undefined) {
      throw new Error(`The build manifest has no entry for ${key}.`);
    }
    if (entry.file.endsWith(".js")) {
      files.add(entry.file);
    }
    pending.push(...(entry.imports ?? []));
  }
  return files;
}

const gzipCache = new Map<string, number>();
function gzipBytes(file: string): number {
  const cached = gzipCache.get(file);
  if (cached !== undefined) {
    return cached;
  }
  const size = gzipSync(readFileSync(path.join(distDir, file)), { level: 9 }).byteLength;
  gzipCache.set(file, size);
  return size;
}

function total(files: Iterable<string>): number {
  let sum = 0;
  for (const file of files) {
    sum += gzipBytes(file);
  }
  return sum;
}

function kib(bytes: number): string {
  return `${(bytes / KIB).toFixed(1)} KB`;
}

const initial = staticClosure([ENTRY_KEY, ...APP_KEYS], manifest);
const signIn = staticClosure([ENTRY_KEY, ...APP_KEYS, SIGN_IN_KEY], manifest);
const failures: string[] = [];

const signInBytes = total(signIn);
console.log(
  `sign-in route initial JS: ${kib(signInBytes)} gzip (budget ${kib(SIGN_IN_BUDGET_BYTES)})`,
);
for (const file of [...signIn].sort((a, b) => gzipBytes(b) - gzipBytes(a))) {
  console.log(`  ${kib(gzipBytes(file)).padStart(9)}  ${file}`);
}
console.log("lazy route chunks, beyond the initial JS:");
if (signInBytes > SIGN_IN_BUDGET_BYTES) {
  failures.push(
    `The sign-in route loads ${kib(signInBytes)} of JavaScript; the budget is ${kib(SIGN_IN_BUDGET_BYTES)}.`,
  );
}

const routeRows = Object.entries(manifest)
  .filter(([, entry]) => entry.isDynamicEntry === true)
  .map(([key]) => {
    const own = [...staticClosure([key], manifest)].filter((file) => !initial.has(file));
    return { key, bytes: total(own) };
  })
  .sort((a, b) => b.bytes - a.bytes);

for (const row of routeRows) {
  console.log(`  ${kib(row.bytes).padStart(9)}  ${row.key}`);
  if (row.bytes > ROUTE_CHUNK_BUDGET_BYTES) {
    failures.push(
      `${row.key} loads ${kib(row.bytes)}; a route chunk may load ${kib(ROUTE_CHUNK_BUDGET_BYTES)}.`,
    );
  }
}

if (failures.length > 0) {
  console.error(`Bundle budgets exceeded:\n${failures.join("\n")}`);
  process.exit(1);
}
console.log(`Bundle budgets pass (${routeRows.length} lazy chunks checked).`);
