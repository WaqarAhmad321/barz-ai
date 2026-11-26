import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";

class MediaQueryStub extends EventTarget implements MediaQueryList {
  readonly matches = false;
  onchange = null;

  readonly media: string;

  constructor(media: string) {
    super();
    this.media = media;
  }

  addListener(): void {
    return;
  }

  removeListener(): void {
    return;
  }
}

function matchMediaStub(query: string): MediaQueryList {
  return new MediaQueryStub(query);
}

function ignorePointerCapture(): void {
  return;
}

beforeEach(() => {
  window.matchMedia = matchMediaStub;
  Element.prototype.setPointerCapture = ignorePointerCapture;
  Element.prototype.releasePointerCapture = ignorePointerCapture;
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  window.sessionStorage.clear();
});
