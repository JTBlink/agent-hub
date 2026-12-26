import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { useAgentSidebarController } from "./useAgentSidebar";
import { quickShot } from "../lib/tauri";

export function useShotAttachment(
  sidebar: ReturnType<typeof useAgentSidebarController>,
) {
  const { t } = useTranslation();
  const [queue, setQueue] = useState<File[]>([]);
  useEffect(() => {
    if (
      !("__TAURI_INTERNALS__" in window) ||
      getCurrentWebview().label !== "main"
    )
      return;
    const unlisten = quickShot.onAttachment(async (id) => {
      const bytes = await quickShot.attachment(id).catch(() => null);
      if (!bytes) return;
      const file = new File([bytes], "Screenshot.png", { type: "image/png" });
      setQueue((files) => [...files.slice(-19), file]);
    });
    return () => {
      void unlisten.then((stop) => stop());
    };
  }, []);
  const image = queue[0];
  useEffect(() => {
    if (
      image &&
      !sidebar.busy &&
      (!sidebar.visible || !sidebar.request || sidebar.taskLaunchVisible)
    )
      sidebar.open(
        sidebar.request ?? { id: "quick-shot", subject: t("quickShot.title") },
      );
  }, [sidebar, image, t]);
  return { image, consume: () => setQueue((files) => files.slice(1)) };
}
