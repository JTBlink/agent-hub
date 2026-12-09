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
  legacyIssueTemplate,
  instructions,
  issueMode,
  ownsWorktree,
  action,
  mrRepair,
  repairSkill,
  selectedSkills,
  interactiveCodex,
}: {
  task: RepositoryTask;
  detail: RepositoryTaskDetail | null;
  sourcePath?: string;
  templateOverride: string | null;
  legacyIssueTemplate: string | null;
  instructions: string;
  issueMode: IssueLaunchMode;
  ownsWorktree: boolean;
  action?: ReviewAction;
  mrRepair: boolean;
  repairSkill?: TaskSkill;
  selectedSkills: TaskSkill[];
  interactiveCodex: boolean;
}) {
  const { t } = useTranslation();
  const defaultGitHub =
    task.provider === "github" &&
    templateOverride === null &&
    legacyIssueTemplate === null;
  const issue = task.kind === "issue";
  const refine = issue && issueMode === "refine";
  const issueDirective = refine
    ? "tasks.launch.promptRefine"
    : "tasks.launch.promptComplete";
  const defaultIssueTemplate = issue
    ? [
        t("tasks.launch.promptIssueContext"),
        legacyIssueTemplate ?? t(issueDirective),
      ].join("\n\n")
    : "";
  const template =
    templateOverride ??
    (issue
      ? defaultIssueTemplate
      : action
        ? ""
        : t("tasks.launch.promptInstruction"));
  const workflow = useTaskStartWorkflow(
    task.project_id,
    task.provider,
    issue || (defaultGitHub && !selectedSkills.length) ? sourcePath : undefined,
    issue ? issueMode : undefined,
  );
  const automateReview = task.kind === "review" && action === "merge";
  const useGoal =
    interactiveCodex && ((defaultGitHub && issue) || automateReview);
  const additionalInstructions = instructions.trim();
  const composed = composeTaskPrompt(
    [
      ...(issue ? [t("tasks.launch.promptIssueWorkflowRules")] : []),
      ...(workflow.skill
        ? [t("tasks.launch.promptWorkflow", { skill: `$${workflow.skill}` })]
        : []),
      template,
      ...(refine && (templateOverride !== null || legacyIssueTemplate !== null)
        ? [
            t(
              legacyIssueTemplate === null
                ? "tasks.launch.promptRefineScope"
                : "tasks.launch.promptRefine",
            ),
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
      ...(issue && !refine ? [t("tasks.launch.promptIssueDelivery")] : []),
      ...(ownsWorktree
        ? [
            t(
              task.kind === "issue"
                ? "tasks.launch.promptIssueWorktreeCleanup"
                : "tasks.launch.promptReviewWorktreeCloseout",
            ),
          ]
        : []),
      ...(additionalInstructions
        ? [
            `${t("tasks.launch.additionalInstructions")}\n${additionalInstructions}`,
          ]
        : []),
    ].join("\n\n"),
    selectedSkills.filter(
      (skill) =>
        skill.name !== workflow.skill &&
        (!mrRepair || skill.name !== repairSkill?.name),
    ),
    useGoal
      ? t(
          automateReview
            ? "tasks.launch.promptReviewReference"
            : "tasks.launch.promptIssueReference",
          {
            repository: task.repository,
            number: task.number,
            reference: `${task.provider === "gitlab" ? "!" : "#"}${task.number}`,
            url: task.url,
          },
        )
      : detail
        ? taskContext(detail.summary, detail.body, detail.development).text
        : "",
    {
      skills: (names) =>
        t(
          issue
            ? "tasks.launch.promptIssueExtraSkills"
            : "tasks.launch.promptSkills",
          {
            names,
          },
        ),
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
