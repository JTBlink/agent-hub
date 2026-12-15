import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  FolderCog,
  LoaderCircle,
  Rows2,
  SlidersHorizontal,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import { herdrEnabled } from "@app/herdr";
import { queuePreviewWeb } from "../../features/preview/shared/openRequests";
import { useAgentLaunchSettings } from "../../hooks/useAgentLaunchSettings";
import { useProjectShortcuts } from "../../hooks/useProjectShortcuts";
import { useTerminalToolbarSettings } from "../../hooks/useTerminalToolbarSettings";
import { selectedLaunchScheme } from "../../lib/agentLaunchConfig";
import { createEditorResume } from "../../lib/editorResume";
import { rebaseProjectShortcutDraft } from "../../lib/projectShortcutDraft";
import { herdrAgents, installedTerminalAgents } from "../../lib/terminalAgents";
import { worktreeDirectoryName } from "../../lib/worktreeApi";
import {
  defaultTerminalToolbar,
  isCodexGoal,
  isToolbarLaunch,
  terminalLaunchFor,
  toolbarActions,
  type ProjectShortcuts,
  type ShortcutIntent,
  type ToolbarEntry,
  type ToolbarPreferences,
} from "../../lib/terminalToolbar";
import type { RenderTerminalToolbar } from "./TerminalActionBar";
import { TerminalPasteButton } from "./TerminalPasteButton";
import { TerminalShortcutIcon } from "./TerminalShortcutIcon";
import { TerminalToolbarEditor } from "./TerminalToolbarEditor";
import type { ToolbarScope } from "./TerminalToolbarScopeControl";

interface ToolbarEdit {
  revision: string;
  worktreeKey?: string;
  preferences: ToolbarPreferences;
  draft?: ToolbarPreferences;
  selectedId?: string;
  focusScope?: boolean;
  projectSnapshot?: ProjectShortcuts;
  notice?: string;
}

const toolbarDraft = createEditorResume<ToolbarEdit>("terminalToolbarResume");

type PinnedTerminalActions = Parameters<RenderTerminalToolbar>[0];

export function useTerminalQuickToolbar({
  tools,
  projects = [],
  projectId,
  worktreePath,
  canAdd,
  onLaunch,
  hasFocusedPane,
  onClipboardHistory,
}: {
  tools: readonly { key: string; installed: boolean }[];
  projects?: readonly { id: string; name: string }[];
  projectId?: string;
  worktreePath?: string;
  canAdd: boolean;
  hasFocusedPane?: () => boolean;
  onClipboardHistory?: () => void;
  onLaunch: (
    entry: ToolbarEntry,
    launch: ShortcutIntent,
    schemeName?: string,
  ) => void | Promise<unknown>;
}) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const launch = useAgentLaunchSettings();
  const settings = useTerminalToolbarSettings();
  const document = settings.snapshot?.document;
  const scoped = useProjectShortcuts(
    projectId,
    worktreePath,
    settings.snapshot?.revision,
  );
  const projectSettings = scoped.snapshot;
  const projectChanges = new Set(projectSettings?.changes.map(({ id }) => id));
  const unmatchedOverrides = new Set(projectSettings?.unmatched_override_ids);
  const savedIds = new Set(document?.entries.map(({ id }) => id));
  const [editing, setEditing] = useState<ToolbarEdit>();
  // A launch that checks or delivers to an Agent can take a moment; show it
  // and ignore repeat clicks, which would otherwise send the prompt again.
  const [launchingId, setLaunchingId] = useState<string>();
  const resume = toolbarDraft.read(location.state);
  const editorSession = editing ?? resume;
  const editProject = editorSession?.worktreeKey !== undefined;
  const closeEditor = () => {
    toolbarDraft.forget(location.state);
    setEditing(undefined);
    if (resume)
      navigate(location, {
        replace: true,
        state: { ...location.state, terminalToolbarResume: undefined },
      });
  };
  const agents = installedTerminalAgents(tools);
  const defaults = defaultTerminalToolbar(agents, herdrEnabled);
  const preferences = document?.inherit_defaults
    ? {
        ...defaults,
        show_labels: document.show_labels,
        entries: [
          ...defaults.entries.filter(
            ({ id }) => !document.entries.some((entry) => entry.id === id),
          ),
          ...document.entries,
        ],
      }
    : (document ?? defaults);
  const openEditor = (scope: ToolbarScope, focusScope = false) => {
    if (scope === "project") {
      if (projectSettings)
        setEditing({
          revision: projectSettings.revision,
          worktreeKey: scoped.key,
          preferences: { ...preferences, entries: projectSettings.changes },
          projectSnapshot: projectSettings,
          focusScope,
        });
      else scoped.reload();
    } else if (settings.snapshot) {
      setEditing({
        revision: settings.snapshot.revision,
        preferences,
        focusScope,
      });
    } else {
      void settings.reload();
    }
  };
  const workspaceEntries = projectSettings
    ? [
        ...preferences.entries.filter(
          (entry) =>
            !isToolbarLaunch(entry) ||
            (!savedIds.has(entry.id) &&
              !unmatchedOverrides.has(entry.id) &&
              !projectSettings.entries.some(({ id }) => id === entry.id)),
        ),
        ...projectSettings.entries,
      ]
    : preferences.entries.filter(
        (entry) =>
          (!entry.project_id || entry.project_id === projectId) &&
          (!(scoped.loading || scoped.error) ||
            !isToolbarLaunch(entry) ||
            savedIds.has(entry.id)),
      );
  const latestProject =
    editProject &&
    projectSettings &&
    projectSettings.revision !== editorSession?.revision
      ? projectSettings
      : undefined;
  const updateProjectEditor = (
    session: ToolbarEdit,
    latest: ProjectShortcuts,
    selectedId?: string,
    draft?: ToolbarPreferences,
  ) => {
    const entries = draft?.entries ?? latest.changes;
    setEditing({
      ...session,
      revision: latest.revision,
      preferences: { ...session.preferences, entries: latest.changes },
      projectSnapshot: latest,
      draft,
      selectedId: entries.some(({ id }) => id === selectedId)
        ? selectedId
        : undefined,
      focusScope: false,
      notice: draft ? t("terminalToolbar.projectDraftRebased") : undefined,
    });
  };
  const choices: ToolbarEntry[] = [
    ...agents.map(({ id }): ToolbarEntry => ({
      id,
      agent: id,
      action: "agent",
      label: "",
      target: "embedded",
      icon: "agent",
      visible: true,
    })),
    ...toolbarActions
      .filter(({ action }) => action !== "sidebar" || herdrEnabled)
      .map(({ action, icon }) => ({
        id: action,
        action,
        icon,
        label: "",
        visible: true,
      })),
  ];

  const label = (entry: ToolbarEntry) => {
    if (entry.label) return entry.label;
    if (entry.agent)
      return (
        herdrAgents.find(({ id }) => id === entry.agent)?.label ?? entry.agent
      );
    const item = toolbarActions.find(({ action }) => action === entry.action);
    if (entry.action === "prompt") return t("terminalToolbar.prompt");
    return item ? t(item.key) : entry.action;
  };
  const scheme = (entry: ToolbarEntry) => {
    const agent = herdrAgents.find(({ id }) => id === entry.agent);
    return agent && launch.snapshot
      ? selectedLaunchScheme(launch.snapshot, agent.toolKey, entry.scheme_id)
      : undefined;
  };
  const unavailable = (
    entry: ToolbarEntry,
    paneActions?: PinnedTerminalActions,
  ) => {
    if (isToolbarLaunch(entry)) {
      if (scoped.error) return scoped.error;
      if (scoped.loading) return t("common.loading");
    }
    if (entry.action === "prompt")
      return entry.prompt?.trim() ? "" : t("terminalToolbar.unavailable");
    if (entry.action === "command")
      return entry.command && canAdd ? "" : t("terminalToolbar.unavailable");
    if (entry.action === "agent") {
      if (!agents.some(({ id }) => id === entry.agent))
        return t("terminalToolbar.missingAgent");
      const goal = isCodexGoal(entry.agent, entry.prompt);
      if (
        (goal || entry.target === "herdr" || entry.dedicated_tab) &&
        !herdrEnabled
      )
        return t("terminalToolbar.noHerdr");
      if (launch.error) return launch.error;
      if (!launch.snapshot) return t("common.loading");
      if (!scheme(entry))
        return t("terminalToolbar.missingScheme", { id: entry.scheme_id });
      if (goal && !entry.dedicated_tab)
        return canAdd ? "" : t("terminalToolbar.unavailable");
      const continuesChat =
        entry.prompt?.trim() && !entry.new_tab && !entry.fresh_context;
      return canAdd || continuesChat || entry.dedicated_tab
        ? ""
        : t("terminalToolbar.unavailable");
    }
    if (entry.action === "browser") return "";
    return paneActions &&
      !paneActions.busy &&
      paneActions.actions.some((action) => action === entry.action)
      ? ""
      : t("terminalToolbar.unavailable");
  };
  const run = (entry: ToolbarEntry, paneActions?: PinnedTerminalActions) => {
    if (unavailable(entry, paneActions)) return;
    const request = terminalLaunchFor(entry);
    if (request) {
      if (launchingId === entry.id) return;
      const launched = onLaunch(
        projectChanges.has(entry.id)
          ? { ...entry, project_id: projectId }
          : entry,
        request,
        entry.scheme_id ? scheme(entry)?.name : undefined,
      );
      if (launched) {
        setLaunchingId(entry.id);
        void launched.finally(() =>
          setLaunchingId((current) =>
            current === entry.id ? undefined : current,
          ),
        );
      }
      return;
    }
    if (entry.action === "browser") {
      queuePreviewWeb("about:blank");
      return;
    }
    const action = paneActions?.actions.find((item) => item === entry.action);
    if (action) {
      paneActions?.run(action);
      return;
    }
  };
  const render = (paneActions?: PinnedTerminalActions) => {
    const splitDown = paneActions?.actions.includes("split_down");
    const pinnedSidebar = document?.entries.some(
      ({ action }) => action === "sidebar",
    );
    const entries = workspaceEntries.filter(
      ({ visible, action }) =>
        visible &&
        (action !== "sidebar" ||
          pinnedSidebar ||
          paneActions?.actions.includes("sidebar")),
    );
    const splitRightIndex = entries.findIndex(
      ({ action }) => action === "split_right",
    );
    if (splitDown && !entries.some(({ action }) => action === "split_down"))
      entries.splice(splitRightIndex + 1, 0, {
        id: "pane-split-down",
        action: "split_down",
        label: t("terminal.splitVertical"),
        icon: "",
        visible: true,
      });
    return (
      <nav
        aria-label={t("terminalToolbar.title")}
        className="flex min-w-0 shrink-0 items-center gap-2 border-t border-border-subtle bg-bg-secondary px-2 py-1"
      >
        <div className="scrollbar-hide flex min-w-0 flex-1 items-center gap-2 overflow-x-auto">
          {[true, false].map((agentGroup) => {
            const closeControl = agentGroup ? null : paneActions?.closeControl;
            const groupEntries = entries.filter(
              (entry) => isToolbarLaunch(entry) === agentGroup,
            );
            if (!groupEntries.length && !closeControl) return null;
            const group = t(
              agentGroup
                ? "terminalToolbar.agents"
                : "terminalToolbar.operations",
            );
            return (
              <div
                key={String(agentGroup)}
                role="group"
                aria-label={group}
                className="flex shrink-0 items-center gap-0.5"
              >
                {closeControl}
                {groupEntries.map((entry) => {
                  const reason = unavailable(entry, paneActions);
                  const name = label(entry);
                  if (entry.action === "paste" && onClipboardHistory) {
                    return (
                      <TerminalPasteButton
                        key={entry.id}
                        label={name}
                        title={`${name} · ${reason || t("terminal.clipboardHistoryHint")}`}
                        unavailable={!!reason}
                        onPaste={() => run(entry, paneActions)}
                        onHistory={onClipboardHistory}
                      >
                        <TerminalShortcutIcon entry={entry} />
                      </TerminalPasteButton>
                    );
                  }
                  const agentDriven = entry.action === "agent";
                  const busy = launchingId === entry.id;
                  const named = isToolbarLaunch(entry);
                  const projectChange = projectChanges.has(entry.id);
                  const projectOverride =
                    projectChange &&
                    (!!document?.entries.some(({ id }) => id === entry.id) ||
                      !entry.project_id);
                  const projectStatus = projectChange
                    ? t(
                        projectOverride
                          ? "terminalToolbar.projectOverride"
                          : "terminalToolbar.projectOnly",
                      )
                    : undefined;
                  const tooltip = [
                    name,
                    projectStatus,
                    agentDriven && t("terminalToolbar.agentDriven"),
                    reason,
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <button
                      key={
                        entry.action === "split_down"
                          ? "pane:split_down"
                          : entry.id
                      }
                      type="button"
                      className={`app-button-ghost flex h-8 shrink-0 items-center justify-center aria-disabled:opacity-50 ${named ? "gap-1 px-2 text-xs" : "w-8 p-0"}`}
                      aria-label={name}
                      aria-description={projectStatus}
                      title={tooltip}
                      aria-disabled={!!reason}
                      aria-busy={busy || undefined}
                      aria-pressed={
                        entry.action === "sidebar"
                          ? paneActions?.sidebarOpen
                          : undefined
                      }
                      onPointerDown={(event) => {
                        if (
                          event.button === 0 &&
                          isToolbarLaunch(entry) &&
                          hasFocusedPane?.()
                        )
                          event.preventDefault();
                      }}
                      onClick={() => run(entry, paneActions)}
                    >
                      {entry.action === "split_down" ? (
                        <Rows2
                          size={15}
                          aria-hidden="true"
                          className="shrink-0"
                        />
                      ) : busy ? (
                        <LoaderCircle
                          size={15}
                          aria-hidden="true"
                          className="shrink-0 text-accent-light motion-safe:animate-spin"
                        />
                      ) : (
                        <TerminalShortcutIcon
                          entry={entry}
                          markAgent
                          markOverride={projectOverride}
                        />
                      )}
                      {named && (
                        <span className="max-w-32 truncate">{name}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
          {paneActions?.controls}
        </div>
        {(settings.error || scoped.error) && (
          <span
            className="max-w-36 min-w-0 truncate text-xs text-danger"
            role="alert"
            title={settings.error || scoped.error}
          >
            {settings.error || scoped.error}
          </span>
        )}
        {scoped.enabled && (
          <button
            type="button"
            className="app-button-ghost flex size-8 shrink-0 items-center justify-center p-0"
            title={t("terminalToolbar.projectTitle")}
            aria-label={t("terminalToolbar.projectTitle")}
            disabled={scoped.loading}
            onClick={() => openEditor("project")}
          >
            <FolderCog size={15} aria-hidden="true" />
          </button>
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
      </nav>
    );
  };
  const editor = editorSession &&
    (!editProject || editorSession.worktreeKey === scoped.key) && (
      <TerminalToolbarEditor
        editorKey={editProject ? editorSession.revision : "global"}
        preferences={editorSession.preferences}
        initialDraft={editorSession.draft}
        focusScope={editorSession.focusScope}
        scopeControl={
          scoped.enabled && worktreePath
            ? {
                worktreePath,
                worktreeName: worktreeDirectoryName(worktreePath),
                projectReady: Boolean(projectSettings) || editProject,
                loading: scoped.loading,
                error: scoped.error,
                onRetry: scoped.reload,
                onChange: (scope) => openEditor(scope, true),
              }
            : undefined
        }
        defaults={editProject ? { ...preferences, entries: [] } : defaults}
        choices={editProject ? choices.filter(isToolbarLaunch) : choices}
        projects={projects}
        projectId={projectId}
        inherited={
          editProject
            ? (document?.entries ?? []).filter(
                (entry) =>
                  isToolbarLaunch(entry) &&
                  (!entry.project_id || entry.project_id === projectId),
              )
            : undefined
        }
        revision={editorSession.revision}
        selectedId={editorSession.selectedId}
        notice={editorSession.notice}
        projectRevisionChanged={!!latestProject}
        unmatchedOverrideIds={
          editProject
            ? (projectSettings ?? editorSession.projectSnapshot)
                ?.unmatched_override_ids
            : undefined
        }
        onRefreshProject={
          latestProject
            ? (selectedId) =>
                updateProjectEditor(editorSession, latestProject, selectedId)
            : undefined
        }
        savedRevision={settings.snapshot?.revision}
        launch={launch}
        label={label}
        onSave={async (draft, revision, selectedId) => {
          const baseline = editorSession.projectSnapshot;
          if (editProject && baseline) {
            const rebase = (latest: ProjectShortcuts) => {
              const rebased = rebaseProjectShortcutDraft(
                baseline,
                draft.entries,
                latest,
              );
              if ("unavailableId" in rebased)
                throw new Error(
                  t("terminalToolbar.projectDraftUnavailable", {
                    id: rebased.unavailableId,
                  }),
                );
              updateProjectEditor(editorSession, latest, selectedId, {
                ...draft,
                entries: rebased.entries,
              });
            };
            if (latestProject) {
              rebase(latestProject);
              return;
            }
            try {
              await scoped.save(draft.entries, revision);
            } catch (error) {
              const latest = await scoped.readCurrent();
              if (!latest || latest.revision === revision) throw error;
              scoped.reload();
              rebase(latest);
              return;
            }
            await settings.reload();
          } else {
            await settings.save(draft, revision);
          }
          closeEditor();
        }}
        onSynced={settings.reload}
        onClose={closeEditor}
        onManage={(agentKey, draft, selectedId) => {
          const id = toolbarDraft.remember({
            ...editorSession,
            draft,
            selectedId,
            focusScope: false,
          });
          setEditing(undefined);
          navigate(location, {
            replace: true,
            state: { ...location.state, terminalToolbarResume: id },
          });
          navigate(`/settings?agent=${encodeURIComponent(agentKey)}#agents`, {
            state: { terminalToolbarSettingsReturn: true },
          });
        }}
      />
    );
  return { render, editor };
}
