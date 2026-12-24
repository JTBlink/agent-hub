import { expect, test } from "vitest";
import type { ToolbarEntry } from "../../../../lib/terminalToolbar";
import { remoteShortcutPlan } from "../remoteShortcuts";

const entry = (fields: Partial<ToolbarEntry> = {}): ToolbarEntry => ({
  id: "shortcut",
  action: "agent",
  label: "",
  icon: "",
  visible: true,
  ...fields,
});
const claude = { app: "claude-code" };
const shell = { app: null };

test("a prompt goes to the Agent in the selected remote terminal", () => {
  const launch = { kind: "prompt", prompt: "continue" } as const;
  expect(remoteShortcutPlan(entry(), launch, claude)).toEqual({
    run: "send",
    kind: "prompt",
    text: "continue",
  });
  expect(remoteShortcutPlan(entry(), launch, shell)).toEqual({
    run: "refuse",
    needs: "agent",
  });
  expect(remoteShortcutPlan(entry(), launch)).toEqual({
    run: "refuse",
    needs: "agent",
  });
});

test("a command only enters a remote terminal without an Agent", () => {
  const launch = { kind: "command", command: "npm test" } as const;
  expect(remoteShortcutPlan(entry(), launch, shell)).toEqual({
    run: "send",
    kind: "command",
    text: "npm test",
  });
  expect(remoteShortcutPlan(entry(), launch, claude)).toEqual({
    run: "refuse",
    needs: "shell",
  });
});

test("an Agent shortcut with a prompt only continues its own conversation", () => {
  const launch = {
    kind: "agent",
    agent: "claude",
    scheme_id: "fast",
    prompt: "review",
  } as const;
  expect(remoteShortcutPlan(entry(), launch, claude)).toEqual({
    run: "send",
    kind: "prompt",
    text: "review",
  });
  expect(remoteShortcutPlan(entry(), launch, { app: "codex" })).toEqual({
    run: "refuse",
    needs: "agent",
  });
  expect(remoteShortcutPlan(entry({ new_tab: true }), launch, claude)).toEqual({
    run: "spawn",
    selection: { agent: "claude", scheme: "fast", prompt: "review" },
  });
});

test("an Agent shortcut without a prompt starts a new remote tab", () => {
  expect(
    remoteShortcutPlan(entry(), { kind: "agent", agent: "claude" }, claude),
  ).toEqual({
    run: "spawn",
    selection: { agent: "claude", scheme: undefined, prompt: undefined },
  });
});

test.each([{ dedicated_tab: true }, { fresh_context: true }])(
  "a shortcut bound to a desktop tab stays local: %o",
  (fields) => {
    const launch = { kind: "agent", agent: "codex", prompt: "go" } as const;
    expect(remoteShortcutPlan(entry(fields), launch, claude)).toEqual({
      run: "refuse",
      needs: "local",
    });
  },
);
