import {
  FolderCog,
  LoaderCircle,
  Rows2,
  SlidersHorizontal,
} from "lucide-react";
import type { PointerEvent } from "react";
import { HelpTooltip } from "../HelpTooltip";
import { useTranslation } from "react-i18next";
import {
  isToolbarLaunch,
  type ToolbarEntry,
  type ResolvedShortcut,
  type groupShortcuts,
} from "../../lib/terminalToolbar";
import { cn } from "../../utils";
import type { RenderTerminalToolbar } from "./TerminalActionBar";
import { TerminalPasteButton } from "./TerminalPasteButton";
import { TerminalShortcutIcon } from "./TerminalShortcutIcon";
import type { ToolbarScope } from "./TerminalToolbarScopeControl";

type PaneActions = Parameters<RenderTerminalToolbar>[0];

interface Props extends ReturnType<typeof groupShortcuts> {
  paneActions?: PaneActions;
  launchingId?: string;
  error?: string;
  label: (entry: ToolbarEntry) => string;
  unavailable: (entry: ToolbarEntry, actions?: PaneActions) => string;
  run: (entry: ToolbarEntry, actions?: PaneActions) => void;
  hasFocusedPane?: () => boolean;
  onClipboardHistory?: () => void;
  projectEnabled: boolean;
  projectLoading: boolean;
  openEditor: (scope: ToolbarScope) => void;
}

function ShortcutIcon({
  entry,
  busy,
  overridden,
}: {
  entry: ToolbarEntry;
  busy: boolean;
  overridden: boolean;
}) {
  if (entry.action === "split_down")
    return <Rows2 size={15} aria-hidden="true" className="shrink-0" />;
  if (busy)
    return (
      <LoaderCircle
        size={15}
        aria-hidden="true"
        className="shrink-0 text-accent-light motion-safe:animate-spin"
      />
    );
  return (
    <TerminalShortcutIcon entry={entry} markAgent markOverride={overridden} />
  );
}

function ShortcutButton({
  entry,
  name,
  reason,
  busy,
  project,
  overridden,
  paneActions,
  onRun,
  onClipboardHistory,
  hasFocusedPane,
}: Pick<Props, "paneActions" | "onClipboardHistory" | "hasFocusedPane"> & {
  entry: ToolbarEntry;
  name: string;
  reason: string;
  busy: boolean;
  project: boolean;
  overridden: boolean;
  onRun: () => void;
}) {
  const { t } = useTranslation();
  if (entry.action === "paste" && onClipboardHistory) {
    return (
      <TerminalPasteButton
        label={name}
        title={`${name} · ${reason || t("terminal.clipboardHistoryHint")}`}
        unavailable={!!reason}
        onPaste={onRun}
        onHistory={onClipboardHistory}
      >
        <TerminalShortcutIcon entry={entry} />
      </TerminalPasteButton>
    );
  }
  const named = isToolbarLaunch(entry);
  const status = project
    ? t(
        overridden
          ? "terminalToolbar.projectOverride"
          : "terminalToolbar.projectOnly",
      )
    : undefined;
  const tooltip = [
    name,
    status,
    entry.action === "agent" && t("terminalToolbar.agentDriven"),
    reason,
  ]
    .filter(Boolean)
    .join(" · ");
  const icon = (
    <ShortcutIcon entry={entry} busy={busy} overridden={overridden} />
  );
  const attributes = {
    "aria-description": status,
    "aria-disabled": !!reason,
    "aria-busy": busy || undefined,
    onPointerDown(event: PointerEvent<HTMLButtonElement>) {
      if (event.button === 0 && named && hasFocusedPane?.())
        event.preventDefault();
    },
  };
  const buttonClass = cn(
    "app-button-ghost flex h-8 shrink-0 items-center justify-center aria-disabled:opacity-50",
    named && !project ? "gap-1 px-2 text-xs" : "w-8 p-0",
  );
  if (project) {
    return (
      <HelpTooltip
        label={name}
        placement="right"
        triggerProps={attributes}
        triggerClassName={buttonClass}
        triggerContent={icon}
        onActivate={onRun}
      >
        <span className="block max-w-64">{tooltip}</span>
      </HelpTooltip>
    );
  }
  return (
    <button
      {...attributes}
      type="button"
      className={buttonClass}
      aria-label={name}
      title={tooltip}
      aria-pressed={
        entry.action === "sidebar" ? paneActions?.sidebarOpen : undefined
      }
      onClick={onRun}
    >
      {icon}
      {named && <span className="max-w-32 truncate">{name}</span>}
    </button>
  );
}

export function TerminalShortcutBars(props: Props) {
  const { t } = useTranslation();
  const {
    paneActions,
    openEditor,
    error,
    projectEntries,
    globalEntries,
    operations,
  } = props;
  const button = (entry: ResolvedShortcut, project: boolean) => (
    <ShortcutButton
      key={entry.action === "split_down" ? "pane:split_down" : entry.id}
      entry={entry}
      project={project}
      overridden={!!entry.overridden}
      name={props.label(entry)}
      reason={props.unavailable(entry, paneActions)}
      busy={props.launchingId === entry.id}
      onRun={() => props.run(entry, paneActions)}
      paneActions={paneActions}
      onClipboardHistory={props.onClipboardHistory}
      hasFocusedPane={props.hasFocusedPane}
    />
  );
  const projectSettings = props.projectEnabled && (
    <ProjectSettings
      loading={props.projectLoading}
      onClick={() => openEditor("project")}
    />
  );
  return (
    <>
      {projectEntries.length > 0 && (
        <nav
          aria-label={t("terminalToolbar.projectTitle")}
          className="col-start-1 row-start-1 flex min-h-0 flex-col items-center gap-1 border-r border-border-subtle bg-bg-secondary py-1"
        >
          <div className="scrollbar-hide flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto px-1">
            {projectEntries.map((entry) => button(entry, true))}
          </div>
          {projectSettings}
        </nav>
      )}
      <nav
        aria-label={t("terminalToolbar.title")}
        className="col-span-full row-start-2 flex min-w-0 shrink-0 items-center gap-2 border-t border-border-subtle bg-bg-secondary px-2 py-1"
      >
        <div className="scrollbar-hide flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
          {globalEntries.length > 0 && (
            <div
              role="group"
              aria-label={t("terminalToolbar.agents")}
              className="flex shrink-0 items-center gap-0.5"
            >
              {globalEntries.map((entry) => button(entry, false))}
            </div>
          )}
          {(operations.length > 0 || paneActions?.closeControl) && (
            <div
              role="group"
              aria-label={t("terminalToolbar.operations")}
              className="flex shrink-0 items-center gap-0.5"
            >
              {paneActions?.closeControl}
              {operations.map((entry) => button(entry, false))}
            </div>
          )}
          {paneActions?.controls}
        </div>
        {error && (
          <span
            className="max-w-36 min-w-0 truncate text-xs text-danger"
            role="alert"
            title={error}
          >
            {error}
          </span>
        )}
        {!projectEntries.length && projectSettings}
        <button
          type="button"
          className="app-button-ghost flex size-8 shrink-0 items-center justify-center p-0"
          title={t("terminalToolbar.title")}
          aria-label={t("terminalToolbar.title")}
          onClick={() => openEditor("global")}
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
        </button>
      </nav>
    </>
  );
}

function ProjectSettings({
  loading,
  onClick,
}: {
  loading: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="app-button-ghost flex size-8 shrink-0 items-center justify-center p-0"
      title={t("terminalToolbar.projectTitle")}
      aria-label={t("terminalToolbar.projectTitle")}
      disabled={loading}
      onClick={onClick}
    >
      <FolderCog size={15} aria-hidden="true" />
    </button>
  );
}
