import { useDefaultAgentKey } from "../../hooks/useDefaultAgentKey";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import * as api from "../../lib/tauri";
import type {
  RepositoryTask,
  RepositoryTaskDetail,
  Project,
  ToolInfo,
} from "../../lib/tauri";
import { herdrEnabled, getHerdrInventory } from "@app/herdr";
import {
  herdrTarget,
  sameHerdrPane,
  type HerdrOpenedWorkspace,
} from "../../integrations/herdr/contracts";
import {
  TASK_AGENT_RUNS_CHANGED,
  type TaskAgentRun,
} from "../../lib/taskAgentRun";
import { automationAgentOptions } from "../../lib/automationAgents";
import { taskContext } from "../../lib/taskContext";
import {
  taskAgentName,
  taskLabelPrefix,
  taskRunPrefix,
  taskTabLabel,
  type IssueLaunchMode,
} from "../../lib/taskPrompt";
import { useTaskStartPreferences } from "../../hooks/useTaskStartPreferences";
import { useTaskStartPrompt } from "../../hooks/useTaskStartPrompt";
import { useTaskStartSkills } from "../../hooks/useTaskStartSkills";
import {
  launchTaskAgent,
  reserveTaskLaunch,
  type TaskLaunchResult,
} from "../../lib/taskLaunch";
import {
  useProjectWorktrees,
  refreshProjectWorktrees,
} from "../../hooks/useProjectWorktrees";
import {
  createProjectWorktree,
  worktreeLabel,
  worktreeUrl,
  type ProjectWorktree,
} from "../../lib/worktreeApi";
import { getErrorMessage } from "../../lib/error";
import { AgentSelect, type AgentSelectChoice } from "../AgentSelect";
import { ThemedSelect } from "../ThemedSelect";
import { TaskStartAdvancedOptions } from "./TaskStartAdvancedOptions";
import { TaskSkillPicker } from "./TaskSkillPicker";
import { TaskIssueModeSelect } from "./TaskIssueModeSelect";
import { TaskPromptPanel } from "./TaskPromptPanel";
import { reviewActions, type ReviewAction } from "../../lib/taskReviewActions";
import { agentPageRequest } from "../../lib/agentSidebarContext";
import { AgentContextCard } from "../AgentContextCard";
import {
  AgentDeliveryCard,
  AgentDeliveryFooter,
  AgentDeliveryInput,
  AgentDeliveryOpenTerminal,
  AgentDeliverySend,
} from "../AgentDeliveryFooter";
import { taskAgentContext } from "./taskPageContext";
import { TaskAgentRunIcon } from "./TaskAgentRunIcon";

export default function TaskStartPanel({
  task,
  detail,
  agentRun,
  action: initialAction,
  projects,
  onBusyChange,
}: {
  task: RepositoryTask;
  detail: RepositoryTaskDetail | null;
  agentRun?: TaskAgentRun;
  action?: ReviewAction;
  projects: Project[];
  onBusyChange?: (busy: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const errorFallback = t("common.error");
  const projectId = task.project_id;
  const settings = useTaskStartPreferences(projectId);
  const { preferences } = settings;
  const {
    session,
    sourcePath,
    createNew,
    agentKind: selectedKind,
  } = preferences;
  const skills = useTaskStartSkills(projectId);
  const project = projects.find((project) => project.id === projectId);
  const trees = useProjectWorktrees(projectId);
  const source = sourcePath
    ? trees.worktrees.find((tree) => tree.path === sourcePath)
    : (trees.worktrees.find((tree) => tree.is_main) ?? trees.worktrees[0]);
  const [branch, setBranch] = useState(
    `${task.kind === "review" ? "review" : "issue"}-${task.number}`,
  );
  const actions = reviewActions(task);
  const launchActions = actions.includes("merge")
    ? actions.filter(
        (item) => item !== (initialAction === "ci" ? "merge" : "ci"),
      )
    : actions;
  const [action, setAction] = useState<ReviewAction | undefined>(
    initialAction ??
      (launchActions.includes("merge") ? "merge" : launchActions[0]),
  );
  const [operationSkills, setOperationSkills] = useState<
    typeof preferences.skills | null
  >(null);
  const mrRepair = task.provider === "gitlab" && action === "repair";
  const actionAllowed = !action || actions.includes(action);
  const [customPath, setCustomPath] = useState<string>();
  const destination =
    customPath ??
    `${(project?.path ?? "").replace(/[\\/]+$/, "")}-${branch.trim().replace(/[\\/]/g, "-")}`;
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [inventory, setInventory] = useState<Awaited<
    ReturnType<typeof getHerdrInventory>
  > | null>(null);
  const options = automationAgentOptions(tools);
  const defaultAgent = useDefaultAgentKey();
  const kind =
    selectedKind ||
    options.find((option) => option.key === defaultAgent)?.kind ||
    options.find((option) => option.kind === "codex")?.kind ||
    options[0]?.kind ||
    "";
  const kindAvailable = options.some((option) => option.kind === kind);
  const agentChoices: AgentSelectChoice[] = options.map((option) => ({
    id: option.kind,
    label: option.display_name,
    toolKey: option.key,
  }));
  if (!kindAvailable) {
    agentChoices.unshift({
      id: kind,
      label: kind
        ? `${kind} · ${t("tasks.launch.unavailable")}`
        : t("herdr.noInstalledAgents"),
      disabled: true,
    });
  }
  const sessionAvailable =
    inventory?.installed === false ||
    !session ||
    !!inventory?.sessions.some((item) => item.name === session && item.running);
  const savedSkills = preferences.skills.map(
    (skill) => skills.options.find((option) => option.id === skill.id) ?? skill,
  );
  const isRepairSkill = (name: string) =>
    /(?:^|[-_])mr[-_](?:agent|repair)$/.test(name);
  const repairSkill =
    skills.options.find(
      (skill) => skill.source === "project" && isRepairSkill(skill.name),
    ) ?? skills.options.find((skill) => isRepairSkill(skill.name));
  const selectedSkills =
    operationSkills ??
    (mrRepair &&
    repairSkill &&
    !savedSkills.some((skill) => skill.name === repairSkill.name)
      ? [...savedSkills, repairSkill]
      : savedSkills);
  const missingSkills =
    !skills.loading &&
    selectedSkills.some(
      (skill) => !skills.options.some((option) => option.id === skill.id),
    );
  const [issueMode, setIssueMode] = useState<IssueLaunchMode>("complete");
  const [instructions, setInstructions] = useState("");
  const [created, setCreated] = useState<ProjectWorktree | null>(null);
  const newTree = issueMode === "complete" && createNew && !!source?.head;
  const templateKey =
    issueMode === "refine" ? "refinementPromptTemplate" : "promptTemplate";
  const [name, setName] = useState(() => taskAgentName(task));
  const backgroundLaunch =
    !!inventory &&
    "core_installed" in inventory &&
    inventory.core_installed === true;
  const {
    prompt,
    template,
    useGoal,
    workflowLoading,
    workflowSkill,
    promptTooLong,
  } = useTaskStartPrompt({
    task,
    detail,
    sourcePath: source?.available ? source.path : undefined,
    templateOverride: preferences[templateKey],
    instructions,
    issueMode,
    ownsWorktree: issueMode === "complete" && (newTree || !!created),
    action,
    mrRepair,
    repairSkill,
    selectedSkills,
    interactiveCodex: kind === "codex" && backgroundLaunch,
  });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [setupError, setSetupError] = useState("");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<TaskLaunchResult | null>(null);
  useEffect(() => {
    let disposed = false;
    void Promise.all([api.getToolStatus(), getHerdrInventory()])
      .then(([tools, inventory]) => {
        if (disposed) return;
        setTools(tools);
        setInventory(inventory);
        setSetupError("");
      })
      .catch((error) => {
        if (!disposed) setSetupError(getErrorMessage(error, errorFallback));
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
    };
  }, [retry, errorFallback]);
  const openTerminal = (attachment: HerdrOpenedWorkspace) => {
    navigate(worktreeUrl(attachment.project_id, attachment.path), {
      state: {
        preserveSidebar: true,
        herdrAttachment: attachment,
        projectId: attachment.project_id,
        context: detail
          ? taskContext(detail.summary, detail.body, detail.development)
          : undefined,
      },
    });
  };
  const currentAttachment =
    agentRun?.path && !result?.warning
      ? {
          project_id: projectId,
          path: agentRun.path,
          target: herdrTarget(agentRun.session, agentRun.pane),
          tab_id: agentRun.pane.tab_id,
        }
      : null;
  const receipt = result?.attachment;
  const matchesReceipt =
    currentAttachment &&
    receipt &&
    currentAttachment.target.session === receipt.target.session &&
    sameHerdrPane(currentAttachment.target, receipt.target);
  const attachment = currentAttachment
    ? { ...(matchesReceipt ? receipt : undefined), ...currentAttachment }
    : receipt;
  const launchCommand =
    !currentAttachment || matchesReceipt ? result?.launchCommand : undefined;
  const launchBlocked =
    loading ||
    !!setupError ||
    !actionAllowed ||
    trees.loading ||
    !detail ||
    !inventory ||
    !kindAvailable ||
    !sessionAvailable ||
    missingSkills ||
    workflowLoading ||
    ((mrRepair || workflowSkill || selectedSkills.length > 0) &&
      skills.loading) ||
    !source?.available ||
    !prompt.trim() ||
    promptTooLong ||
    !/^[a-z][a-z0-9_-]{0,31}$/.test(name) ||
    (newTree && (!branch.trim() || !destination.trim()));
  const submit = async () => {
    if (busy || result?.warning) return;
    if (launchBlocked || !source || !project) return;
    if (!settings.flush()) toast.error(t("tasks.launch.saveFailed"));
    const release = reserveTaskLaunch(task.key);
    if (!release) {
      setError(t("tasks.launch.alreadyStarting"));
      return;
    }
    const notification = backgroundLaunch
      ? toast.loading(t("agentSidebar.sending"))
      : undefined;
    setBusy(true);
    setError("");
    setResult(null);
    if (!backgroundLaunch) onBusyChange?.(true);
    try {
      let path =
        issueMode === "refine" ? source.path : (created?.path ?? source.path);
      if (newTree && !created) {
        const tree = await createProjectWorktree(
          projectId,
          source.path,
          branch.trim(),
          destination.trim(),
        );
        setCreated(tree);
        path = tree.path;
        window.dispatchEvent(new Event("project-git-changed"));
        if (backgroundLaunch)
          void refreshProjectWorktrees(projectId).catch(() => {});
        else await refreshProjectWorktrees(projectId);
      }
      const value = await launchTaskAgent({
        projectId,
        path,
        session,
        kind,
        name,
        tabLabel: taskTabLabel(task),
        scope: {
          runPrefix: taskRunPrefix(task),
          legacyPrefix: taskLabelPrefix(task),
          worktrees: [...trees.worktrees.map((tree) => tree.path), path],
        },
        prompt,
      });
      if (value.attachment || value.warning) setResult(value);
      if (value.attachment)
        window.dispatchEvent(new Event(TASK_AGENT_RUNS_CHANGED));
      if (backgroundLaunch) {
        if (value.warning) toast.warning(value.warning, { id: notification });
        else if (value.alreadyRunning)
          toast.info(t("tasks.launch.alreadyRunning"), {
            id: notification,
          });
        else
          toast.success(t("agentSidebar.sent"), {
            id: notification,
          });
      } else if (!value.warning) {
        if (value.native) toast.success(t("agentLaunch.nativeSubmitted"));
        else if (value.attachment) openTerminal(value.attachment);
      }
    } catch (error) {
      const message = getErrorMessage(error, t("common.error"));
      setError(message);
      if (backgroundLaunch) toast.error(message, { id: notification });
    } finally {
      release();
      setBusy(false);
      if (!backgroundLaunch) onBusyChange?.(false);
    }
  };
  const locked = busy || !!result?.warning;
  const pathLocked = locked || !!created;
  const context = agentPageRequest(taskAgentContext(t, task, project))
    .sections?.[0];
  return (
    <form
      aria-label={t("tasks.launch.title")}
      aria-busy={busy}
      className="flex min-h-0 min-w-0 flex-1 flex-col text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        <AgentContextCard
          title={context?.title ?? task.title}
          showTitle={false}
          fields={context?.fields}
        >
          <div className="space-y-3 border-t border-border-subtle pt-3 text-sm">
            {task.kind === "issue" && (
              <TaskIssueModeSelect
                value={issueMode}
                disabled={locked}
                onChange={setIssueMode}
              />
            )}
            {task.kind === "review" && (
              <label className="block space-y-1">
                <span>{t("tasks.reviewActions.operation")}</span>
                <ThemedSelect
                  aria-label={t("tasks.reviewActions.operation")}
                  value={action ?? ""}
                  disabled={locked}
                  className="w-full"
                  onChange={(event) => {
                    setAction(
                      launchActions.find((item) => item === event.target.value),
                    );
                    setOperationSkills(null);
                  }}
                >
                  {launchActions.map((item) => (
                    <option key={item} value={item}>
                      {t(`tasks.reviewActions.${item}`)}
                    </option>
                  ))}
                </ThemedSelect>
              </label>
            )}
            <label className="block space-y-1">
              <span>{t("tasks.launch.source")}</span>
              <ThemedSelect
                aria-label={t("tasks.launch.source")}
                value={sourcePath || source?.path || ""}
                disabled={pathLocked || trees.loading}
                className="w-full"
                onChange={(event) =>
                  settings.update({ sourcePath: event.target.value })
                }
              >
                {sourcePath && !source && (
                  <option value={sourcePath} disabled>
                    {sourcePath} · {t("tasks.launch.unavailable")}
                  </option>
                )}
                {trees.worktrees.map((tree) => (
                  <option
                    key={tree.path}
                    value={tree.path}
                    disabled={!tree.available}
                  >
                    {worktreeLabel(tree)}
                  </option>
                ))}
              </ThemedSelect>
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={newTree}
                disabled={issueMode === "refine" || pathLocked || !source?.head}
                onChange={(event) =>
                  settings.update({ createNew: event.target.checked })
                }
              />
              {t("tasks.launch.newWorktree")}
              {newTree && (
                <span className="ml-auto min-w-0 break-all font-mono text-muted">
                  {branch}
                </span>
              )}
            </label>
            <TaskSkillPicker
              options={skills.options}
              selected={selectedSkills}
              loading={skills.loading}
              error={skills.error}
              disabled={locked}
              onChange={(skills) =>
                action
                  ? setOperationSkills(skills)
                  : settings.update({ skills })
              }
              onRetry={skills.refresh}
            />
            <TaskStartAdvancedOptions
              showSession={herdrEnabled}
              session={session}
              sessionAvailable={sessionAvailable}
              sessions={inventory?.sessions ?? []}
              newTree={newTree}
              branch={branch}
              destination={created?.path ?? destination}
              name={name}
              locked={locked}
              pathLocked={pathLocked}
              onSessionChange={(session) => settings.update({ session })}
              onBranchChange={setBranch}
              onDestinationChange={setCustomPath}
              onNameChange={setName}
            />
          </div>
        </AgentContextCard>
      </div>
      {(attachment || agentRun) && (
        <div className="flex flex-wrap items-center gap-x-2 px-3 pb-1">
          {attachment && (
            <AgentDeliveryOpenTerminal
              command={launchCommand}
              onOpen={() => openTerminal(attachment)}
              className="m-0"
              icon={<TaskAgentRunIcon state={agentRun?.state} />}
            />
          )}
          {agentRun && (
            <span role="status" className="text-xs text-secondary">
              {t(`tasks.launch.runState.${agentRun.state}`)}
            </span>
          )}
        </div>
      )}
      <div className="shrink-0 space-y-2 border-t border-border-subtle p-3">
        <div className="max-h-[16vh] space-y-2 overflow-y-auto empty:hidden">
          {settings.saveFailed && (
            <p role="alert" className="text-xs text-danger">
              {t("tasks.launch.saveFailed")}
            </p>
          )}
          {(missingSkills ||
            !sessionAvailable ||
            (!trees.loading && !source?.available) ||
            (!loading && !kindAvailable)) && (
            <p role="alert" className="text-xs text-danger">
              {t("tasks.launch.updateUnavailable")}
            </p>
          )}
          {promptTooLong && (
            <p role="alert" className="text-xs text-danger">
              {t(
                useGoal
                  ? "tasks.launch.promptGoalTooLong"
                  : "tasks.launch.promptTooLong",
              )}
            </p>
          )}
          {created && !result && (
            <p className="break-words text-xs text-muted">
              {t("tasks.launch.worktreeCreated")}: {created.path}
            </p>
          )}
          {(error || setupError || trees.error) && (
            <p role="alert" className="break-words text-xs text-danger">
              {error || setupError || trees.error}
            </p>
          )}
          {result?.warning && (
            <p
              role="alert"
              className="whitespace-pre-wrap break-words text-xs text-danger"
            >
              {result.warning}
              {"\n"}
              {t("tasks.launch.inspectFirst")}
            </p>
          )}
          {inventory?.installed === false && (
            <p className="text-xs text-secondary">
              {t("agentLaunch.nativeFallback")}
            </p>
          )}
          {herdrEnabled && inventory?.installed === false && (
            <button
              type="button"
              className="app-button-secondary text-xs"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                onBusyChange?.(true);
                void api
                  .installHerdr()
                  .then(() => {
                    setLoading(true);
                    setRetry((value) => value + 1);
                  })
                  .catch((error) =>
                    setError(getErrorMessage(error, t("common.error"))),
                  )
                  .finally(() => {
                    setBusy(false);
                    onBusyChange?.(false);
                  });
              }}
            >
              {t("herdr.install")}
            </button>
          )}
        </div>
        <AgentDeliveryCard>
          <AgentDeliveryInput
            aria-label={t("tasks.launch.additionalInstructions")}
            placeholder={t("tasks.launch.additionalInstructionsPlaceholder")}
            value={instructions}
            disabled={locked}
            onChange={(event) => setInstructions(event.target.value)}
          />
          <AgentDeliveryFooter
            previewLabel={t("tasks.launch.promptPreview")}
            preview={
              <TaskPromptPanel
                prompt={prompt}
                template={template}
                disabled={locked}
                onTemplateChange={(promptTemplate) =>
                  settings.update({ [templateKey]: promptTemplate })
                }
              />
            }
          >
            <button
              type="button"
              className="app-button-ghost mr-auto min-h-7 px-2 py-0 text-xs"
              disabled={pathLocked}
              onClick={() => {
                settings.reset();
                setOperationSkills(null);
              }}
            >
              {t("tasks.launch.reset")}
            </button>

            {setupError && (
              <button
                type="button"
                className="app-button-secondary"
                disabled={loading}
                onClick={() => {
                  setLoading(true);
                  setRetry((value) => value + 1);
                }}
              >
                {t("common.retry")}
              </button>
            )}
            <div className="agent-delivery-actions">
              <AgentSelect
                agents={agentChoices}
                value={kind}
                label={t("tasks.launch.agent")}
                title={t("tasks.launch.agent")}
                onChange={(agentKind) => settings.update({ agentKind })}
                disabled={locked || !options.length}
                className="agent-delivery-agent"
              />
              {result?.native && result.warning ? (
                <button
                  type="button"
                  className="app-button-ghost h-7 px-2 py-0 text-xs"
                  onClick={() => setResult(null)}
                >
                  {t("common.close")}
                </button>
              ) : (
                <AgentDeliverySend
                  busy={busy || loading}
                  disabled={locked || launchBlocked || !project}
                />
              )}
            </div>
          </AgentDeliveryFooter>
        </AgentDeliveryCard>
      </div>
    </form>
  );
}
