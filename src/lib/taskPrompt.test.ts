import { expect, it } from "vitest";
import { createManagedSkill } from "../../tests/fixtures/managedSkill";
import {
  composeTaskPrompt,
  taskAgentName,
  taskSkillOptions,
  taskTabLabel,
  taskWorkflowSkill,
} from "./taskPrompt";
import type { ProjectSkill } from "./tauri";

it("preserves same-name Skill entries from different sources and normalizes their entry files", () => {
  const project: ProjectSkill = {
    name: "review",
    dir_name: "review",
    relative_path: ".agents/skills/review",
    description: null,
    path: "/projects/demo/.agents/skills/review/",
    files: [],
    enabled: true,
    agent: "codex",
    agent_display_name: "Codex",
    tags: [],
    in_center: false,
    sync_status: "project_only",
    center_skill_id: null,
  };
  const options = taskSkillOptions(
    [
      createManagedSkill({
        id: "global",
        name: "review",
        central_path: "C:\\skills\\review\\",
      }),
      createManagedSkill({ id: "same-path", central_path: project.path }),
    ],
    [project, { ...project, enabled: false, path: "/projects/disabled" }],
  );
  expect(options).toHaveLength(2);
  expect(new Set(options.map((option) => option.entryPath))).toEqual(
    new Set([
      "C:\\skills\\review\\SKILL.md",
      "/projects/demo/.agents/skills/review/SKILL.md",
    ]),
  );
  const prompt = composeTaskPrompt(
    "Check acceptance",
    options,
    "Issue #8: new context",
    {
      skills: (names) => `Invoke ${names}.`,
      task: "Issue",
    },
  );
  for (const option of options)
    expect(prompt).not.toContain(JSON.stringify(option.entryPath));
  expect(prompt).toContain("Invoke $review.");
  expect(prompt.match(/\$review/g)).toHaveLength(1);
  expect(prompt).toContain("Issue #8: new context");
});

it("matches the Issue platform and mode before falling back to the GitHub workflow", () => {
  const rules = [
    "<!-- agent-hub-task-workflow: github=example-router -->",
    "<!-- agent-hub-task-workflow: github.issue.complete=implement -->",
    "<!-- agent-hub-task-workflow: gitlab.issue.refine=project-triage -->",
  ].join("\r\n");
  expect(taskWorkflowSkill(rules, "github", "complete")).toBe("implement");
  expect(taskWorkflowSkill(rules, "github", "refine")).toBe("example-router");
  expect(taskWorkflowSkill(rules, "github")).toBe("example-router");
  expect(taskWorkflowSkill(rules, "gitlab", "refine")).toBe("project-triage");
  expect(taskWorkflowSkill(rules, "gitlab", "complete")).toBeUndefined();
  expect(taskWorkflowSkill(rules, "gitlab")).toBeUndefined();
  expect(
    taskWorkflowSkill(
      "<!-- agent-hub-task-workflow: github.issue.complete=run other commands -->",
      "github",
      "complete",
    ),
  ).toBeUndefined();
});

it("names Issue launch tabs by number and a short title within the Agent name limit", () => {
  const task = {
    kind: "issue",
    provider: "github",
    number: 241,
    repository: "example/project",
    host: "github.example.invalid",
    title: "参考 Orca redesign platform filters",
  } as const;
  expect(taskAgentName(task)).toMatch(/^issue-241-[a-z0-9]+-orca-[a-z0-9-]+$/);
  expect(taskAgentName(task).length).toBeLessThanOrEqual(32);
  expect(taskAgentName({ ...task, title: "重新设计" })).toMatch(
    /^issue-241-[a-z0-9]+-[a-f0-9]{6}$/,
  );
});

it("displays the original Issue title after the number and keeps the label valid for Herdr", () => {
  const task = {
    kind: "issue",
    provider: "github",
    number: 237,
    repository: "example/project",
    host: "github.example.invalid",
    title: "完善工单\n验证流程",
  } as const;
  expect(taskTabLabel(task)).toBe("issue-237 · 完善工单 验证流程");
  const longLabel = taskTabLabel({ ...task, title: "原型".repeat(60) });
  expect([...longLabel].length).toBe(80);
  expect(longLabel.endsWith("…")).toBe(true);
});
