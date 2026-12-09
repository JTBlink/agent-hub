import { beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { launchTaskAgent, reserveTaskLaunch } from "./taskLaunch";
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: class {} }));
beforeEach(() => vi.mocked(invoke).mockReset());
const target = {
  session: "selected-session",
  workspace_id: "w1",
  pane_id: "w1:p1",
  terminal_id: "native-1",
  revision: 1,
  agent_session: null,
};
const workspace = { project_id: "demo", path: "/projects/demo", target };
const input = {
  projectId: "demo",
  path: workspace.path,
  session: target.session,
  kind: "codex",
  name: "issue-7-key-abcdef",
  tabLabel: "issue-7 · Example issue",
  prompt: "Complete the task",
};

it("uses the explicitly selected session and returns an inspection target on unconfirmed startup", async () => {
  vi.mocked(invoke)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(workspace)
    .mockRejectedValueOnce(new Error("Startup timed out"));
  const result = await launchTaskAgent(input);
  expect(invoke).toHaveBeenNthCalledWith(2, "herdr_ensure", {
    session: input.session,
    projectId: input.projectId,
    worktreePath: input.path,
  });
  expect(result).toEqual({
    attachment: workspace,
    warning: "Startup timed out",
  });
  expect(invoke).toHaveBeenCalledTimes(3);
});

it("uses the exact returned target without an additional workspace lookup", async () => {
  const agent = { ...target, pane_id: "w1:p2" };
  const launchCommand = { argv: ["codex"], prompt_omitted: true };
  vi.mocked(invoke)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce(workspace)
    .mockResolvedValueOnce({
      target: agent,
      warning: null,
      launch_command: launchCommand,
    });
  const result = await launchTaskAgent(input);
  expect(result).toEqual({
    attachment: { ...workspace, target: agent },
    warning: null,
    launchCommand,
  });
  expect(invoke).toHaveBeenNthCalledWith(
    3,
    "herdr_start_agent",
    expect.objectContaining({
      input: expect.objectContaining({ include_launch_command: true }),
    }),
  );
  expect(invoke).toHaveBeenCalledTimes(3);
});

it("marks a live Core task and does not send a second command", async () => {
  const core = { ...target, pane_id: "hc:retained", workspace_id: "hc:space" };
  const existing = {
    ...core,
    pane_id: "hc:working",
    cwd: workspace.path,
    name: "issue-7-abcdee",
    revision: 1,
    agent_status: "working",
  };
  vi.mocked(invoke)
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ ...workspace, target: core })
    .mockResolvedValueOnce({ agents: [existing] });
  const result = await launchTaskAgent({
    ...input,
    scope: {
      runPrefix: "issue-7-key",
      legacyPrefix: "issue-7",
      worktrees: [workspace.path],
    },
  });
  expect(result.alreadyRunning).toBe(true);
  expect(result.attachment?.target.pane_id).toBe(existing.pane_id);
  expect(invoke).not.toHaveBeenCalledWith(
    "herdr_start_agent",
    expect.anything(),
  );
});

it("holds the launch reservation while the first background job is pending", () => {
  const finish = reserveTaskLaunch("example/issue/7");
  expect(finish).toBeDefined();
  expect(reserveTaskLaunch("example/issue/7")).toBeUndefined();
  finish?.();
  const retry = reserveTaskLaunch("example/issue/7");
  expect(retry).toBeDefined();
  retry?.();
});

it("uses the native terminal when Herdr is absent without creating a Herdr workspace", async () => {
  const receipt = {
    id: "native-launch",
    backend: "terminal",
    phase: "submitted",
    exit_code: null,
  };
  vi.mocked(invoke).mockResolvedValueOnce({ receipt, warning: null });
  const result = await launchTaskAgent(input);
  expect(result).toEqual({ attachment: null, native: receipt, warning: null });
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke).toHaveBeenCalledWith("task_native_agent_launch", {
    projectId: input.projectId,
    path: input.path,
    kind: input.kind,
    prompt: input.prompt,
  });
});
