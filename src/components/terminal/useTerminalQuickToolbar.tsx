import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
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
  groupShortcuts,
  isCodexGoal,
  isToolbarLaunch,
  terminalLaunchFor,
  toolbarActions,
  TOOLBAR_RECOVERY_PENDING,
  type ProjectShortcuts,
  type ShortcutIntent,
  type ToolbarEntry,
  type ToolbarPreferences,
} from "../../lib/terminalToolbar";
import type { RenderTerminalToolbar } from "./TerminalActionBar";
import { TerminalShortcutBars } from "./TerminalShortcutBars";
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
  /** Remote launch delegates executable detection to the target Core. */
  tools: readonly { key: string; installed: boolean }[] | null;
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
  const toolbarError = (message?: string) =>
    message === TOOLBAR_RECOVERY_PENDING
      ? t("terminalToolbar.recoveryPending")
      : message;
  const projectError = toolbarError(scoped.error);
  const projectSettings = scoped.snapshot;
  const projectChanges = new Set(projectSettings?.changes.map(({ id }) => id));
  const effectiveChanges = new Set(projectChanges);
  for (const entry of projectSettings?.parent_changes ?? [])
    effectiveChanges.add(entry.id);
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
  const agents = tools === null ? herdrAgents : installedTerminalAgents(tools);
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
      if (!settings.snapshot || settings.loading || settings.error)
        return toolbarError(settings.error) || t("common.loading");
      if (projectError) return projectError;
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
        effectiveChanges.has(entry.id)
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
      <TerminalShortcutBars
        {...groupShortcuts(
          entries,
          effectiveChanges,
          savedIds,
          projectSettings?.parent_changes ? projectChanges : undefined,
        )}
        paneActions={paneActions}
        launchingId={launchingId}
        error={toolbarError(settings.error) || projectError}
        onRetry={
          settings.error
            ? settings.loading
              ? undefined
              : settings.reload
            : scoped.loading
              ? undefined
              : scoped.reload
        }
        label={label}
        unavailable={unavailable}
        run={run}
        hasFocusedPane={hasFocusedPane}
        onClipboardHistory={onClipboardHistory}
        projectKey={scoped.key}
        projectEnabled={scoped.enabled}
        projectLoading={scoped.loading}
        openEditor={openEditor}
      />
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
                error: projectError,
                onRetry: scoped.reload,
                onChange: (scope) => openEditor(scope, true),
              }
            : undefined
        }
        defaults={editProject ? { ...preferences, entries: [] } : defaults}
        choices={editProject ? choices.filter(isToolbarLaunch) : choices}
        projects={projects}
        projectSnapshot={
          editProject ? editorSession.projectSnapshot : projectSettings
        }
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
