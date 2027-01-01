// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { createTerminalTab } from "../../../lib/terminalLayout";
import { terminalHandoff } from "../terminalHandoff";

it("opens a fresh agent in the clicked pane's worktree with only the transcript path", async () => {
  const source = createTerminalTab("project", undefined, "/work/tree");
  const coreTerminal = {
    session: "default",
    pane_id: "hc:t2",
    terminal_id: "hc:two",
  };
  const read = vi
    .fn()
    .mockResolvedValue({ path: "/sessions/a b.jsonl", cwd: "/work/tree/sub" });
  const tab = await terminalHandoff(
    source,
    source.activePane,
    { sessionId: "second", coreTerminal },
    "claude",
    read,
  );
  expect(read).toHaveBeenCalledWith("second");
  expect(tab.id).not.toBe(source.id);
  expect(tab.activePane).not.toBe(source.activePane);
  expect(tab.worktreePath).toBe("/work/tree");
  expect(tab.quickLaunch).toEqual({
    kind: "agent",
    handoff_cwd: "/work/tree/sub",
    agent: "claude",
    core_session: "default",
    prompt: expect.stringContaining("/sessions/a b.jsonl"),
  });
  expect(source.quickLaunch).toBeUndefined();
});

it("does not launch when the transcript cannot be identified", async () => {
  const source = createTerminalTab("project");
  await expect(
    terminalHandoff(
      source,
      source.activePane,
      { sessionId: "s" },
      "codex",
      async () => null,
    ),
  ).rejects.toThrow();
});

it("requires fresh Core placement evidence for a Codex handoff", async () => {
  const source = createTerminalTab("project");
  const tab = await terminalHandoff(
    source,
    source.activePane,
    {
      sessionId: "source",
      coreTerminal: {
        session: "default",
        pane_id: "hc:t7",
        terminal_id: "hc:old",
      },
    },
    "codex",
    async () => ({ path: "/sessions/old.jsonl", cwd: "/repo" }),
  );
  expect(tab.quickLaunch).toMatchObject({
    core_session: "default",
    prompt: expect.stringContaining("terminal-context"),
  });
  expect(JSON.stringify(tab.quickLaunch)).not.toContain("hc:t7");
});
