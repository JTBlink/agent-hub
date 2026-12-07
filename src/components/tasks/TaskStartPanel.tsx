import { useDefaultAgentKey } from "../../hooks/useDefaultAgentKey";
import { useEffect, useRef, useState } from "react";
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
import { automationAgentOptions } from "../../lib/automationAgents";
import { taskContext } from "../../lib/taskContext";
import { composeTaskPrompt } from "../../lib/taskPrompt";
import { useTaskStartPreferences } from "../../hooks/useTaskStartPreferences";
import { useTaskStartSkills } from "../../hooks/useTaskStartSkills";
import { launchTaskAgent, type TaskLaunchResult } from "../../lib/taskLaunch";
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
import { TaskPromptPanel } from "./TaskPromptPanel";
import { reviewActions, type ReviewAction } from "../../lib/taskReviewActions";

export default function TaskStartPanel({
  task,
  action: initialAction,
  projects,
  onClose,
  onBusyChange,
}: {
  task: RepositoryTask;
  action?: ReviewAction;
  projects: Project[];
  onClose: () => void;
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
  const [detail, setDetail] = useState<RepositoryTaskDetail | null>(null);
  const actions = reviewActions(detail?.summary ?? task);
  const [action, setAction] = useState<ReviewAction | undefined>(
    initialAction ??
      (task.provider === "gitlab" && actions.includes("repair")
        ? "repair"
        : undefined),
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
  const [name, setName] = useState(
    () => `task-${task.number}-${crypto.randomUUID().slice(0, 6)}`,
  );
  const template =
    preferences.promptTemplate ??
    (action ? "" : t("tasks.launch.promptInstruction"));
  const prompt = composeTaskPrompt(
    [
      template,
      ...(action
        ? [
            t("tasks.reviewActions.instructions"),
            t(`tasks.reviewActions.prompt.${mrRepair ? "mrRepair" : action}`),
            ...(mrRepair && repairSkill
              ? [`$${repairSkill.name} ${JSON.stringify(task.url)} --repair`]
              : []),
          ]
        : []),
    ].join("\n\n"),
    selectedSkills,
    detail
      ? taskContext(detail.summary, detail.body, detail.development).text
      : "",
    {
      skills: t("tasks.launch.promptSkills"),
      skillInstructions: t("tasks.launch.promptSkillInstructions"),
      task: t("tasks.launch.promptTask"),
    },
  );
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [created, setCreated] = useState<ProjectWorktree | null>(null);
  const [result, setResult] = useState<TaskLaunchResult | null>(null);
  const pending = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  useEffect(() => {
    formRef.current?.focus();
  }, []);
  useEffect(() => {
    let disposed = false;
    const requestId = crypto.randomUUID();
    void Promise.all([
      api.getRepositoryTaskDetail(task, 1, requestId),
      api.getToolStatus(),
      getHerdrInventory(),
    ])
      .then(([detail, tools, inventory]) => {
        if (disposed) return;
        setDetail(detail);
        setTools(tools);
        setInventory(inventory);
        setError("");
      })
      .catch((error) => {
        if (!disposed) setError(getErrorMessage(error, errorFallback));
      })
      .finally(() => {
        if (!disposed) setLoading(false);
      });
    return () => {
      disposed = true;
      void api.cancelTaskQuery(requestId).catch(() => {});
    };
  }, [task, retry, errorFallback]);
  const openResult = (value: TaskLaunchResult) => {
    if (!value.attachment) {
      if (!value.warning) toast.success(t("agentLaunch.nativeSubmitted"));
      onClose();
      return;
    }
    navigate(worktreeUrl(value.attachment.project_id, value.attachment.path), {
      state: {
        preserveSidebar: true,
        herdrAttachment: value.attachment,
        projectId: value.attachment.project_id,
        context: detail
          ? taskContext(detail.summary, detail.body, detail.development)
          : undefined,
      },
    });
    onClose();
  };
  const newTree = createNew && !!source?.head;
  const promptTooLong = new TextEncoder().encode(prompt).length > 32768;
  const launchBlocked =
    loading ||
    !actionAllowed ||
    trees.loading ||
    !detail ||
    !inventory ||
    !kindAvailable ||
    !sessionAvailable ||
    missingSkills ||
    ((mrRepair || selectedSkills.length > 0) && skills.loading) ||
    !source?.available ||
    !prompt.trim() ||
    promptTooLong ||
    !/^[a-z][a-z0-9_-]{0,31}$/.test(name) ||
    (newTree && (!branch.trim() || !destination.trim()));
  const submit = async () => {
    if (busy || pending.current) return;
    if (result) {
      openResult(result);
      return;
    }
    if (launchBlocked || !source || !project) return;
    if (!settings.flush()) toast.error(t("tasks.launch.saveFailed"));
    pending.current = true;
    setBusy(true);
    onBusyChange?.(true);
    setError("");
    try {
      let path = created?.path ?? source.path;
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
        await refreshProjectWorktrees(projectId);
      }
      const value = await launchTaskAgent({
        projectId,
        path,
        session,
        kind,
        name,
        prompt,
      });
      setResult(value);
      if (!value.warning) openResult(value);
    } catch (error) {
      setError(getErrorMessage(error, t("common.error")));
    } finally {
      pending.current = false;
      setBusy(false);
      onBusyChange?.(false);
    }
  };
  const locked = busy || !!result;
  const pathLocked = locked || !!created;
  return (
    <form
      ref={formRef}
      tabIndex={-1}
      aria-label={t("tasks.launch.title")}
      aria-busy={busy}
      className="task-start-form min-w-0 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="task-start-fields space-y-3 p-3">
        {task.kind === "review" && (
          <label className="block space-y-1">
            <span>{t("tasks.reviewActions.operation")}</span>
            <ThemedSelect
              aria-label={t("tasks.reviewActions.operation")}
              value={action ?? ""}
              disabled={locked}
              className="w-full"
              onChange={(event) => {
                setAction(actions.find((item) => item === event.target.value));
                setOperationSkills(null);
              }}
            >
              <option value="">{t("tasks.start")}</option>
              {actions.map((item) => (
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
            disabled={pathLocked || !source?.head}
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
            action ? setOperationSkills(skills) : settings.update({ skills })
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
        <TaskPromptPanel
          prompt={prompt}
          template={template}
          disabled={locked}
          onTemplateChange={(promptTemplate) =>
            settings.update({ promptTemplate })
          }
        />
      </div>
      <div className="task-start-footer space-y-2 border-t border-border-subtle p-3">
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
            {t("tasks.launch.promptTooLong")}
          </p>
        )}
        {created && !result && (
          <p className="break-words text-xs text-muted">
            {t("tasks.launch.worktreeCreated")}: {created.path}
          </p>
        )}
        {(error || trees.error) && (
          <p role="alert" className="break-words text-xs text-danger">
            {error || trees.error}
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
        <div className="flex flex-wrap justify-end gap-2">
          <button
            type="button"
            className="app-button-ghost mr-auto px-2"
            disabled={pathLocked}
            onClick={() => {
              settings.reset();
              setOperationSkills(null);
            }}
          >
            {t("tasks.launch.reset")}
          </button>

          {error && !detail && (
            <button
              type="button"
              className="app-button-secondary"
              onClick={() => {
                setLoading(true);
                setRetry((value) => value + 1);
              }}
            >
              {t("common.retry")}
            </button>
          )}
          <div className="ml-auto flex min-w-0 max-w-full items-center gap-2">
            <AgentSelect
              agents={agentChoices}
              value={kind}
              label={t("tasks.launch.agent")}
              title={t("tasks.launch.agent")}
              onChange={(agentKind) => settings.update({ agentKind })}
              disabled={locked || !options.length}
              className="gap-2"
            />
            <button
              type="submit"
              className="app-button-primary h-8 shrink-0"
              disabled={busy || (!result && (launchBlocked || !project))}
            >
              {busy || loading
                ? t("common.loading")
                : result
                  ? t(
                      result.native
                        ? "common.close"
                        : "tasks.launch.openWorkspace",
                    )
                  : t("tasks.launch.confirm")}
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
