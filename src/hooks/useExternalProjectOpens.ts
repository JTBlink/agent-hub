import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { getErrorMessage } from "../lib/error";
import { takePendingProjectOpen } from "../lib/tauri";
import {
  listenWorkspaceEvent,
  workspaceWindowLabel,
} from "../lib/workspaceWindow";
import { useShowOpenedProject } from "./useOpenProject";

export const PROJECT_OPEN_REQUESTED_EVENT = "project-open-requested";

/**
 * The desktop registers CLI project opens and queues the latest one; drain it
 * after subscribing so a request made while the UI loads still shows.
 */
export function useExternalProjectOpens() {
  const { t } = useTranslation();
  const showOpenedProject = useShowOpenedProject();
  useEffect(() => {
    if (workspaceWindowLabel() !== "main") return;
    let disposed = false;
    const drain = async () => {
      try {
        const opened = await takePendingProjectOpen();
        if (opened && !disposed) await showOpenedProject(opened);
      } catch (error) {
        if (!disposed)
          toast.error(getErrorMessage(error, t("common.requestFailed")));
      }
    };
    const subscription = listenWorkspaceEvent(
      PROJECT_OPEN_REQUESTED_EVENT,
      () => void drain(),
    );
    void subscription
      .then(() => {
        if (!disposed) return drain();
      })
      .catch(() => {});
    return () => {
      disposed = true;
      void subscription.then((stop) => stop()).catch(() => {});
    };
  }, [showOpenedProject, t]);
}
