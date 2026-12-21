import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, Cloud } from "lucide-react";
import { useTranslation } from "react-i18next";
import { productConfig } from "@app/product";
import { agentLaunchSchemes } from "../../lib/agentLaunchConfig";
import { getErrorMessage } from "../../lib/error";
import { cn } from "../../utils";
import { herdrAgents } from "../../lib/terminalAgents";
import {
  toolbarEntryLimit,
  isToolbarLaunch,
  type ToolbarEntry,
  type ProjectShortcuts,
  type ToolbarPreferences,
} from "../../lib/terminalToolbar";
import { AppDialog } from "../AppDialog";
import { ConfirmDialog } from "../ConfirmDialog";
import type { useAgentLaunchSettings } from "../../hooks/useAgentLaunchSettings";
import { AgentLaunchBackup } from "../settings/AgentLaunchBackup";
import { TerminalShortcutFields } from "./TerminalShortcutFields";
import { shortcutEditorRows } from "../../lib/shortcutEditorRows";
import { TerminalToolbarList } from "./TerminalToolbarList";
import {
  TerminalToolbarScopeControl,
  type ToolbarScope,
  type ToolbarScopeControl,
} from "./TerminalToolbarScopeControl";

const productFeatures: readonly string[] = productConfig.features;
const cloudSyncEnabled = productFeatures.includes("cloud-sync");

function groupEntries(preferences: ToolbarPreferences): ToolbarPreferences {
  return {
    ...preferences,
    entries: [
      ...preferences.entries.filter(isToolbarLaunch),
      ...preferences.entries.filter((entry) => !isToolbarLaunch(entry)),
    ],
  };
}

interface EditorProps {
  editorKey: string;
  preferences: ToolbarPreferences;
  initialDraft?: ToolbarPreferences;
  defaults: ToolbarPreferences;
  choices: ToolbarEntry[];
  projects: readonly { id: string; name: string }[];
  inherited?: ToolbarEntry[];
  projectSnapshot?: ProjectShortcuts;
  scopeControl?: ToolbarScopeControl;
  focusScope?: boolean;
  revision: string;
  notice?: string;
  projectRevisionChanged?: boolean;
  unmatchedOverrideIds?: string[];
  onRefreshProject?: (selectedId?: string) => void;
  savedRevision?: string;
  launch: ReturnType<typeof useAgentLaunchSettings>;
  label: (entry: ToolbarEntry) => string;
  onClose: () => void;
  onSave: (
    draft: ToolbarPreferences,
    revision: string,
    selectedId?: string,
  ) => Promise<void>;
  onSynced: () => Promise<void>;
  selectedId?: string;
  onManage: (
    agentKey: string,
    draft: ToolbarPreferences,
    selectedId?: string,
  ) => void;
}

export function TerminalToolbarEditor(props: EditorProps) {
  const { t } = useTranslation();
  const [saving, setSaving] = useState(false);
  return (
    <AppDialog
      title={t("terminalToolbar.title")}
      busy={saving}
      onClose={props.onClose}
      className="[&[open]]:flex !inset-0 !m-auto !transform-none flex-col h-[min(48rem,calc(100dvh/var(--app-scale)-2rem))] !max-h-[calc(100dvh/var(--app-scale)-2rem)] !max-w-6xl overflow-hidden !p-0 [&>div:first-child]:mb-0 [&>div:first-child]:shrink-0 [&>div:first-child]:border-b [&>div:first-child]:border-border-subtle [&>div:first-child]:px-4 [&>div:first-child]:py-2.5 sm:[&>div:first-child]:px-5"
    >
      <TerminalToolbarEditorForm
        key={props.editorKey}
        {...props}
        saving={saving}
        setSaving={setSaving}
      />
    </AppDialog>
  );
}

function TerminalToolbarEditorForm({
  preferences,
  initialDraft,
  defaults,
  choices,
  projects,
  inherited,
  projectSnapshot,
  scopeControl,
  focusScope,
  revision,
  notice,
  projectRevisionChanged,
  unmatchedOverrideIds,
  onRefreshProject,
  savedRevision,
  launch,
  label,
  onClose,
  onSave,
  onSynced,
  selectedId,
  onManage,
  saving,
  setSaving,
}: EditorProps & { saving: boolean; setSaving: (saving: boolean) => void }) {
  const { t } = useTranslation();
  const [initial] = useState(() => groupEntries(preferences));
  const [draft, setDraft] = useState(() =>
    initialDraft ? groupEntries(initialDraft) : initial,
  );
  const projectMode = inherited !== undefined;
  const parentChanges = projectSnapshot?.parent_changes;
  const { parent, rows, fromParent, isOverride, scopeDetail } =
    shortcutEditorRows(draft.entries, inherited, projectSnapshot);
  const [selected, setSelected] = useState<string | undefined>(
    () => selectedId ?? rows[0]?.id,
  );
  const [query, setQuery] = useState("");
  const [focusName, setFocusName] = useState(false);
  const [showDetails, setShowDetails] = useState(!!selectedId);
  const listPane = useRef<HTMLFieldSetElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const returnToList = useRef(false);
  const [showBackup, setShowBackup] = useState(false);
  const [pendingScope, setPendingScope] = useState<ToolbarScope>();
  const [error, setError] = useState("");
  const [invalidEntry, setInvalidEntry] = useState<string>();
  const active = rows.find((entry) => entry.id === selected);
  const scope: ToolbarScope = projectMode ? "project" : "global";
  const requestScope = (next: ToolbarScope) => {
    if (next === scope || !scopeControl) return;
    if (draft !== initial && JSON.stringify(draft) !== JSON.stringify(initial))
      setPendingScope(next);
    else scopeControl.onChange(next);
  };
  const agent = herdrAgents.find(({ id }) => id === active?.agent);
  const full = draft.entries.length >= toolbarEntryLimit;
  useEffect(() => {
    if (
      onRefreshProject &&
      !saving &&
      !pendingScope &&
      (draft === initial || JSON.stringify(draft) === JSON.stringify(initial))
    ) {
      onRefreshProject(selected);
    }
  }, [draft, initial, onRefreshProject, pendingScope, saving, selected]);
  useLayoutEffect(() => {
    if (showDetails) {
      const back = backButton.current;
      if (!focusName && back?.getClientRects().length)
        back.focus({ preventScroll: true });
    } else if (returnToList.current) {
      returnToList.current = false;
      listPane.current
        ?.querySelector<HTMLElement>("[data-initial-focus]")
        ?.focus();
    }
  }, [showDetails, focusName]);

  const schemesFor = (entry: ToolbarEntry | undefined) => {
    const choice = herdrAgents.find(({ id }) => id === entry?.agent);
    return choice && launch.snapshot
      ? agentLaunchSchemes(
          launch.snapshot,
          choice.toolKey,
          t("agentLaunch.schemes.automatic"),
        )
      : undefined;
  };
  const detail = (entry: ToolbarEntry) => {
    const choice = herdrAgents.find(({ id }) => id === entry.agent);
    let kind =
      entry.action === "command" ? t("terminalToolbar.commandBody") : undefined;
    if (entry.action === "prompt") kind = t("terminalToolbar.prompt");
    let schemeName: string | undefined;
    if (entry.action === "agent") {
      const schemes = schemesFor(entry);
      const schemeId = entry.scheme_id ?? schemes?.default_id;
      schemeName = schemes?.items.find(({ id }) => id === schemeId)?.name;
      kind = [
        entry.label && entry.label !== choice?.label && choice?.label,
        schemeName === undefined &&
          entry.scheme_id &&
          t("terminalToolbar.missingScheme", { id: entry.scheme_id }),
      ]
        .filter(Boolean)
        .join(" · ");
    }
    const project =
      entry.project_id &&
      (projects.find(({ id }) => id === entry.project_id)?.name ??
        t("terminalToolbar.projectMissing"));
    const { key, overridden } = scopeDetail(entry);
    const scopeLabel = [!projectMode && project, key && t(key)]
      .filter(Boolean)
      .join(" · ");
    return {
      subtitle: [kind, scopeLabel].filter(Boolean).join(" · "),
      scopeLabel,
      overridden,
      schemeName,
    };
  };
  const activeDetail = active && detail(active);
  const select = (id: string | undefined, editName = false) => {
    setSelected(id);
    setFocusName(editName);
    setShowDetails(!!id);
  };
  const update = (id: string, changes: Partial<ToolbarEntry>) => {
    if (invalidEntry === id) setInvalidEntry(undefined);
    setDraft((previous) => {
      const source = projectMode && parent.get(id);
      if (source && !previous.entries.some((entry) => entry.id === id)) {
        return {
          ...previous,
          entries: [...previous.entries, { ...source, ...changes }],
        };
      }
      return {
        ...previous,
        entries: previous.entries.map((entry) =>
          entry.id === id ? { ...entry, ...changes } : entry,
        ),
      };
    });
  };
  const move = (fromId: string, toId: string) => {
    setDraft((previous) => {
      const entries = [...previous.entries];
      const from = entries.findIndex(({ id }) => id === fromId);
      const to = entries.findIndex(({ id }) => id === toId);
      if (
        from < 0 ||
        to < 0 ||
        from === to ||
        (projectMode &&
          (isOverride(entries[from]) || isOverride(entries[to]))) ||
        isToolbarLaunch(entries[from]) !== isToolbarLaunch(entries[to])
      )
        return previous;
      const [entry] = entries.splice(from, 1);
      entries.splice(to, 0, entry);
      return { ...previous, entries };
    });
  };
  const add = (source: ToolbarEntry, copy = false) => {
    if (full) return;
    const entry = { ...source, id: crypto.randomUUID() };
    if (copy)
      entry.label = t("terminalToolbar.copyName", {
        name: label(source),
      }).slice(0, 80);
    setDraft(groupEntries({ ...draft, entries: [...draft.entries, entry] }));
    setQuery("");
    select(entry.id, true);
  };
  const addOverride = (source: ToolbarEntry) => {
    if (full || draft.entries.some(({ id }) => id === source.id)) return;
    const entry = { ...source, project_id: undefined };
    setDraft(groupEntries({ ...draft, entries: [...draft.entries, entry] }));
    setQuery("");
    select(entry.id);
  };
  const save = async () => {
    if (saving) return;
    setError("");
    const invalid = draft.entries.find(
      (entry) =>
        (projectMode && !isOverride(entry) && !entry.label.trim()) ||
        (entry.action === "prompt" &&
          (!entry.label.trim() || !entry.prompt?.trim())) ||
        (entry.action === "command" &&
          (!entry.label.trim() || !entry.command?.trim())) ||
        (entry.action === "agent" &&
          (!entry.agent || (entry.prompt?.trim() && !entry.label.trim()))),
    );
    if (invalid) {
      setInvalidEntry(invalid.id);
      setQuery("");
      select(invalid.id, true);
      return;
    }
    setSaving(true);
    try {
      await onSave(
        {
          ...draft,
          entries: draft.entries.map((entry) => ({
            ...entry,
            label: projectMode ? entry.label : entry.label.trim(),
            prompt: projectMode
              ? entry.prompt?.trim()
                ? entry.prompt
                : undefined
              : entry.prompt?.trim() || undefined,
          })),
        },
        revision,
        selected,
      );
    } catch (reason) {
      setError(getErrorMessage(reason, String(reason)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      {scopeControl && (
        <TerminalToolbarScopeControl
          value={scope}
          control={scopeControl}
          disabled={saving}
          focus={focusScope}
          onChange={requestScope}
        />
      )}
      {!!unmatchedOverrideIds?.length && (
        <p
          role="status"
          className="shrink-0 truncate border-b border-border-subtle bg-bg-secondary px-3 py-2 text-xs text-secondary sm:px-5"
          title={unmatchedOverrideIds.join(", ")}
        >
          {t("terminalToolbar.unmatchedOverrides", {
            ids: unmatchedOverrideIds.join(", "),
          })}
        </p>
      )}
      <form
        className="flex min-h-0 min-w-0 flex-1 flex-col"
        onSubmit={(event) => event.preventDefault()}
        onKeyDown={(event) => {
          if (
            event.key === "Enter" &&
            !event.nativeEvent.isComposing &&
            (event.metaKey || event.ctrlKey)
          ) {
            event.preventDefault();
            void save();
          }
        }}
      >
        <div className="grid min-h-0 flex-1 grid-rows-1 md:grid-cols-[minmax(15rem,0.8fr)_minmax(0,1.4fr)]">
          <fieldset
            ref={listPane}
            disabled={saving}
            className={cn(
              "min-h-0 min-w-0 border-border-subtle md:border-r",
              showDetails && "hidden md:block",
            )}
          >
            <TerminalToolbarList
              entries={rows}
              choices={choices}
              selected={selected}
              query={query}
              full={full}
              label={label}
              detail={detail}
              onQuery={setQuery}
              onSelect={select}
              onAdd={add}
              inherited={inherited}
              onOverride={projectMode ? addOverride : undefined}
              canReorder={
                projectMode ? (entry) => !isOverride(entry) : undefined
              }
              onMove={move}
              onToggle={(entry) =>
                update(entry.id, { visible: !entry.visible })
              }
            />
          </fieldset>
          <div
            key={active?.id}
            className={cn(
              "min-h-0 min-w-0 overflow-y-auto overscroll-contain px-4 py-3 sm:px-6 sm:py-4",
              !showDetails && "hidden md:block",
            )}
          >
            <button
              ref={backButton}
              type="button"
              disabled={saving}
              className="app-button-ghost mb-2 min-h-9 text-sm md:hidden"
              onClick={() => {
                returnToList.current = true;
                setShowDetails(false);
              }}
            >
              <ArrowLeft size={16} aria-hidden="true" />
              {t("terminalToolbar.backToEntries")}
            </button>
            {projectMode && active && fromParent(active) && (
              <p className="mb-3 text-xs text-secondary">
                {t("terminalToolbar.editInherited")}
              </p>
            )}
            <fieldset disabled={saving} className="min-w-0">
              {active ? (
                <TerminalShortcutFields
                  entry={active}
                  agents={choices.filter(({ agent }) => !!agent)}
                  schemes={schemesFor(active)}
                  label={label}
                  focusName={focusName}
                  invalid={invalidEntry === active.id}
                  projectOverride={activeDetail?.overridden}
                  scopeLabel={activeDetail?.scopeLabel}
                  removeLabel={
                    projectMode
                      ? t(
                          isOverride(active)
                            ? "terminalToolbar.restoreInherited"
                            : "terminalToolbar.removeFromProject",
                        )
                      : undefined
                  }
                  update={(changes) => update(active.id, changes)}
                  duplicate={
                    !full &&
                    isToolbarLaunch(active) &&
                    (projectMode || !active.project_id)
                      ? () => add(active, true)
                      : undefined
                  }
                  remove={
                    projectMode && fromParent(active)
                      ? undefined
                      : () => {
                          const index = draft.entries.indexOf(active);
                          const entries = draft.entries.filter(
                            ({ id }) => id !== active.id,
                          );
                          setDraft({ ...draft, entries });
                          select(
                            parent.has(active.id)
                              ? active.id
                              : (entries[Math.min(index, entries.length - 1)]
                                  ?.id ?? parentChanges?.[0]?.id),
                          );
                        }
                  }
                  manage={() => {
                    if (agent) onManage(agent.toolKey, draft, active.id);
                  }}
                />
              ) : (
                <p className="py-5 text-sm text-secondary">
                  {t("terminalToolbar.noEntries")}
                </p>
              )}
            </fieldset>
          </div>
        </div>
        {!projectMode && cloudSyncEnabled && showBackup && (
          <div className="shrink-0 border-t border-border-subtle px-4 pt-3 sm:px-5">
            <AgentLaunchBackup
              revision={savedRevision}
              onSynced={onSynced}
              commitMessage={t("terminalToolbar.backupCommit")}
            />
          </div>
        )}
        <div className="shrink-0 border-t border-border-subtle bg-surface px-4 py-2.5 sm:px-5">
          {error && (
            <p role="alert" className="mb-2 text-sm text-danger">
              {error}
            </p>
          )}
          {!error && (projectRevisionChanged || notice) && (
            <p role="status" className="mb-2 text-sm text-secondary">
              {projectRevisionChanged
                ? t("terminalToolbar.projectRefreshPending")
                : notice}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled={saving}
                className="app-button-ghost text-xs"
                onClick={() => {
                  const initial = groupEntries(defaults);
                  setDraft(initial);
                  setInvalidEntry(undefined);
                  setQuery("");
                  select(initial.entries[0]?.id ?? parentChanges?.[0]?.id);
                }}
              >
                {t(
                  projectMode
                    ? parentChanges
                      ? "terminalToolbar.resetWorktree"
                      : "terminalToolbar.resetProject"
                    : "terminalToolbar.reset",
                )}
              </button>
              {!projectMode && cloudSyncEnabled && (
                <button
                  type="button"
                  disabled={saving}
                  aria-expanded={showBackup}
                  className="app-button-ghost text-xs"
                  onClick={() => setShowBackup(!showBackup)}
                >
                  <Cloud size={15} aria-hidden="true" />
                  {t("terminalToolbar.backup")}
                </button>
              )}
            </div>
            <div className="ml-auto flex items-center gap-2">
              <button
                type="button"
                disabled={saving}
                className="app-button-secondary"
                onClick={onClose}
              >
                {t("common.cancel")}
              </button>
              <button
                type="button"
                disabled={saving}
                className="app-button-primary"
                aria-label={t("common.save")}
                aria-keyshortcuts="Meta+Enter Control+Enter"
                onClick={() => void save()}
              >
                {t("common.save")}
                <kbd
                  aria-hidden="true"
                  className="hidden text-xs opacity-70 sm:inline"
                >
                  {/Mac|iPhone|iPad/.test(navigator.platform)
                    ? "⌘ Enter"
                    : "Ctrl+Enter"}
                </kbd>
              </button>
            </div>
          </div>
        </div>
      </form>
      {pendingScope && scopeControl && (
        <ConfirmDialog
          open
          tone="warning"
          title={t("terminalToolbar.unsavedScopeTitle")}
          message={t("terminalToolbar.unsavedScopeMessage")}
          confirmLabel={t("terminalToolbar.discardAndSwitch")}
          confirmDisabled={
            pendingScope === "project" && !scopeControl.projectReady
          }
          onClose={() => setPendingScope(undefined)}
          onConfirm={async () => scopeControl.onChange(pendingScope)}
        />
      )}
    </>
  );
}
