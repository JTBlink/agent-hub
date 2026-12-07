import { useTranslation } from "react-i18next";
import type {
  RepositoryTask,
  RepositoryTaskDetail,
} from "../lib/taskBrowserApi";
import { taskContext } from "../lib/taskContext";
import {
  composeTaskPrompt,
  type IssueLaunchMode,
  type TaskSkill,
} from "../lib/taskPrompt";
import type { ReviewAction } from "../lib/taskReviewActions";
import { useTaskStartWorkflow } from "./useTaskStartWorkflow";

export function useTaskStartPrompt({
  task,
  detail,
  sourcePath,
  templateOverride,
  issueMode,
  action,
  mrRepair,
  repairSkill,
  selectedSkills,
  skillOptions,
  interactiveCodex,
}: {
  task: RepositoryTask;
  detail: RepositoryTaskDetail | null;
  sourcePath?: string;
  templateOverride: string | null;
  issueMode: IssueLaunchMode;
  action?: ReviewAction;
  mrRepair: boolean;
  repairSkill?: TaskSkill;
  selectedSkills: TaskSkill[];
  skillOptions: TaskSkill[];
  interactiveCodex: boolean;
}) {
  const { t } = useTranslation();
  const defaultGitHub = task.provider === "github" && templateOverride === null;
  const githubIssue = defaultGitHub && task.kind === "issue";
  const refine = task.kind === "issue" && issueMode === "refine";
  const template =
    templateOverride ??
    (refine
      ? t("tasks.launch.promptRefine")
      : action
        ? ""
        : t(
            githubIssue
              ? "tasks.launch.promptGoal"
              : "tasks.launch.promptInstruction",
          ));
  const workflow = useTaskStartWorkflow(
    task.project_id,
    defaultGitHub && !selectedSkills.length ? sourcePath : undefined,
  );
  const workflowEntry = skillOptions.find(
    (skill) => skill.name === workflow.skill,
  );
  const useGoal = githubIssue && interactiveCodex;
  const composed = composeTaskPrompt(
    [
      template,
      ...(refine && templateOverride !== null
        ? [t("tasks.launch.promptRefine")]
        : []),
      ...(defaultGitHub
        ? [
            workflow.skill
              ? t("tasks.launch.promptWorkflow", {
                  skill: `$${workflow.skill}`,
                })
              : t("tasks.launch.promptProjectWorkflow"),
          ]
        : []),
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
    workflowEntry ? [workflowEntry, ...selectedSkills] : selectedSkills,
    useGoal
      ? t("tasks.launch.promptIssueReference", {
          repository: task.repository,
          number: task.number,
          url: task.url,
        })
      : detail
        ? taskContext(detail.summary, detail.body, detail.development).text
        : "",
    {
      skills: t("tasks.launch.promptSkills"),
      skillInstructions: t("tasks.launch.promptSkillInstructions"),
      task: t("tasks.launch.promptTask"),
    },
  );
  const objective = useGoal ? composed.replace(/\s+/g, " ").trim() : "";
  const prompt = useGoal ? `/goal ${objective}` : composed;
  return {
    prompt,
    template,
    useGoal,
    workflowLoading: workflow.loading,
    workflowSkill: workflow.skill,
    promptTooLong:
      [...objective].length > 4000 ||
      new TextEncoder().encode(prompt).length > 32768,
  };
}
