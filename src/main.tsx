import { getCurrentWebview } from "@tauri-apps/api/webview";
import { productConfig } from "@app/product";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import i18n, { i18nReady } from "./i18n";
import { logStartupEvent } from "./lib/tauri";
import "./index.css";
import { DesktopRuntimeBoundary } from "./app/DesktopRuntimeBoundary";
import { verifyBuildInfo } from "./app/product/buildInfo";

const desktop = "__TAURI_INTERNALS__" in window;
await i18nReady;
try {
  await verifyBuildInfo();
} catch (error) {
  const host = document.getElementById("root");
  if (host) {
    host.setAttribute("role", "alert");
    host.textContent = i18n.t("product.buildMismatch");
  }
  throw error;
}
if (productConfig.productName) {
  document.title = productConfig.productName;
  for (const language of i18n.languages) {
    i18n.addResource(
      language,
      "translation",
      "app.name",
      productConfig.productName,
    );
  }
}
if (desktop && getCurrentWebview().label === "quick-shot") {
  const { mountShot } = await import("./features/quickShot/mount");
  await mountShot(document.getElementById("root")!);
} else {
  if (desktop) logStartupEvent("i18n_ready", performance.now()).catch(() => {});

  // Keep terminal, editor and workspace modules off the capture window's startup path.
  const { default: App } = await import("./App");
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <DesktopRuntimeBoundary desktop={desktop}>
        <App />
      </DesktopRuntimeBoundary>
    </StrictMode>,
  );
  if (desktop)
    logStartupEvent("root_rendered", performance.now()).catch(() => {});
}
