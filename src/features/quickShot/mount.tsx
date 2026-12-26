import { flushSync } from "react-dom";
import i18n from "../../i18n";
import { createRoot } from "react-dom/client";
import { quickShot } from "../../lib/tauri";
import { frameCanvas } from "./editor/render";
import { QuickShot } from "./editor/QuickShot";

export async function mountShot(root: HTMLElement) {
  try {
    const [frame, status] = await Promise.all([
      quickShot.frame(),
      quickShot.read(),
    ]);
    const canvas = frameCanvas(frame);
    const editor = createRoot(root);
    flushSync(() =>
      editor.render(
        <QuickShot
          host={{
            ...quickShot,
            extension: {
              label: "Agent",
              title: i18n.t("quickShot.agent"),
              async run(data) {
                if (Math.ceil(data.byteLength / 3) * 4 > 3 * 1024 * 1024)
                  throw new Error(i18n.t("agentSidebar.imageLimit"));
                await quickShot.export(data, "agent");
              },
            },
          }}
          frame={canvas}
          copy={status.settings.copy}
        />,
      ),
    );
    if (!canvas.isConnected) throw new Error("Screenshot canvas unavailable");
    // Hidden webviews can suspend animation frames. Flush layout before the bounded fallback.
    canvas.getBoundingClientRect();
    await new Promise<void>((resolve) => {
      const timer = window.setTimeout(resolve, 80);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          window.clearTimeout(timer);
          resolve();
        }),
      );
    });
    await quickShot.present();
  } catch (error) {
    console.error("Screenshot unavailable", error);
    await quickShot.close();
  }
}
