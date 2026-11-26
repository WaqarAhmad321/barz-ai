const URDU_SCRIPT = /[؀-ۿݐ-ݿﭐ-﷿ﹰ-ﻼ]/u;

export function hasUrduScript(text: string): boolean {
  return URDU_SCRIPT.test(text);
}
