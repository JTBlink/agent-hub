import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import * as api from "../api";
import { getErrorMessage } from "../../../lib/error";
import {
  TerminalActionBar,
  type RenderTerminalToolbar,
} from "../../../components/terminal/TerminalActionBar";
import { herdrFocusedPane } from "../lib/herdrFocusedPane";
import { herdrTarget } from "../lib/herdrControlApi";
import { ConfirmDialog } from "../../../components/ConfirmDialog";
import type { PaneControl } from "../../../components/terminal/TerminalPane";
import { copyTerminalText } from "../../../components/terminal/terminalNativeClipboard";

interface Props {
  target: api.HerdrTarget;
  renderToolbar?: RenderTerminalToolbar;
  current: () => PaneControl | null;
  onOpen: (opened: api.HerdrOpenedWorkspace) => void;
  onError: (message: string) => void;
}

/** Explicit-target controls remain available when the resource sidebar is hidden. */
export function HerdrTerminalTools({
  target,
  current,
  onOpen,
  onError,
  renderToolbar,
}: Props) {
  const { t } = useTranslation();
  const [closing, setClosing] = useState<api.HerdrTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [zoomed, setZoomed] = useState<boolean>();
  // The legacy TUI does not expose sidebar visibility in its snapshot. Keep an
  // optimistic state after the shortcut is sent so the icon still communicates
  // the current state during this attachment's lifetime.
  const [sidebarOpen, setSidebarOpen] = useState<boolean>();
  const pending = useRef(false);
  const live = useRef(target);
  live.current = target;
  useEffect(() => {
    let cancelled = false;
    setZoomed(undefined);
    setSidebarOpen(undefined);
    setClosing(null);
    void api
      .getHerdrSnapshot(target.session)
      .then((snapshot) => {
        const pane = snapshot.panes.find(
          (p) =>
            p.pane_id === target.pane_id &&
            p.terminal_id === target.terminal_id,
        );
        if (!cancelled)
          setZoomed(
            snapshot.layouts?.find((l) => l.tab_id === pane?.tab_id)?.zoomed,
          );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [target.session, target.pane_id, target.terminal_id]);
  const run = async (
    action: api.HerdrAction | "sidebar" | "copy",
    confirmed?: api.HerdrTarget,
  ) => {
    if (pending.current) return false;
    const requested = target;
    const control = current();
    if (!control) {
      onError(t("terminal.herdrWait"));
      return false;
    }
    pending.current = true;
    setBusy(true);
    onError("");
    const unchanged = () =>
      live.current.session === requested.session &&
      live.current.workspace_id === requested.workspace_id &&
      live.current.pane_id === requested.pane_id &&
      live.current.terminal_id === requested.terminal_id &&
      current() === control;
    try {
      if (action === "sidebar") {
        const keys = await api.getHerdrSidebarKeys();
        if (!unchanged()) return false;
        await api.writeTerminal(control.sessionId, keys);
        if (unchanged()) control.focus();
        if (unchanged()) setSidebarOpen((value) => !value);
        return true;
      }
      const snapshot = await api.getHerdrSnapshot(requested.session);
      if (!unchanged()) return false;
      const focused = confirmed
        ? snapshot.panes.find(
            (pane) =>
              pane.workspace_id === confirmed.workspace_id &&
              pane.pane_id === confirmed.pane_id &&
              pane.terminal_id === confirmed.terminal_id,
          )
        : herdrFocusedPane(snapshot, requested);
      if (!focused) throw new Error(t("terminal.herdrFocusUnavailable"));
      const resolved = confirmed ?? herdrTarget(requested.session, focused);
      if (action === "close" && !confirmed) {
        setClosing(resolved);
        return true;
      }
      const result = await api.runHerdrAction(
        resolved,
        action === "copy" ? "read" : action,
      );
      if (!unchanged()) return false;
      if (action === "copy") await copyTerminalText(result.output ?? "");
      if (action === "zoom") {
        const snapshot = await api.getHerdrSnapshot(requested.session);
        const pane = snapshot.panes.find((p) => p.pane_id === resolved.pane_id);
        if (unchanged())
          setZoomed(
            snapshot.layouts?.find((l) => l.tab_id === pane?.tab_id)?.zoomed,
          );
      }
      if (result.target) {
        const opened = await api.openHerdrWorkspace(
          result.target.session,
          result.target.workspace_id,
          result.target.pane_id,
        );
        if (unchanged()) onOpen(opened);
      }
      return true;
    } catch (error) {
      if (unchanged()) onError(getErrorMessage(error, t("common.error")));
      return false;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  return (
    <>
      <ConfirmDialog
        open={closing !== null}
        title={t("terminal.closePane")}
        message={t("terminal.closeHerdrPaneConfirm")}
        details={closing ? [closing.pane_id] : []}
        confirmLabel={t("terminal.closePane")}
        onClose={() => setClosing(null)}
        onConfirm={async () => {
          if (!closing || !(await run("close", closing))) return false;
          setClosing(null);
        }}
      />
      <TerminalActionBar
        renderToolbar={renderToolbar}
        actions={[
          "new_tab",
          "split_right",
          "split_down",
          "copy",
          "paste",
          "zoom",
          "close",
          "sidebar",
        ]}
        busy={busy}
        zoomed={zoomed}
        sidebarOpen={sidebarOpen}
        onAction={(action) => {
          if (action === "paste") current()?.paste?.();
          else void run(action);
        }}
      >
        {!renderToolbar && (
          <span
            className="ml-auto min-w-0 max-w-32 truncate pl-2 text-xs text-muted"
            title={`${target.session} / ${target.workspace_id} / ${target.pane_id}`}
          >
            {target.pane_id}
          </span>
        )}
      </TerminalActionBar>
    </>
  );
}
