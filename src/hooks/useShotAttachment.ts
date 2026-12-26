import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useEffect, useLayoutEffect, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { quickShot } from "../lib/tauri";
import type { TerminalTab } from "../lib/terminalLayout";
import type { PaneControl } from "../components/terminal/terminalPaneTypes";

type Destination = { pane: PaneControl; identity: string };
type Reader = () => Destination | undefined;
let current: Reader = () => undefined;

// Workspace-local registration. A remote PTY cannot read this machine's clipboard.
export function useActiveShotPane(
  target: RefObject<PaneControl | null>,
  tab: TerminalTab | undefined,
) {
  useLayoutEffect(() => {
    if (!tab) return;
    const read = () => {
      const pane = target.current;
      if (!pane?.pasteImage) return;
      const live = tab.corePaneAppearance?.[tab.activePane];
      const first =
        tab.activePane === tab.panes[0] &&
        !tab.paneAttachments?.[tab.activePane];
      const agent = live
        ? live.agent
        : first
          ? (tab.agent ??
            (tab.quickLaunch?.kind === "agent"
              ? tab.quickLaunch.agent
              : undefined))
          : undefined;
      const session = live ? live.target : pane.herdrTarget;
      if (!agent && !session?.agent_session) return;
      return {
        pane,
        identity: JSON.stringify([
          tab.id,
          tab.activePane,
          pane.sessionId,
          agent,
          session?.terminal_id,
          session?.agent_session,
        ]),
      };
    };
    current = read;
    return () => {
      if (current === read) current = () => undefined;
    };
  }, [target, tab]);
}

export function shotRoute(
  read: Reader,
  checkImage: (id: string) => Promise<boolean>,
  fallback: () => void,
) {
  let latestId: string | undefined;
  let pending: { id: string; target?: Destination } | undefined;
  return async ({ stage, id }: { stage: "begin" | "paste"; id: string }) => {
    if (stage === "begin") {
      latestId = id;
      pending = { id, target: read() };
      return;
    }
    if (pending?.id !== id) return;
    const { target } = pending;
    pending = undefined;
    const confirmed = target && (await checkImage(id).catch(() => false));
    if (id !== latestId) return;
    if (!confirmed) {
      fallback();
      return;
    }
    const active = read();
    if (
      active?.pane !== target.pane ||
      active.identity !== target.identity ||
      !active.pane.pasteImage?.()
    )
      fallback();
  };
}
export function useShotAttachment() {
  const { t } = useTranslation();
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    const label = getCurrentWebview().label;
    let mounted = true;
    const route = shotRoute(
      () => (mounted ? current() : undefined),
      quickShot.confirmPaste,
      () => {
        if (mounted) toast.info(t("quickShot.copiedOnly"));
      },
    );
    const off = quickShot.onPane((event) => {
      if (mounted && event.label === label) void route(event);
    });
    return () => {
      mounted = false;
      void off.then((stop) => stop());
    };
  }, [t]);
}
