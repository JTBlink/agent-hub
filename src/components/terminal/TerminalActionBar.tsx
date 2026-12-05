import { useState, type ReactNode } from "react";
import "@vscode/codicons/dist/codicon.css";
import { useTranslation } from "react-i18next";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { getErrorMessage } from "../../lib/error";
import { ConfirmDialog } from "../ConfirmDialog";
import type { PaneControl } from "./TerminalPane";
export type TerminalAction =
  | "new_tab"
  | "split_right"
  | "split_down"
  | "copy"
  | "paste"
  | "zoom"
  | "sidebar"
  | "close";
export function TerminalActionBar({
  busy,
  zoomed,
  sidebarOpen,
  onAction,
  actions,
  label,
  children,
}: {
  busy: boolean;
  zoomed?: boolean;
  /** Whether the action's sidebar is currently open. Unknown keeps the neutral icon. */
  sidebarOpen?: boolean;
  onAction: (action: TerminalAction) => void;
  actions: readonly TerminalAction[];
  label?: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const items = [
    { action: "new_tab", label: "herdr.newTab", icon: "add" },
    {
      action: "split_right",
      label: "terminal.splitHorizontal",
      icon: "split-horizontal",
    },
    {
      action: "split_down",
      label: "terminal.splitVertical",
      icon: "split-vertical",
    },
    { action: "copy", label: "herdr.copyOutput", icon: "copy" },
    { action: "paste", label: "terminal.paste", icon: "clippy" },
    {
      action: "zoom",
      label:
        zoomed === undefined
          ? "herdr.toggleZoom"
          : zoomed
            ? "herdr.restorePane"
            : "herdr.zoomPane",
      icon: zoomed ? "screen-normal" : "screen-full",
    },
    { action: "close", label: "terminal.closePane", icon: "chrome-close" },
    {
      action: "sidebar",
      label: "terminal.herdrSidebar",
      icon:
        sidebarOpen === undefined
          ? "layout-sidebar-left"
          : sidebarOpen
            ? "layout-sidebar-left-off"
            : "layout-sidebar-left",
    },
  ] as const;
  return (
    <nav
      aria-label={label ?? t("herdr.terminalTools")}
      className="flex shrink-0 items-center gap-1 overflow-x-auto bg-bg-secondary px-1"
    >
      {items
        .filter(({ action }) => actions.includes(action))
        .map(({ action, label, icon }) => (
          <button
            type="button"
            key={action}
            className={`app-button-ghost flex h-7 w-7 shrink-0 items-center justify-center rounded ${
              action === "copy" || action === "zoom" || action === "sidebar"
                ? "ml-1 border-l border-border-subtle pl-2"
                : ""
            } ${
              (action === "zoom" && zoomed) ||
              (action === "sidebar" && sidebarOpen)
                ? "bg-surface-active text-primary"
                : ""
            }`}
            title={t(label)}
            aria-label={t(label)}
            aria-pressed={
              action === "zoom"
                ? zoomed
                : action === "sidebar"
                  ? sidebarOpen
                  : undefined
            }
            disabled={busy}
            onClick={() => onAction(action)}
          >
            <span className={`codicon codicon-${icon}`} aria-hidden="true" />
          </button>
        ))}
      {children}
    </nav>
  );
}

/** Controls for the desktop layout, Core attachments and in-shell Herdr. */
export function LocalTerminalTools({
  current,
  kind,
  onNew,
  onSplit,
  onSidebar,
  sidebarOpen,
  onError,
  zoomed,
  onZoom,
  canSplit,
  canAdd,
  canZoom,
  onStop,
}: {
  current: () => PaneControl | null;
  onNew: () => void;
  onSplit: (direction: "horizontal" | "vertical") => void;
  kind: "core" | "inline-herdr" | "local";
  onSidebar: () => Promise<void>;
  sidebarOpen?: boolean;
  onError: (message: string) => void;
  zoomed: boolean;
  onZoom: () => void;
  canSplit: boolean;
  canAdd: boolean;
  canZoom: boolean;
  onStop?: (control: PaneControl) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [stopping, setStopping] = useState<PaneControl | null>(null);
  const run = async (action: TerminalAction) => {
    const control = current();
    if (!control) return;
    try {
      if (action === "new_tab") onNew();
      else if (action === "split_right" || action === "split_down")
        onSplit(action === "split_right" ? "horizontal" : "vertical");
      else if (action === "copy") await writeText(control.read?.() ?? "");
      else if (action === "paste") control.paste?.();
      else if (action === "zoom") onZoom();
      else if (action === "sidebar") {
        setBusy(true);
        await onSidebar();
      }
    } catch (error) {
      if (current() === control)
        onError(getErrorMessage(error, t("common.error")));
    } finally {
      setBusy(false);
    }
  };
  if (kind === "local" && !canZoom) return null;
  const actions: readonly TerminalAction[] =
    kind === "core"
      ? [
          ...(canAdd ? (["new_tab"] as const) : []),
          ...(canSplit ? (["split_right", "split_down"] as const) : []),
          "copy",
          "paste",
          ...(canZoom ? (["zoom"] as const) : []),
        ]
      : kind === "inline-herdr"
        ? ["copy", "paste", ...(canZoom ? (["zoom"] as const) : []), "sidebar"]
        : ["zoom"];
  return (
    <>
      <TerminalActionBar
        actions={actions}
        label={kind === "local" ? t("terminal.title") : undefined}
        busy={busy}
        zoomed={zoomed}
        sidebarOpen={sidebarOpen}
        onAction={(action) => void run(action)}
      >
        {onStop && (
          <button
            type="button"
            className="app-button-ghost flex h-7 w-7 shrink-0 items-center justify-center rounded"
            aria-label={t("herdr.stopCoreTerminal")}
            title={t("herdr.stopCoreTerminal")}
            onClick={() => setStopping(current())}
          >
            <span className="codicon codicon-debug-stop" aria-hidden="true" />
          </button>
        )}
      </TerminalActionBar>
      {onStop && (
        <ConfirmDialog
          open={stopping !== null}
          title={t("herdr.stopCoreTerminal")}
          message={t("herdr.stopCoreHelp")}
          confirmLabel={t("herdr.stopCoreTerminal")}
          onClose={() => setStopping(null)}
          onConfirm={async () => {
            if (!stopping || current() !== stopping) return false;
            if (!(await onStop(stopping))) return false;
            setStopping(null);
          }}
        />
      )}
    </>
  );
}
