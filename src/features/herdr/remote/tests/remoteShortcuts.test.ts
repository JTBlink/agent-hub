import { expect, test } from "vitest";
import type { ToolbarEntry } from "../../../../lib/terminalToolbar";
import type { RemoteTab } from "../api";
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

test("a command leaves the shell check to the machine", () => {
  const launch = { kind: "command", command: "npm test" } as const;
  for (const pane of [shell, claude, undefined])
    expect(remoteShortcutPlan(entry(), launch, pane)).toEqual({
      run: "command",
      text: "npm test",
      newTab: false,
    });
  expect(
    remoteShortcutPlan(entry({ new_tab: true }), launch, shell),
  ).toMatchObject({ newTab: true });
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

test("an Agent shortcut without a prompt prefers the selected remote shell", () => {
  const launch = { kind: "agent", agent: "claude" } as const;
  const selection = { agent: "claude", scheme: undefined, prompt: undefined };
  expect(remoteShortcutPlan(entry(), launch, shell)).toEqual({
    run: "start",
    selection,
  });
  // A running Agent, no terminal, or the new-tab run mode leaves the pane alone.
  for (const [fields, pane] of [
    [{}, claude],
    [{}, undefined],
    [{ new_tab: true }, shell],
  ] as const)
    expect(remoteShortcutPlan(entry(fields), launch, pane)).toEqual({
      run: "spawn",
      selection,
    });
});

const ownTab = (app: string, id = "t9"): RemoteTab => ({
  id: "own",
  name: "",
  layout: null,
  panes: [
    {
      address: id,
      identity: "one",
      name: "",
      cwd: "",
      app,
      status: "idle",
      shortcut: "shortcut",
    },
  ],
});

test.each([
  [{ dedicated_tab: true, new_tab: true }, "go", "dedicated"],
  [{ dedicated_tab: true, new_tab: true }, "/goal ship", "fresh"],
  [{ fresh_context: true }, "go", "fresh"],
] as const)(
  "a shortcut with its own tab starts it once, then reuses it: %o %s",
  (fields, prompt, kind) => {
    const launch = { kind: "agent", agent: "codex", prompt } as const;
    const plan = (tabs: RemoteTab[]) =>
      remoteShortcutPlan(entry(fields), launch, claude, tabs);
    expect(plan([])).toEqual({
      run: "spawn",
      selection: { agent: "codex", scheme: undefined, prompt },
      shortcut: "shortcut",
    });
    const own = ownTab("codex");
    expect(plan([own])).toEqual({
      run: "reuse",
      kind,
      text: prompt,
      tab: "own",
      pane: own.panes[0],
    });
    const refused = { run: "refuse", needs: "inspection" };
    expect(plan([own, ownTab("codex", "t10")])).toEqual(refused);
    expect(plan([ownTab("claude-code")])).toEqual(refused);
    const starting = { ...own, panes: [{ ...own.panes[0], app: null }] };
    const working = { ...own, panes: [{ ...own.panes[0], status: "working" }] };
    for (const tab of [starting, working])
      expect(plan([tab])).toEqual({
        run: "reveal",
        tab: "own",
        pane: tab.panes[0],
      });
  },
);
