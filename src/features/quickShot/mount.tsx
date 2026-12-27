import { flushSync } from "react-dom";
import i18n from "../../i18n";
import { createRoot } from "react-dom/client";
import { quickShot, shotErrors } from "../../lib/quickShotApi";
import { frameCanvas } from "./editor/render";
import { QuickShot } from "./editor/QuickShot";

export async function mountShot(root: HTMLElement) {
  let editor: ReturnType<typeof createRoot> | undefined;
  try {
    const [frame, status, id] = await Promise.all([
      quickShot.frame(),
      quickShot.read(),
      quickShot.captureId(),
    ]);
    const canvas = frameCanvas(frame);
    const tree = createRoot(root);
    editor = tree;
    flushSync(() =>
      tree.render(
        <QuickShot
          host={{
            ...quickShot,
            extension: {
              label: "Agent",
              title: i18n.t("quickShot.agent"),
              async run(data) {
                try {
                  await quickShot.export(data, "agent", id);
                } catch (error) {
                  if (error === shotErrors.expired)
                    throw i18n.t("quickShot.expired");
                  if (error === shotErrors.clipboardChanged)
                    throw i18n.t("quickShot.clipboardChanged");
                  if (error === shotErrors.destinationChanged)
                    throw i18n.t("quickShot.copiedOnly");
                  throw error;
                }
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
    return tree;
  } catch (error) {
    editor?.unmount();
    console.error("Screenshot unavailable", error);
    await quickShot.close();
  }
}
