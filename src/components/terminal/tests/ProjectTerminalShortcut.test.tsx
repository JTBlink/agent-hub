// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TerminalQuickToolbar } from "../TerminalQuickToolbar";
import type { ToolbarEntry } from "../../../lib/terminalToolbar";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: { name?: string }) =>
      values?.name ? `${key} ${values.name}` : key,
  }),
}));
vi.mock("../../../hooks/useAgentLaunchSettings", () => ({
  useAgentLaunchSettings: () => ({
    snapshot: {
      document: {
        schemes: {
          codex: {
            default_id: "default",
            items: [{ id: "default", name: "Default" }],
          },
        },
      },
    },
  }),
}));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value(this: HTMLDialogElement) {
        this.open = false;
      },
    },
  });
});
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

const review: ToolbarEntry = {
  id: "review",
  action: "agent",
  agent: "codex",
  target: "embedded",
  visible: true,
  icon: "agent",
  label: "Review",
  prompt: "Review the changes.",
};
const check: ToolbarEntry = {
  id: "check",
  action: "command",
  visible: true,
  icon: "terminal",
  label: "Check",
  command: "npm test",
};
const globalSettings = {
  revision: "global",
  document: { schema_version: 1, show_labels: true, entries: [review, check] },
};

it("launches resolved prompt and command overrides for the selected worktree", async () => {
  const feature = [
    { ...review, prompt: "Review feature API compatibility." },
    { ...check, command: "cargo test" },
  ];
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_toolbar_settings") return globalSettings;
    if (command === "terminal_project_shortcuts") {
      const worktree = args?.worktree;
      const isFeature =
        worktree &&
        typeof worktree === "object" &&
        "worktree_path" in worktree &&
        worktree.worktree_path === "/work/feature";
      return {
        revision: isFeature ? "feature" : "main",
        changes: isFeature ? feature : [],
        entries: isFeature ? feature : [review, check],
      };
    }
  });
  const onLaunch = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (worktreePath: string) =>
    act(async () =>
      root.render(
        <MemoryRouter>
          <TerminalQuickToolbar
            tools={[{ key: "codex", installed: true }]}
            projectId="app"
            worktreePath={worktreePath}
            canAdd
            onLaunch={onLaunch}
          />
        </MemoryRouter>,
      ),
    );
  try {
    await render("/work/feature");
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label="Review"]')!
        .click(),
    );
    expect(onLaunch).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "review" }),
      expect.objectContaining({ prompt: "Review feature API compatibility." }),
      undefined,
    );
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label="Check"]')!
        .click(),
    );
    expect(onLaunch).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "check" }),
      expect.objectContaining({ command: "cargo test" }),
      undefined,
    );
    await render("/work/main");
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label="Check"]')!
        .click(),
    );
    expect(onLaunch).toHaveBeenLastCalledWith(
      expect.objectContaining({ id: "check" }),
      expect.objectContaining({ command: "npm test" }),
      undefined,
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("adds and saves several project overrides together, then restores one independently", async () => {
  let changes: ToolbarEntry[] = [];
  let revision = "project";
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_toolbar_settings") return globalSettings;
    if (command === "save_terminal_project_shortcuts") {
      expect(args?.revision).toBe(revision);
      expect(args?.worktree).toEqual({
        project_id: "app",
        worktree_path: "/work/main",
      });
      changes = args?.changes as ToolbarEntry[];
      revision += "-saved";
    }
    if (command.includes("terminal_project_shortcuts"))
      return {
        changes,
        revision,
        entries: [review, check].map(
          (entry) => changes.find(({ id }) => id === entry.id) ?? entry,
        ),
      };
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const button = (name: string) =>
    [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (item) => (item.getAttribute("aria-label") ?? item.textContent) === name,
    )!;
  const selectOverride = async (label: string) => {
    await act(async () => button("terminalToolbar.addOverride").click());
    const choice = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    ].find((item) => item.textContent === label)!;
    await act(async () => choice.click());
  };
  const editText = (value: string) =>
    act(async () => {
      const input = host.querySelector<HTMLTextAreaElement>("dialog textarea")!;
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TerminalQuickToolbar
            tools={[{ key: "codex", installed: true }]}
            projectId="app"
            worktreePath="/work/main"
            canAdd
            onLaunch={() => {}}
          />
        </MemoryRouter>,
      ),
    );
    await act(async () => button("terminalToolbar.projectTitle").click());
    await selectOverride("Review");
    await editText("Review API compatibility.");
    await selectOverride("Check");
    await editText("cargo test");
    await act(async () => button("common.save").click());
    expect(changes).toMatchObject([
      { id: "review", prompt: "Review API compatibility." },
      { id: "check", command: "cargo test" },
    ]);
    await act(async () => button("terminalToolbar.projectTitle").click());
    await act(async () => button("terminalToolbar.restoreInherited").click());
    await act(async () => button("common.save").click());
    expect(changes).toMatchObject([{ id: "check", command: "cargo test" }]);
    expect(invoke).not.toHaveBeenCalledWith(
      "save_terminal_toolbar_settings",
      expect.anything(),
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("switches the toolbar dialog to project shortcuts and saves a project-only command", async () => {
  const projectEntry: ToolbarEntry = {
    ...check,
    id: "project-check",
    label: "Project check",
    project_id: "app",
    command: "cargo fmt --check",
  };
  const projectOverride = { ...review, prompt: "Review the project API." };
  let changes = [projectEntry, projectOverride];
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_toolbar_settings") return globalSettings;
    if (command === "save_terminal_project_shortcuts")
      changes = args?.changes as ToolbarEntry[];
    if (command.includes("terminal_project_shortcuts"))
      return { changes, revision: "project", entries: [check, ...changes] };
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const button = (name: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TerminalQuickToolbar
            tools={[{ key: "codex", installed: true }]}
            projectId="app"
            worktreePath="/work/project-main"
            canAdd
            onLaunch={() => {}}
          />
        </MemoryRouter>,
      ),
    );
    expect(button("Review").getAttribute("aria-description")).toBe(
      "terminalToolbar.projectOverride",
    );
    expect(
      button("Review").querySelector(".terminal-project-override-mark svg"),
    ).not.toBeNull();
    expect(button("Project check").getAttribute("aria-description")).toBe(
      "terminalToolbar.projectOnly",
    );
    expect(
      button("Project check").querySelector(".terminal-project-override-mark"),
    ).toBeNull();
    await act(async () => button("terminalToolbar.title").click());
    const dialog = host.querySelector("dialog")!;
    const global = button("terminalToolbar.global");
    await act(async () => {
      global.focus();
      global.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "ArrowRight",
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(host.querySelector("dialog")).toBe(dialog);
    expect(
      button("terminalToolbar.projectScope").getAttribute("aria-checked"),
    ).toBe("true");
    expect(document.activeElement).toBe(button("terminalToolbar.projectScope"));
    expect(dialog.textContent).toContain("project-main");
    const reviewRow = dialog.querySelector<HTMLButtonElement>(
      'li button[title^="Review ·"]',
    )!;
    expect(
      reviewRow.querySelector(".terminal-project-override-mark svg"),
    ).not.toBeNull();
    const input = dialog.querySelector<HTMLTextAreaElement>("textarea")!;
    expect(input.value).toBe("cargo fmt --check");
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set?.call(input, "cargo test");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("terminalToolbar.global").click());
    const confirm = dialog.querySelector('[role="alertdialog"]')!;
    expect(confirm.textContent).toContain("terminalToolbar.unsavedScopeTitle");
    await act(async () => {
      [...confirm.querySelectorAll("button")]
        .find((item) => item.textContent === "common.cancel")!
        .click();
    });
    expect(input.value).toBe("cargo test");
    await act(async () => button("common.save").click());
    expect(invoke).toHaveBeenCalledWith(
      "save_terminal_project_shortcuts",
      expect.objectContaining({
        revision: "project",
        worktree: { project_id: "app", worktree_path: "/work/project-main" },
        changes: [
          expect.objectContaining({
            id: "project-check",
            command: "cargo test",
          }),
          expect.objectContaining({
            id: "review",
            prompt: "Review the project API.",
          }),
        ],
      }),
    );
    expect(invoke).not.toHaveBeenCalledWith(
      "save_terminal_toolbar_settings",
      expect.anything(),
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
