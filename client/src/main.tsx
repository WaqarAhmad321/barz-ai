import { StrictMode, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./app/globals.css";
import { StartupNotice } from "./app/startup-notice";
import { configProblem } from "./shared/config";
import { missingBrowserFeatures, SUPPORTED_BROWSERS } from "./shared/lib/browser-support";
import { clearChunkReloadMarker, reloadOnceForChunkError } from "./shared/lib/chunk-reload";
import { applyLyricSize, lyricSizePreference } from "./shared/preferences/preferences";
import { startThemeSync } from "./shared/theme/theme";

const rootElement = document.getElementById("root");
if (rootElement === null) {
  throw new Error("index.html is missing the #root element.");
}
const root = createRoot(rootElement);

function render(node: ReactNode): void {
  root.render(<StrictMode>{node}</StrictMode>);
}

async function start(): Promise<void> {
  startThemeSync(document);
  applyLyricSize(document.documentElement, lyricSizePreference.get());
  lyricSizePreference.subscribe(() => {
    applyLyricSize(document.documentElement, lyricSizePreference.get());
  });

  if (missingBrowserFeatures(globalThis).length > 0) {
    render(
      <StartupNotice
        title="This browser can't run the studio."
        detail={`BARZ AI needs ${SUPPORTED_BROWSERS}. Open it in one of those to start writing.`}
      />,
    );
    return;
  }
  if (configProblem !== null) {
    render(
      <StartupNotice
        title="The studio isn't set up right."
        detail="This copy of BARZ AI is missing its API address, so it can't open. Whoever runs it needs to set VITE_API_BASE_URL and rebuild."
      />,
    );
    return;
  }

  window.addEventListener("vite:preloadError", (event) => {
    if (
      reloadOnceForChunkError(() => {
        window.location.reload();
      })
    ) {
      event.preventDefault();
    }
  });

  const [{ App }, { router }] = await Promise.all([import("./app/app"), import("./app/router")]);
  router.subscribe((state) => {
    if (state.initialized && state.navigation.state === "idle" && state.errors === null) {
      clearChunkReloadMarker();
    }
  });
  render(<App />);
}

void start();
