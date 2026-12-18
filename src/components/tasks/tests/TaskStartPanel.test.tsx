// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { toast } from "sonner";
import { makeProject, makeTool } from "../../../../tests/fixtures/workspace";
import { makeRepositoryTask } from "../../../../tests/fixtures/repositoryTask";
import { createManagedSkill } from "../../../../tests/fixtures/managedSkill";
import {
  readTaskStartPreferences,
  saveTaskStartPreferences,
  defaultTaskStartPreferences,
} from "../../../lib/taskStartPreferences";
import TaskStartPanel from "../TaskStartPanel";
import type {
  RepositoryTask,
  IssuePromptLocation,
  IssuePromptSnapshot,
} from "../../../lib/taskBrowserApi";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) =>
      values ? [key, ...Object.values(values)].join(" ") : key,
  }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: class {} }));
vi.mock("sonner", () => ({
  toast: {
    warning: vi.fn(),
    success: vi.fn(),
    error: vi.fn(),
  },
}));
vi.mock("@tauri-apps/plugin-opener", () => ({
  openUrl: vi.fn(async () => {}),
}));
const source = {
  path: "/projects/demo",
  branch: "main",
  head: "abcdef",
  is_main: true,
  locked: false,
  available: true,
};
vi.mock("../../../hooks/useProjectWorktrees", () => ({
  useProjectWorktrees: () => ({
    worktrees: [source],
    loading: false,
    error: "",
  }),
  refreshProjectWorktrees: vi.fn(async () => {}),
}));
const project = { ...makeProject(), path: source.path };
const preferenceKey = `agent-hub.taskStart:${encodeURIComponent(project.id)}`;
function seedLegacyWorktreePreference() {
  localStorage.setItem(
    preferenceKey,
    JSON.stringify({ version: 1, createNew: true }),
  );
}
const target = {
  session: "agent-hub-agents",
  workspace_id: "w1",
  pane_id: "w1:p1",
  terminal_id: "native-1",
  revision: 1,
  agent_session: null,
};
const agent = {
  ...target,
  pane_id: "w1:p2",
  terminal_id: "native-2",
  agent_session: "agent-session",
};
const createdPath = "/projects/demo-issue-7";
let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  localStorage.clear();
  promptFiles.clear();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(invoke).mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const promptFiles = new Map<string, IssuePromptSnapshot>();
const globalPrompts = { scope: "global" } satisfies IssuePromptLocation;
function projectPrompts(projectId = project.id) {
  return {
    scope: "project",
    project_id: projectId,
    worktree_path: source.path,
  } satisfies IssuePromptLocation;
}
function seedPrompts(
  location: IssuePromptLocation,
  templates: IssuePromptSnapshot["templates"],
) {
  const snapshot = { content: JSON.stringify(templates), templates };
  promptFiles.set(JSON.stringify(location), snapshot);
}

function mockTaskInvoke(
  implementation: (...args: Parameters<typeof invoke>) => Promise<unknown>,
) {
  vi.mocked(invoke).mockImplementation(async (command, args, options) => {
    if (
      args &&
      "location" in args &&
      (command === "task_read_issue_prompts" ||
        command === "task_save_issue_prompt")
    ) {
      const key = JSON.stringify(args.location);
      const current = promptFiles.get(key) ?? { content: null, templates: {} };
      if (command === "task_read_issue_prompts") return current;
      if (
        !("mode" in args) ||
        (args.mode !== "complete" && args.mode !== "refine") ||
        !("template" in args) ||
        !("expected" in args) ||
        args.expected !== current.content
      )
        throw new Error("Changed on disk");
      const templates = { ...current.templates };
      if (typeof args.template === "string")
        templates[args.mode] = args.template;
      else delete templates[args.mode];
      const snapshot = { content: JSON.stringify(templates), templates };
      promptFiles.set(key, snapshot);
      return snapshot;
    }
    return implementation(command, args, options);
  });
}

function Location() {
  const location = useLocation();
  return (
    <output>
      {JSON.stringify({
        path: location.pathname + location.search,
        state: location.state,
      })}
    </output>
  );
}
function taskDetail(task: RepositoryTask, body: string) {
  return { summary: task, body, comments: [], has_more_comments: false };
}
async function submit() {
  await act(async () =>
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
}

it.each([
  ["gitlab", "opened", "review"],
  ["gitlab", "opened", "repair"],
  ["gitlab", "opened", "ci"],
  ["gitlab", "opened", "merge"],
  ["gitlab", "opened", undefined],
  ["gitlab", "closed", undefined],
  ["github", "open", undefined],
  ["github", "open", "ci"],
  ["github", "merged", undefined],
] as const)(
  "previews and explicitly launches the %s %s review operation %s",
  async (provider, state, action) => {
    const task = makeRepositoryTask({
      project_id: project.id,
      provider,
      state,
      ...(provider === "github"
        ? { url: "https://github.com/team/demo/pull/7" }
        : {}),
    });
    const isOpen = state === "open" || state === "opened";
    const effectiveAction = action ?? (isOpen ? "merge" : "review");
    const repairSkill = createManagedSkill({
      id: "mr-agent",
      name: "demo-mr-agent",
      central_path: "/projects/library/mr-agent",
    });
    mockTaskInvoke(async (command) => {
      if (command === "get_managed_skills") return [repairSkill];
      if (command === "get_project_skills") return [];
      if (command === "read_worktree_file") return "# Project instructions";
      if (command === "get_tool_status") return [makeTool("codex")];
      if (command === "herdr_inventory")
        return { installed: true, core_installed: true, sessions: [] };
      if (command === "task_prepare_herdr_workspace")
        return { project_id: project.id, path: source.path, target };
      if (command === "herdr_start_agent")
        return { target: agent, warning: null };
      if (command === "herdr_open")
        return { project_id: project.id, path: source.path, target: agent };
    });
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TaskStartPanel
            task={task}
            detail={taskDetail(task, "Current MR requirements")}
            action={action}
            projects={[project]}
          />
        </MemoryRouter>,
      ),
    );
    const operationPicker = host.querySelector<HTMLButtonElement>(
      'button[aria-label="tasks.reviewActions.operation"]',
    );
    if (isOpen && action === "ci") {
      expect(operationPicker).toBeNull();
      expect(
        [...host.querySelectorAll("dt")].find(
          (term) => term.textContent === "tasks.reviewActions.operation",
        )?.nextElementSibling?.textContent,
      ).toBe("tasks.reviewActions.ci");
    } else {
      expect(operationPicker?.textContent?.trim()).toBe(
        `tasks.reviewActions.${effectiveAction}`,
      );
      await act(async () => operationPicker!.click());
      expect(
        [...document.querySelectorAll('[role="listbox"] [role="option"]')].map(
          (option) => option.textContent?.trim(),
        ),
      ).toEqual(
        isOpen
          ? [
              "tasks.reviewActions.review",
              "tasks.reviewActions.repair",
              "tasks.reviewActions.merge",
            ]
          : ["tasks.reviewActions.review", "tasks.reviewActions.ci"],
      );
      await act(async () => operationPicker!.click());
    }
    const promptPreview = host.querySelector(
      'pre[aria-label="herdr.initialTask"]',
    )!;
    const newWorktree = host.querySelector<HTMLInputElement>(
      'input[type="checkbox"]',
    )!;
    await act(async () => newWorktree.click());
    expect(promptPreview.textContent).toContain(
      "tasks.launch.promptReviewWorktreeCloseout",
    );
    expect(promptPreview.textContent).not.toContain(
      "tasks.launch.promptIssueDelivery",
    );
    expect(promptPreview.textContent).not.toContain(
      "tasks.launch.promptIssueWorktreeCleanup",
    );
    await act(async () => newWorktree.click());
    const preview = promptPreview.textContent;
    expect(preview).not.toContain("tasks.launch.promptReviewWorktreeCloseout");
    expect(preview).toContain(
      `tasks.reviewActions.prompt.${effectiveAction === "repair" ? "mrRepair" : effectiveAction}`,
    );
    if (effectiveAction === "repair") {
      expect(preview).toContain(`$demo-mr-agent "${task.url}" --repair`);
      expect(preview).not.toContain("/projects/library/mr-agent");
      expect(preview).not.toContain("tasks.reviewActions.prompt.repair");
    } else {
      expect(preview).not.toContain("$demo-mr-agent");
    }
    expect(preview).toContain("tasks.reviewActions.instructions");
    expect(preview).toContain(task.url);
    expect(preview?.startsWith("/goal ")).toBe(effectiveAction === "merge");
    if (effectiveAction === "merge") {
      const reference = `${provider === "github" ? "#" : "!"}${task.number}`;
      expect(preview).toContain(
        `tasks.launch.promptReviewReference ${task.repository} ${task.number} ${reference}`,
      );
      expect(preview).not.toContain("Current MR requirements");
    }
    if (effectiveAction === "ci") {
      expect(preview).not.toContain("tasks.reviewActions.prompt.merge");
    }
    expect(preview).not.toContain("tasks.launch.promptInstruction");
    expect(
      vi
        .mocked(invoke)
        .mock.calls.some(([command]) => command === "herdr_start_agent"),
    ).toBe(false);
    await submit();
    expect(invoke).toHaveBeenCalledWith(
      "herdr_start_agent",
      expect.objectContaining({
        input: expect.objectContaining({ prompt: preview }),
      }),
    );
    expect(readTaskStartPreferences(project.id).promptTemplate).toBeNull();
    expect(readTaskStartPreferences(project.id).skills).toEqual([]);
    expect(
      vi
        .mocked(invoke)
        .mock.calls.some(([command]) => command === "create_project_worktree"),
    ).toBe(false);
  },
);

it("falls back to the current operation choices when a closed PR reopens", async () => {
  const task = makeRepositoryTask({
    project_id: project.id,
    provider: "github",
    state: "closed",
  });
  mockTaskInvoke(async (command) => {
    if (command === "get_tool_status") return [makeTool("codex")];
    if (command === "herdr_inventory")
      return { installed: true, core_installed: true, sessions: [] };
    if (command === "read_worktree_file") return "";
    return [];
  });
  const render = async (summary: RepositoryTask) =>
    act(async () =>
      root.render(
        <MemoryRouter>
          <TaskStartPanel
            task={summary}
            detail={taskDetail(summary, "")}
            projects={[project]}
          />
        </MemoryRouter>,
      ),
    );
  const picker = () =>
    host.querySelector<HTMLButtonElement>(
      'button[aria-label="tasks.reviewActions.operation"]',
    )!;

  await render(task);
  await act(async () => picker().click());
  const ci = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
  ].find((option) => option.textContent?.trim() === "tasks.reviewActions.ci")!;
  await act(async () => ci.click());
  expect(picker().textContent?.trim()).toBe("tasks.reviewActions.ci");

  await render({ ...task, state: "open" });
  expect(picker().textContent?.trim()).toBe("tasks.reviewActions.merge");
  expect(
    host.querySelector('pre[aria-label="herdr.initialTask"]')?.textContent,
  ).toMatch(/^\/goal /);
});

it("shows how to run the Goal manually when Codex cannot receive it from the launcher", async () => {
  seedLegacyWorktreePreference();
  const task = makeRepositoryTask({
    project_id: project.id,
    provider: "github",
    state: "open",
  });
  mockTaskInvoke(async (command) => {
    if (command === "get_tool_status") return [makeTool("codex")];
    if (command === "herdr_inventory")
      return { installed: false, core_installed: false, sessions: [] };
    if (command === "read_worktree_file") return "";
    return [];
  });
  await act(async () =>
    root.render(
      <MemoryRouter>
        <TaskStartPanel
          task={task}
          detail={taskDetail(task, "")}
          projects={[project]}
        />
      </MemoryRouter>,
    ),
  );
  expect(
    host.querySelector('pre[aria-label="herdr.initialTask"]')?.textContent,
  ).toMatch(/^\/goal /);
  expect(
    host.querySelector('pre[aria-label="herdr.initialTask"]')?.textContent,
  ).not.toContain("tasks.launch.promptReviewWorktreeCloseout");
  expect(host.textContent).not.toContain("agentLaunch.nativeFallback");
  expect(host.querySelector('[role="alert"]')?.textContent).toBe(
    "tasks.launch.codexReviewGoalUnavailable",
  );
  expect(
    host.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled,
  ).toBe(true);
  await submit();
  expect(invoke).not.toHaveBeenCalledWith(
    "task_native_agent_launch",
    expect.anything(),
  );
});

it.each([
  ["github", "complete", true],
  ["github", "refine", true],
  ["github", "complete", false],
  ["gitlab", "refine", true],
  ["gitlab", "complete", false],
] as const)(
  "launches the %s issue in %s mode (declared Skill: %s)",
  async (provider, mode, declaredWorkflow) => {
    const directive = mode === "refine" ? "promptRefine" : "promptComplete";
    seedLegacyWorktreePreference();
    const task = makeRepositoryTask({
      project_id: project.id,
      kind: "issue",
      provider,
    });
    mockTaskInvoke(async (command, args) => {
      if (command === "get_managed_skills")
        return [
          createManagedSkill({
            id: "router",
            name: "example-router",
            central_path: "/skills/example-router",
          }),
        ];
      if (command === "get_project_skills") return [];
      if (command === "read_worktree_file")
        return declaredWorkflow
          ? `<!-- agent-hub-task-workflow: ${provider}.issue.${mode}=example-router -->`
          : "# Project instructions";
      if (command === "get_tool_status")
        return [
          makeTool("codex"),
          { ...makeTool("claude_code"), installed: false },
        ];
      if (command === "herdr_inventory")
        return { installed: true, core_installed: true, sessions: [] };
      if (command === "create_project_worktree")
        return {
          ...source,
          path: createdPath,
          branch: "issue-7",
          is_main: false,
        };
      if (command === "task_prepare_herdr_workspace")
        return { project_id: project.id, path: source.path, target };
      if (command === "herdr_start_agent") {
        expect(args).toMatchObject({
          target,
          input: {
            kind: "codex",
            name: expect.stringMatching(new RegExp(`^issue-${task.number}-`)),
            tab_label: `issue-${task.number} · ${task.title}`,
            prompt: expect.stringContaining(
              provider === "github"
                ? "/goal tasks.launch.promptIssueWorkflowRules"
                : "Acceptance criteria",
            ),
          },
        });
        return { target: agent, warning: null };
      }
      if (command === "herdr_open")
        return { project_id: project.id, path: source.path, target: agent };
      return undefined;
    });
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TaskStartPanel
            task={task}
            detail={taskDetail(task, "Acceptance criteria")}
            projects={[project]}
          />
          <Location />
        </MemoryRouter>,
      ),
    );
    if (mode === "refine") {
      const picker = host.querySelector<HTMLButtonElement>(
        'button[aria-label="tasks.launch.issueMode"]',
      )!;
      await act(async () => picker.click());
      const options = [
        ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
      ];
      expect(options.map((option) => option.textContent?.trim())).toEqual([
        "tasks.launch.completeIssue",
        "tasks.launch.refineIssue",
      ]);
      await act(async () => options[1].click());
    }
    const panel = host.querySelector('form[aria-label="tasks.launch.title"]');
    expect(panel).not.toBeNull();
    expect(host.querySelector("dialog")).toBeNull();
    const instructions = "Check the retry path.\nKeep the current labels.";
    const input = panel!.querySelector<HTMLTextAreaElement>(
      'textarea[aria-label="tasks.launch.additionalInstructions"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(input, instructions);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const preview = panel?.querySelector('pre[aria-label="herdr.initialTask"]');
    expect(preview?.closest("details")?.open).toBe(false);
    const prompt = preview?.textContent;
    expect(prompt).toMatch(
      /^(?:\/goal )?tasks\.launch\.promptIssueWorkflowRules\b/,
    );
    expect(prompt).toContain(`tasks.launch.${directive}`);
    expect(prompt?.includes("tasks.launch.promptIssueDelivery")).toBe(
      mode === "complete",
    );
    expect(prompt).not.toContain("tasks.launch.promptIssueWorktreeCleanup");
    expect(prompt).toContain(
      provider === "github" ? instructions.replace("\n", " ") : instructions,
    );
    if (provider === "github") {
      expect(prompt?.startsWith("/goal ")).toBe(true);
      expect(prompt?.split("\n")).toHaveLength(1);
      expect(prompt).toContain(task.url);
      expect(prompt).not.toContain("Acceptance criteria");
    }
    if (declaredWorkflow) {
      expect(panel?.textContent).toContain(
        "tasks.launch.workflowSkill $example-router",
      );
      expect(prompt).toContain("tasks.launch.promptWorkflow $example-router");
      expect(prompt?.match(/\$example-router/g)).toHaveLength(1);
      expect(prompt).not.toContain("/skills/example-router");
    } else {
      expect(prompt).not.toContain("$example-router");
      expect(prompt).not.toContain("tasks.launch.promptProjectWorkflow");
    }
    expect(
      vi
        .mocked(invoke)
        .mock.calls.some(([command]) => command === "herdr_start_agent"),
    ).toBe(false);
    expect(
      host.querySelector<HTMLInputElement>('input[type="checkbox"]')?.checked,
    ).toBe(false);
    await submit();
    expect(invoke).toHaveBeenCalledWith(
      "herdr_start_agent",
      expect.objectContaining({ input: expect.objectContaining({ prompt }) }),
    );
    expect(
      vi
        .mocked(invoke)
        .mock.calls.some(([command]) => command === "create_project_worktree"),
    ).toBe(false);
    expect(invoke).toHaveBeenCalledWith("task_prepare_herdr_workspace", {
      projectId: project.id,
      path: source.path,
    });
    expect(invoke).not.toHaveBeenCalledWith("herdr_open", expect.anything());
    const location = JSON.parse(host.querySelector("output")!.textContent!);
    expect(location.path).toBe("/");
    expect(host.querySelector("form")).toBe(panel);
    await act(async () =>
      panel!
        .querySelector<HTMLButtonElement>(
          'button[aria-label="agentSidebar.openTerminal"]',
        )!
        .click(),
    );
    expect(
      JSON.parse(host.querySelector("output")!.textContent!).state
        .herdrAttachment.target,
    ).toEqual(agent);
  },
);

it("shows the project Skill with a custom template and sends added Skills once", async () => {
  const task = makeRepositoryTask({
    project_id: project.id,
    kind: "issue",
    provider: "github",
  });
  const skills = ["project-router", "review"].map((name) =>
    createManagedSkill({ id: name, name, central_path: `/skills/${name}` }),
  );
  saveTaskStartPreferences(project.id, {
    ...defaultTaskStartPreferences,
    skills: skills.map((skill) => ({
      id: `library:${skill.id}`,
      name: skill.name,
      source: "library",
      entryPath: `${skill.central_path}/SKILL.md`,
    })),
  });
  seedPrompts(projectPrompts(), {
    complete: "Check the custom acceptance criteria.",
  });
  mockTaskInvoke(async (command) => {
    if (command === "read_worktree_file")
      return "<!-- agent-hub-task-workflow: github.issue.complete=project-router -->";
    if (command === "get_managed_skills") return skills;
    if (command === "get_project_skills") return [];
    if (command === "get_tool_status") return [makeTool("codex")];
    if (command === "herdr_inventory")
      return { installed: true, core_installed: true, sessions: [] };
    if (command === "task_prepare_herdr_workspace")
      return { project_id: project.id, path: source.path, target };
    if (command === "herdr_start_agent")
      return { target: agent, warning: null };
    if (command === "herdr_open")
      return { project_id: project.id, path: source.path, target: agent };
  });
  await act(async () =>
    root.render(
      <MemoryRouter>
        <TaskStartPanel
          task={task}
          detail={taskDetail(task, "Acceptance criteria")}
          projects={[project]}
        />
      </MemoryRouter>,
    ),
  );
  const prompt = host.querySelector(
    'pre[aria-label="herdr.initialTask"]',
  )?.textContent;
  expect(host.textContent).toContain(
    "tasks.launch.workflowSkill $project-router",
  );
  expect(prompt).toContain("Check the custom acceptance criteria.");
  expect(prompt).toContain("tasks.launch.promptIssueDelivery");
  expect(prompt).not.toContain("tasks.launch.promptIssueWorktreeCleanup");
  expect(prompt).toContain("tasks.launch.promptIssueExtraSkills $review");
  expect(prompt?.match(/\$project-router/g)).toHaveLength(1);
  await submit();
  expect(invoke).toHaveBeenCalledWith(
    "herdr_start_agent",
    expect.objectContaining({ input: expect.objectContaining({ prompt }) }),
  );
});

it("reuses a created worktree after preparation failure and blocks duplicate Agent launches after uncertain startup", async () => {
  const task = makeRepositoryTask({ project_id: project.id, kind: "issue" });
  seedPrompts(globalPrompts, { complete: "Confirm the acceptance criteria." });
  let prepareCount = 0;
  mockTaskInvoke(async (command) => {
    if (command === "get_managed_skills" || command === "get_project_skills")
      return [];
    if (command === "get_tool_status") return [makeTool("codex")];
    if (command === "herdr_inventory")
      return { installed: true, core_installed: true, sessions: [] };
    if (command === "create_project_worktree")
      return { ...source, path: createdPath };
    if (command === "task_prepare_herdr_workspace") {
      if (++prepareCount === 1) throw new Error("Session not ready");
      return { project_id: project.id, path: createdPath, target };
    }
    if (command === "herdr_start_agent")
      return { target: agent, warning: "Inspect startup before retrying" };
    if (command === "herdr_open")
      return { project_id: project.id, path: createdPath, target: agent };
    return undefined;
  });
  await act(async () =>
    root.render(
      <MemoryRouter>
        <TaskStartPanel
          task={task}
          detail={taskDetail(task, "Acceptance criteria")}
          projects={[project]}
        />
        <Location />
      </MemoryRouter>,
    ),
  );
  const preview = host.querySelector('pre[aria-label="herdr.initialTask"]');
  const worktreeOption = host.querySelector<HTMLInputElement>(
    'input[type="checkbox"]',
  )!;
  expect(worktreeOption.labels?.[0]?.textContent).toContain(
    "tasks.launch.newWorktree",
  );
  expect(preview?.textContent).toContain("tasks.launch.promptIssueDelivery");
  expect(preview?.textContent).not.toContain(
    "tasks.launch.promptIssueWorktreeCleanup",
  );
  await act(async () => worktreeOption.click());
  expect(
    document.getElementById(worktreeOption.getAttribute("aria-describedby")!)
      ?.textContent,
  ).toBe("tasks.launch.issueWorktreeCleanupHint");
  const deliveryPrompt = preview?.textContent;
  expect(deliveryPrompt).toContain("Confirm the acceptance criteria.");
  expect(deliveryPrompt).toContain("tasks.launch.promptIssueDelivery");
  expect(deliveryPrompt).toContain("tasks.launch.promptIssueWorktreeCleanup");
  await submit();
  const saved = JSON.parse(localStorage.getItem(preferenceKey)!);
  expect(saved).toHaveProperty("version", 1);
  expect(saved).not.toHaveProperty("createNew");
  expect(toast.error).toHaveBeenCalledWith("Session not ready");
  await submit();
  expect(invoke).toHaveBeenCalledWith(
    "herdr_start_agent",
    expect.objectContaining({
      input: expect.objectContaining({ prompt: deliveryPrompt }),
    }),
  );
  expect(host.textContent).toContain("Inspect startup before retrying");
  expect(toast.warning).toHaveBeenCalledWith("Inspect startup before retrying");
  expect(JSON.parse(host.querySelector("output")!.textContent!).path).toBe("/");
  expect(
    host.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled,
  ).toBe(true);
  await submit();
  expect(JSON.parse(host.querySelector("output")!.textContent!).path).toBe("/");
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>(
        'button[aria-label="agentSidebar.openTerminal"]',
      )!
      .click(),
  );
  expect(
    vi
      .mocked(invoke)
      .mock.calls.filter(([command]) => command === "create_project_worktree"),
  ).toHaveLength(1);
  expect(
    vi
      .mocked(invoke)
      .mock.calls.filter(([command]) => command === "herdr_start_agent"),
  ).toHaveLength(1);
  expect(JSON.parse(host.querySelector("output")!.textContent!).path).toContain(
    encodeURIComponent(createdPath),
  );
});

it("remembers reusable choices on close while refreshing issue context and Agent identity", async () => {
  let task = makeRepositoryTask({
    project_id: project.id,
    kind: "issue",
    number: 7,
  });
  const skill = createManagedSkill({
    id: "review",
    name: "review",
    central_path: "/projects/library/review",
  });
  mockTaskInvoke(async (command) => {
    if (command === "get_managed_skills") return [skill];
    if (command === "get_project_skills") return [];
    if (command === "get_tool_status")
      return [makeTool("codex"), makeTool("claude_code")];
    if (command === "herdr_inventory")
      return { installed: true, sessions: [{ name: "runner", running: true }] };
    if (command === "herdr_ensure")
      return { project_id: project.id, path: source.path, target };
    if (command === "herdr_start_agent")
      return { target: agent, warning: null };
    if (command === "herdr_open")
      return { project_id: project.id, path: source.path, target: agent };
  });
  const render = () =>
    act(async () =>
      root.render(
        <MemoryRouter>
          <TaskStartPanel
            key={task.number}
            task={task}
            detail={taskDetail(task, `Acceptance ${task.number}`)}
            projects={[project, { ...project, id: "other" }]}
          />
        </MemoryRouter>,
      ),
    );
  await render();
  expect(
    host.querySelector('[role="combobox"][aria-label="tasks.project"]'),
  ).toBeNull();
  const originalName = host.querySelector<HTMLInputElement>(
    'input[aria-label="settings.agentName"]',
  )!.value;
  await act(async () =>
    host
      .querySelector<HTMLInputElement>('fieldset input[type="checkbox"]')!
      .click(),
  );
  const change = async (selector: string, value: string) =>
    act(async () => {
      const node = host.querySelector<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >(selector)!;
      const prototype =
        node.tagName === "TEXTAREA"
          ? HTMLTextAreaElement.prototype
          : HTMLSelectElement.prototype;
      Object.getOwnPropertyDescriptor(prototype, "value")!.set!.call(
        node,
        value,
      );
      node.dispatchEvent(
        new Event(node.tagName === "TEXTAREA" ? "input" : "change", {
          bubbles: true,
        }),
      );
    });
  const picker = host.querySelector<HTMLButtonElement>(
    'button[aria-label="tasks.launch.agent"]',
  )!;
  const send = host.querySelector('button[type="submit"]')!;
  expect(picker.parentElement?.nextElementSibling).toBe(send);
  expect(picker.querySelector("img")).not.toBeNull();
  await act(async () => picker.click());
  const claude = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
  ].find((option) => option.textContent?.trim() === "claude_code");
  expect(claude).toBeDefined();
  await act(async () => claude?.click());
  await change('select[aria-label="herdr.session"]', "runner");
  seedPrompts(globalPrompts, { complete: "Check baseline behavior" });
  await change(
    'textarea[aria-label="tasks.launch.promptTemplate"]',
    "Use regression checks",
  );
  await act(async () =>
    [...host.querySelectorAll<HTMLButtonElement>('button[type="button"]')]
      .find((button) => button.textContent === "common.save")
      ?.click(),
  );
  expect(
    promptFiles.get(JSON.stringify(projectPrompts()))?.templates.complete,
  ).toBe("Use regression checks");
  await act(async () => root.render(null));
  const saved = readTaskStartPreferences(project.id);
  expect(saved).toMatchObject({
    session: "runner",
    agentKind: "claude",
    promptTemplate: null,
    skills: [{ id: "library:review" }],
  });
  expect(JSON.stringify(saved)).not.toContain("Acceptance 7");
  expect(JSON.stringify(saved)).not.toContain(originalName);
  task = { ...task, key: "demo/8", number: 8 };
  await render();
  const prompt = host.querySelector(
    'pre[aria-label="herdr.initialTask"]',
  )!.textContent;
  expect(prompt).toContain("Use regression checks");
  expect(prompt).toContain("$review");
  expect(prompt).not.toContain("/projects/library/review");
  expect(prompt).toContain("Acceptance 8");
  expect(prompt).not.toContain("Acceptance 7");
  const newName = host.querySelector<HTMLInputElement>(
    'input[aria-label="settings.agentName"]',
  )!.value;
  expect(newName).not.toBe(originalName);
  await submit();
  expect(invoke).toHaveBeenCalledWith(
    "herdr_start_agent",
    expect.objectContaining({
      input: expect.objectContaining({
        kind: "claude",
        name: newName,
        prompt,
      }),
    }),
  );
  saveTaskStartPreferences("other", {
    ...defaultTaskStartPreferences,
    promptTemplate: "Legacy project template",
  });
  task = { ...task, project_id: "other", key: "other/9", number: 9 };
  await render();
  const preview = () =>
    host.querySelector('pre[aria-label="herdr.initialTask"]')?.textContent;
  expect(preview()).toContain("Check baseline behavior");
  expect(preview()).not.toContain("Use regression checks");
  expect(preview()).toContain("Acceptance 9");
  expect(preview()).not.toContain("Legacy project template");
  expect(preview()).not.toContain("$review");

  const scope = host.querySelector<HTMLButtonElement>(
    'button[aria-label="tasks.launch.issueTemplateScope"]',
  )!;
  await act(async () => scope.click());
  await act(async () =>
    [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')]
      .find(
        (button) => button.textContent === "tasks.launch.issueGlobalTemplate",
      )
      ?.click(),
  );
  await change(
    'textarea[aria-label="tasks.launch.promptTemplate"]',
    "Use global checks",
  );
  await act(async () =>
    [...host.querySelectorAll<HTMLButtonElement>('button[type="button"]')]
      .find((button) => button.textContent === "common.save")
      ?.click(),
  );
  expect(preview()).toContain("Use global checks");
  expect(
    promptFiles.get(JSON.stringify(globalPrompts))?.templates.complete,
  ).toBe("Use global checks");

  await act(async () =>
    [...host.querySelectorAll<HTMLButtonElement>('button[type="button"]')]
      .find(
        (button) => button.textContent === "tasks.launch.resetIssueTemplate",
      )
      ?.click(),
  );
  expect(preview()).toContain("tasks.launch.promptComplete");
  expect(preview()).not.toContain("Use global checks");
});

it("blocks a missing saved Skill and lets the user remove it before starting", async () => {
  saveTaskStartPreferences(project.id, {
    ...defaultTaskStartPreferences,
    skills: [
      {
        id: "library:missing",
        name: "removed-skill",
        entryPath: "/projects/removed/SKILL.md",
        source: "library",
      },
    ],
  });
  const task = makeRepositoryTask({ project_id: project.id, kind: "issue" });
  mockTaskInvoke(async (command) => {
    if (command === "get_managed_skills" || command === "get_project_skills")
      return [];
    if (command === "get_tool_status") return [makeTool("codex")];
    if (command === "herdr_inventory") return { installed: true, sessions: [] };
  });
  await act(async () =>
    root.render(
      <MemoryRouter>
        <TaskStartPanel
          task={task}
          detail={taskDetail(task, "Acceptance")}
          projects={[project]}
        />
      </MemoryRouter>,
    ),
  );
  expect(
    host.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled,
  ).toBe(true);
  await submit();
  expect(
    vi
      .mocked(invoke)
      .mock.calls.some(([command]) => command === "herdr_start_agent"),
  ).toBe(false);
  await act(async () =>
    host.querySelector<HTMLButtonElement>("fieldset button")!.click(),
  );
  expect(
    host.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled,
  ).toBe(false);
  expect(
    host.querySelector('pre[aria-label="herdr.initialTask"]')!.textContent,
  ).not.toContain("removed-skill");
});
