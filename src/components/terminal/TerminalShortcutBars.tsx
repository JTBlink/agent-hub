import {
  ChevronUp,
  FolderCog,
  LoaderCircle,
  Rows2,
  SlidersHorizontal,
} from "lucide-react";
import type { PointerEvent } from "react";
import { CardActionMenu } from "../CardActionMenu";
import { HelpTooltip } from "../HelpTooltip";
import { useTranslation } from "react-i18next";
import {
  isToolbarLaunch,
  shortcutScopeKey,
  type ToolbarEntry,
  type ResolvedShortcut,
  type groupShortcuts,
} from "../../lib/terminalToolbar";
import { cn } from "../../utils";
import type { RenderTerminalToolbar } from "./TerminalActionBar";
import { TerminalPasteButton } from "./TerminalPasteButton";
import { TerminalShortcutIcon } from "./TerminalShortcutIcon";
import { useShortcutFit } from "./useShortcutFit";
import type { ToolbarScope } from "./TerminalToolbarScopeControl";

type PaneActions = Parameters<RenderTerminalToolbar>[0];

interface Props extends ReturnType<typeof groupShortcuts> {
  paneActions?: PaneActions;
  launchingId?: string;
  error?: string;
  onRetry?: () => void;
  label: (entry: ToolbarEntry) => string;
  unavailable: (entry: ToolbarEntry, actions?: PaneActions) => string;
  run: (entry: ToolbarEntry, actions?: PaneActions) => void;
  hasFocusedPane?: () => boolean;
  onClipboardHistory?: () => void;
  projectKey: string;
  projectEnabled: boolean;
  projectLoading: boolean;
  openEditor: (scope: ToolbarScope) => void;
}

function ShortcutIcon({
  entry,
  busy,
}: {
  entry: ResolvedShortcut;
  busy: boolean;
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
    <TerminalShortcutIcon
      entry={entry}
      markAgent
      markOverride={entry.overridden}
      markProject={entry.scope === "project"}
    />
  );
}

function ShortcutButton({
  entry,
  name,
  reason,
  busy,
  paneActions,
  onRun,
  onClipboardHistory,
  hasFocusedPane,
}: Pick<Props, "paneActions" | "onClipboardHistory" | "hasFocusedPane"> & {
  entry: ResolvedShortcut;
  name: string;
  reason: string;
  busy: boolean;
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
  const project = entry.scope === "project";
  const status = project ? t(shortcutScopeKey(entry)) : undefined;
  const tooltip = [
    name,
    status,
    entry.action === "agent" && t("terminalToolbar.agentDriven"),
    reason,
  ]
    .filter(Boolean)
    .join(" · ");
  const content = (
    <>
      <ShortcutIcon entry={entry} busy={busy} />
      {named && <span className="max-w-32 truncate">{name}</span>}
    </>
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
    named ? "gap-1 px-2 text-xs" : "w-8 p-0",
  );
  if (named) {
    return (
      <HelpTooltip
        label={name}
        placement="top"
        triggerProps={attributes}
        triggerClassName={buttonClass}
        triggerContent={content}
        onActivate={onRun}
      >
        <span className="block max-w-64 break-words">{tooltip}</span>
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
      {content}
    </button>
  );
}

export function TerminalShortcutBars(props: Props) {
  const { t } = useTranslation();
  const { paneActions, openEditor, error, shortcuts, operations } = props;
  const button = (entry: ResolvedShortcut) => (
    <ShortcutButton
      key={entry.action === "split_down" ? "pane:split_down" : entry.id}
      entry={entry}
      name={props.label(entry)}
      reason={props.unavailable(entry, paneActions)}
      busy={props.launchingId === entry.id}
      onRun={() => props.run(entry, paneActions)}
      paneActions={paneActions}
      onClipboardHistory={props.onClipboardHistory}
      hasFocusedPane={props.hasFocusedPane}
    />
  );
  return (
    <nav
      aria-label={t("terminalToolbar.title")}
      className="flex min-w-0 shrink-0 items-center justify-end gap-1.5 border-t border-border-subtle bg-bg-secondary px-1.5 py-1 [&_button:focus-visible]:ring-inset"
    >
      {shortcuts.length > 0 && (
        <ShortcutStrip key={props.projectKey} {...props} />
      )}
      <div className="terminal-shortcut-strip ml-auto flex min-w-0 max-w-[max(15rem,45%)] items-center gap-2 overflow-x-auto empty:hidden">
        {(operations.length > 0 || paneActions?.closeControl) && (
          <div
            role="group"
            aria-label={t("terminalToolbar.operations")}
            className="flex shrink-0 items-center gap-0.5"
          >
            {paneActions?.closeControl}
            {operations.map(button)}
          </div>
        )}
        {paneActions?.controls}
      </div>
      {error && (
        <span
          className="max-w-[min(9rem,15%)] min-w-0 truncate text-xs text-danger"
          role="alert"
          title={error}
        >
          {error}
        </span>
      )}
      {error && props.onRetry && (
        <button
          type="button"
          className="app-button-ghost shrink-0 px-2 text-xs"
          aria-label={t("common.retry")}
          onClick={props.onRetry}
        >
          {t("common.retry")}
        </button>
      )}
      <div className="flex shrink-0 items-center gap-0.5 before:mr-1 before:h-5 before:w-px before:bg-border-subtle">
        {props.projectEnabled && (
          <ProjectSettings
            loading={props.projectLoading}
            onClick={() => openEditor("project")}
          />
        )}
        <button
          type="button"
          className="app-button-ghost flex size-8 shrink-0 items-center justify-center p-0"
          title={t("terminalToolbar.title")}
          aria-label={t("terminalToolbar.title")}
          onClick={() => openEditor("global")}
        >
          <SlidersHorizontal size={15} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}

function ShortcutStrip({
  shortcuts: entries,
  label,
  paneActions,
  unavailable,
  launchingId,
  run,
  hasFocusedPane,
}: Props) {
  const { t } = useTranslation();
  const { strip, more, count } = useShortcutFit(entries);
  const overflow = entries.slice(count);
  const activate = (entry: ResolvedShortcut) => {
    if (launchingId === entry.id || unavailable(entry, paneActions)) return;
    run(entry, paneActions);
  };
  return (
    <div
      ref={strip}
      role="group"
      aria-label={t("terminalToolbar.agents")}
      className="relative flex min-w-14 flex-1 items-center overflow-clip"
    >
      {entries.map((entry, index) => (
        <div
          key={entry.id}
          inert={index >= count}
          className={cn(
            "flex shrink-0 pr-0.5",
            index >= count && "invisible order-last",
          )}
        >
          <ShortcutButton
            entry={entry}
            name={label(entry)}
            reason={unavailable(entry, paneActions)}
            busy={launchingId === entry.id}
            onRun={() => activate(entry)}
            hasFocusedPane={hasFocusedPane}
          />
        </div>
      ))}
      <div
        ref={more}
        className={cn(
          "w-14 shrink-0",
          !overflow.length && "invisible absolute",
        )}
      >
        {overflow.length > 0 && (
          <CardActionMenu
            align="start"
            label={t("terminalToolbar.moreShortcuts", {
              count: overflow.length,
            })}
            triggerClassName="h-8 w-full gap-0.5 text-xs font-medium tabular-nums text-accent-light"
            triggerIcon={
              <>
                +{overflow.length}
                <ChevronUp size={12} aria-hidden="true" />
              </>
            }
            actions={overflow.map((entry) => ({
              key: entry.id,
              label: label(entry),
              icon: (
                <ShortcutIcon entry={entry} busy={launchingId === entry.id} />
              ),
              disabled:
                launchingId === entry.id || !!unavailable(entry, paneActions),
              onSelect: () => activate(entry),
            }))}
          />
        )}
      </div>
    </div>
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
