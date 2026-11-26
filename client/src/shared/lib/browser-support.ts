export const SUPPORTED_BROWSERS =
  "Chrome or Edge 120 or newer, Firefox 125 or newer, or Safari 17 or newer (also on iPhone and iPad)";

export function missingBrowserFeatures(scope: typeof globalThis): string[] {
  const checks: [string, boolean][] = [
    ["Intl.Segmenter", typeof Intl.Segmenter === "function"],
    ["BroadcastChannel", typeof scope.BroadcastChannel === "function"],
    ["crypto.getRandomValues", typeof scope.crypto.getRandomValues === "function"],
    ["structuredClone", typeof scope.structuredClone === "function"],
  ];
  return checks.filter(([, supported]) => !supported).map(([name]) => name);
}
