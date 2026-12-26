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
    createRoot(root).render(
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
        frame={frameCanvas(frame)}
        copy={status.settings.copy}
      />,
    );
  } catch (error) {
    console.error("Screenshot unavailable", error);
    await quickShot.close();
  }
}
