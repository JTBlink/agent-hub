// @vitest-environment jsdom
import { invokeArgs } from "../../../tests/invokeArgs";
import { invoke } from "@tauri-apps/api/core";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { TerminalQuickToolbar } from "../TerminalQuickToolbar";
import { useWorktreeDocument } from "../../../hooks/useWorktreeDocument";
import {
  PROJECT_SHORTCUTS_FILE,
  projectShortcutFileScope,
  type ProjectShortcuts,
  type ToolbarEntry,
} from "../../../lib/terminalToolbar";
import { notifyWorktreeFileSaved } from "../../../lib/worktreeFileEvents";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
const events = new EventTarget();
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (name: string, refresh: () => void) => {
    events.addEventListener(name, refresh);
    return () => events.removeEventListener(name, refresh);
  },
}));
vi.mock("../../../i18n", () => ({ default: { t: (key: string) => key } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: { name?: string }) =>
      values?.name ? `${key} ${values.name}` : key,
  }),
}));
vi.mock("../../../hooks/useAgentLaunchSettings", () => ({
  useAgentLaunchSettings: () => ({
    snapshot: {
      defaults: {},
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

it("keeps labeled project and global shortcuts in their configured order", async () => {
  const scoped = { ...check, id: "local", project_id: "app", label: "Local" };
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "terminal_toolbar_settings")
      return {
        ...globalSettings,
        document: {
          ...globalSettings.document,
          entries: [review, scoped, check],
        },
      };
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  const render = (projectId: string) =>
    act(async () =>
      root.render(
        <MemoryRouter>
          <TerminalQuickToolbar
            tools={[]}
            projectId={projectId}
            canAdd
            onLaunch={() => {}}
          />
        </MemoryRouter>,
      ),
    );
  try {
    await render("app");
    const toolbar = host.querySelector(
      'nav[aria-label="terminalToolbar.title"]',
    )!;
    const labels = () =>
      [
        ...toolbar.querySelectorAll(
          '[role="group"][aria-label="terminalToolbar.agents"] button',
        ),
      ].map((b) => b.getAttribute("aria-label"));
    expect(labels()).toEqual(["Review", "Local", "Check"]);
    const local = host.querySelector<HTMLButtonElement>(
      'button[aria-label="Local"]',
    )!;
    expect(local.textContent).toBe("Local");
    expect(local.querySelector(".terminal-project-mark")).not.toBeNull();
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    await act(async () =>
      local.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })),
    );
    expect(document.querySelector('[role="tooltip"]')?.textContent).toContain(
      "Local",
    );
    const terminal = document.createElement("textarea");
    const escape = vi.fn();
    terminal.onkeydown = escape;
    document.body.append(terminal);
    try {
      terminal.focus();
      await act(async () =>
        terminal.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        ),
      );
      expect(escape).toHaveBeenCalledOnce();
    } finally {
      terminal.remove();
    }
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    await render("other");
    expect(labels()).toEqual(["Review", "Check"]);
    expect(host.querySelector('button[aria-label="Local"]')).toBeNull();
    expect(host.querySelectorAll("nav")).toHaveLength(1);
  } finally {
    await act(async () => root.unmount());
  }
});

it("hides an implicit Agent button when its project override has no saved base", async () => {
  const projectCheck = {
    ...check,
    id: "project-check",
    label: "Project check",
    project_id: "app",
  };
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "terminal_toolbar_settings")
      return {
        revision: "global",
        document: {
          schema_version: 1,
          show_labels: true,
          inherit_defaults: true,
          entries: [],
        },
      };
    if (command === "terminal_project_shortcuts")
      return {
        revision: "project",
        entries: [projectCheck],
        changes: [projectCheck],
        unmatched_override_ids: ["codex"],
      };
  });

  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TerminalQuickToolbar
            tools={[
              { key: "codex", installed: true },
              { key: "claude_code", installed: true },
            ]}
            projectId="app"
            worktreePath="/work/topic"
            canAdd
            onLaunch={() => {}}
          />
        </MemoryRouter>,
      ),
    );
    expect(host.querySelector('button[aria-label="Codex"]')).toBeNull();
    expect(
      host.querySelector('button[aria-label="Claude Code"]'),
    ).not.toBeNull();
    expect(
      host.querySelector('button[aria-label="Project check"]'),
    ).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
  }
});

it("refreshes the toolbar and a clean project editor after saving the workspace JSON", async () => {
  const overridden = {
    ...review,
    label: "Project review",
    prompt: "Project prompt",
  };
  let snapshot = {
    revision: "project",
    entries: [overridden, check],
    changes: [overridden],
    unmatched_override_ids: [] as string[],
  };
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "terminal_toolbar_settings") return globalSettings;
    if (command === "terminal_project_shortcuts") return snapshot;
  });

  const host = document.createElement("div");
  const root = createRoot(host);
  const button = (name: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TerminalQuickToolbar
            tools={[{ key: "codex", installed: true }]}
            projectId="app"
            worktreePath="/work/topic"
            canAdd
            onLaunch={() => {}}
          />
        </MemoryRouter>,
      ),
    );
    expect(button("Project review")?.closest("nav")).toBe(
      button("Check")?.closest("nav"),
    );
    expect(button("terminalToolbar.projectTitle")?.closest("nav")).toBe(
      button("terminalToolbar.title")?.closest("nav"),
    );
    expect(button("Check")?.getAttribute("aria-description")).toBeNull();
    expect(
      host.querySelectorAll('button[aria-label="Project review"]'),
    ).toHaveLength(1);
    expect(button("Project review")?.getAttribute("aria-description")).toBe(
      "terminalToolbar.projectOverride",
    );
    await act(async () => button("terminalToolbar.projectTitle")?.click());
    expect(
      host.querySelector<HTMLTextAreaElement>("dialog textarea")?.value,
    ).toBe("Project prompt");

    snapshot = {
      revision: "updated",
      entries: [review, check],
      changes: [],
      unmatched_override_ids: ["review2"],
    };
    await act(async () => {
      notifyWorktreeFileSaved(projectShortcutFileScope("app", "/work/topic"));
    });
    expect(button("Project review")).toBeNull();
    expect(button("Review")?.closest("nav")?.getAttribute("aria-label")).toBe(
      "terminalToolbar.title",
    );
    expect(button("Review")?.getAttribute("aria-description")).toBeNull();
    expect(
      host.querySelector<HTMLTextAreaElement>("dialog textarea"),
    ).toBeNull();
    expect(host.querySelector("dialog")?.textContent).toContain(
      "terminalToolbar.unmatchedOverrides",
    );
  } finally {
    await act(async () => root.unmount());
  }
});

it("keeps edits and the latest unrelated changes when a project save starts from an old revision", async () => {
  const overridden = {
    ...review,
    label: "Project review",
    prompt: "Project prompt",
  };
  const updated = { ...overridden, icon: "code" };
  let snapshot: ProjectShortcuts = {
    revision: "project",
    entries: [overridden, check],
    changes: [overridden],
    unmatched_override_ids: [],
  };
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_toolbar_settings") return globalSettings;
    if (command === "terminal_project_shortcuts") return snapshot;
    if (command === "save_terminal_project_shortcuts") {
      if (invokeArgs(args)?.revision !== snapshot.revision)
        throw new Error(
          "Shortcut settings changed. Reopen the editor before saving.",
        );
      return snapshot;
    }
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const button = (name: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TerminalQuickToolbar
            tools={[{ key: "codex", installed: true }]}
            projectId="app"
            worktreePath="/work/topic"
            canAdd
            onLaunch={() => {}}
          />
        </MemoryRouter>,
      ),
    );
    await act(async () => button("terminalToolbar.projectTitle")?.click());
    const dialog = host.querySelector("dialog");
    await act(async () => {
      const input = host.querySelector<HTMLTextAreaElement>("dialog textarea")!;
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set?.call(input, "My draft");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    snapshot = {
      ...snapshot,
      revision: "updated",
      entries: [updated, check],
      changes: [updated],
    };
    await act(async () => button("common.save")?.click());
    expect(host.querySelector("dialog")).toBe(dialog);
    expect(dialog?.textContent).toContain(
      "terminalToolbar.projectDraftRebased",
    );
    expect(
      host.querySelector<HTMLTextAreaElement>("dialog textarea")?.value,
    ).toBe("My draft");
    await act(async () => button("common.save")?.click());
    expect(invoke).toHaveBeenCalledWith(
      "save_terminal_project_shortcuts",
      expect.objectContaining({
        revision: "updated",
        changes: [
          expect.objectContaining({
            id: "review",
            prompt: "My draft",
            icon: "code",
          }),
        ],
      }),
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("launches resolved prompt and command overrides for the selected worktree", async () => {
  const feature = [
    { ...review, prompt: "Review feature API compatibility." },
    { ...check, command: "cargo test" },
  ];
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_toolbar_settings") return globalSettings;
    if (command === "terminal_project_shortcuts") {
      const worktree = invokeArgs(args)?.worktree;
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
      expect(invokeArgs(args)?.revision).toBe(revision);
      expect(invokeArgs(args)?.worktree).toEqual({
        project_id: "app",
        worktree_path: "/work/main",
      });
      changes = invokeArgs(args)?.changes as ToolbarEntry[];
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
  const otherPath = "README.md";
  let changes = [projectEntry, projectOverride];
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_toolbar_settings") return globalSettings;
    if (command === "read_worktree_file")
      return invokeArgs(args)?.relativePath === otherPath
        ? "# Project"
        : JSON.stringify({ entries: changes });
    if (command === "save_terminal_project_shortcuts")
      changes = invokeArgs(args)?.changes as ToolbarEntry[];
    if (command.includes("terminal_project_shortcuts"))
      return { changes, revision: "project", entries: [check, ...changes] };
  });
  function OpenProjectConfig() {
    const document = useWorktreeDocument(
      "app",
      "/work/project-main",
      PROJECT_SHORTCUTS_FILE,
    );
    return <pre aria-label="Open shortcuts JSON">{document.draft}</pre>;
  }
  function OtherOpenFile() {
    const document = useWorktreeDocument(
      "app",
      "/work/project-main",
      otherPath,
    );
    return <pre>{document.draft}</pre>;
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const button = (name: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <OpenProjectConfig />
          <OtherOpenFile />
          <TerminalQuickToolbar
            tools={[{ key: "codex", installed: true }]}
            projectId="app"
            projects={[{ id: "app", name: "App" }]}
            worktreePath="/work/project-main"
            canAdd
            onLaunch={() => {}}
          />
        </MemoryRouter>,
      ),
    );
    const displayedJson = host.querySelector(
      '[aria-label="Open shortcuts JSON"]',
    )!;
    expect(displayedJson.textContent).toContain("cargo fmt --check");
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
    const selectedId = () => dialog.querySelector("code")?.textContent;
    expect(selectedId()).toBe(review.id);
    expect(
      dialog.querySelector('li button[title^="Review ·"]')?.textContent,
    ).toContain("terminalToolbar.overriddenHere");
    expect(
      dialog.querySelector(
        'li button[title^="Review ·"] .terminal-project-override-mark',
      ),
    ).not.toBeNull();
    expect(
      dialog.querySelector("h3 .terminal-project-override-mark"),
    ).not.toBeNull();
    expect(
      dialog.querySelector(
        'li button[title^="Check ·"] .terminal-project-mark',
      ),
    ).toBeNull();
    expect(
      dialog.querySelector('button[aria-label="terminalToolbar.scope"]'),
    ).toBeNull();
    expect(
      dialog.querySelector('li button[title^="Project check ·"]'),
    ).toBeNull();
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
    expect(selectedId()).toBe(projectEntry.id);
    await act(async () => button("terminalToolbar.copyId").click());
    expect(writeText).toHaveBeenCalledWith(projectEntry.id);
    expect(
      dialog.querySelector(
        'li button[title^="Project check ·"] .terminal-project-mark',
      ),
    ).not.toBeNull();
    expect(
      dialog.querySelector("h3 .terminal-project-override-mark"),
    ).toBeNull();
    expect(dialog.querySelector("h3 .terminal-project-mark")).not.toBeNull();
    expect(dialog.textContent).toContain(".agent-hub/shortcuts.json");
    const reviewRow = dialog.querySelector<HTMLButtonElement>(
      'li button[title^="Review ·"]',
    )!;
    expect(
      reviewRow.querySelector(".terminal-project-override-mark svg"),
    ).not.toBeNull();
    await act(async () => reviewRow.click());
    expect(selectedId()).toBe(review.id);
    expect(
      dialog.querySelector('[aria-label="terminalToolbar.details"]')
        ?.textContent,
    ).toContain("terminalToolbar.projectOverride");
    await act(async () =>
      dialog
        .querySelector<HTMLButtonElement>(
          'li button[title^="Project check ·"]',
        )!
        .click(),
    );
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
    expect(displayedJson.textContent).toContain("cargo test");
    expect(
      vi
        .mocked(invoke)
        .mock.calls.filter(
          ([command, args]) =>
            command === "read_worktree_file" &&
            invokeArgs(args)?.relativePath === otherPath,
        ),
    ).toHaveLength(1);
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

it("shows project-root shortcuts in a linked checkout and saves only local edits", async () => {
  const audit = { ...review, prompt: "Check the project rules" };
  const lint = { ...check, id: "lint", project_id: "app", label: "Lint" };
  const snapshot = {
    revision: "linked",
    changes: [],
    parent_changes: [audit, lint],
    entries: [
      { ...audit, scope: "project", inherited: true, overridden: true },
      check,
      { ...lint, scope: "project", inherited: true, overridden: false },
    ],
    unmatched_override_ids: [],
  };
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "terminal_toolbar_settings") return globalSettings;
    if (command.includes("terminal_project_shortcuts")) return snapshot;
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
            worktreePath="/work/child"
            canAdd
            onLaunch={() => {}}
          />
        </MemoryRouter>,
      ),
    );
    expect(button("Review").getAttribute("aria-description")).toBe(
      "terminalToolbar.fromProjectRoot",
    );
    await act(async () => button("terminalToolbar.projectTitle").click());
    const dialog = host.querySelector("dialog")!;
    expect(dialog.querySelectorAll("li")).toHaveLength(2);
    expect(dialog.textContent).toContain("terminalToolbar.editInherited");
    const input = dialog.querySelector("textarea")!;
    expect(input.value).toBe(audit.prompt);
    const change = (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          "value",
        )?.set?.call(input, value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      });
    await change("Check local rules");
    expect(dialog.textContent).toContain("terminalToolbar.worktreeOverride");
    const restore = [...dialog.querySelectorAll("button")].find(
      (item) => item.textContent === "terminalToolbar.restoreInherited",
    )!;
    await act(async () => restore.click());
    expect(input.value).toBe(audit.prompt);
    await change("Use this worktree");
    await act(async () => button("common.save").click());
    expect(invoke).toHaveBeenCalledWith("save_terminal_project_shortcuts", {
      worktree: { project_id: "app", worktree_path: "/work/child" },
      revision: "linked",
      changes: [{ ...audit, prompt: "Use this worktree" }],
    });
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("blocks a previously loaded command until the restored toolbar is verified", async () => {
  vi.useFakeTimers();
  const host = document.createElement("div");
  const root = createRoot(host);
  const launch = vi.fn();
  let phase = "initial";
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command !== "terminal_toolbar_settings") return;
    if (phase === "pending") throw new Error("USER_CONFIG_RECOVERY_PENDING");
    if (phase === "invalid") throw new Error("Invalid toolbar");
    if (phase === "initial") return globalSettings;
    return {
      revision: "restored",
      document: {
        ...globalSettings.document,
        entries: [{ ...check, command: "npm run lint" }],
      },
    };
  });
  const button = () =>
    host.querySelector<HTMLButtonElement>('button[aria-label="Check"]')!;
  const refresh = async () => {
    await act(async () => {
      events.dispatchEvent(new Event("backup-auto-completed"));
    });
  };
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TerminalQuickToolbar tools={[]} canAdd onLaunch={launch} />
        </MemoryRouter>,
      ),
    );
    expect(button().getAttribute("aria-disabled")).toBe("false");
    phase = "pending";
    await refresh();
    await act(async () => button().click());
    expect(launch).not.toHaveBeenCalled();
    phase = "invalid";
    await act(async () => vi.advanceTimersByTimeAsync(250));
    await act(async () => button().click());
    expect(launch).not.toHaveBeenCalled();
    phase = "restored";
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('button[aria-label="common.retry"]')!
        .click(),
    );
    await act(async () => button().click());
    expect(launch).toHaveBeenCalledTimes(1);
    expect(launch.mock.calls[0][0]).toMatchObject({ command: "npm run lint" });
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
  }
});

it.each(["terminal_toolbar_settings", "terminal_project_shortcuts"])(
  "recovers from busy %s without launching an unverified fallback",
  async (blocked) => {
    vi.useFakeTimers();
    const rootEl = document.createElement("div");
    const root = createRoot(rootEl);
    const onLaunch = vi.fn();
    let busy = true;
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (busy && command === blocked)
        throw {
          kind: "io",
          message:
            command === "terminal_toolbar_settings"
              ? "USER_CONFIG_RECOVERY_PENDING"
              : "skills repository is busy: read terminal toolbar",
        };
      if (command === "terminal_toolbar_settings") return globalSettings;
      if (command === "terminal_project_shortcuts") {
        return {
          revision: "work",
          changes: [],
          entries: [{ ...review, prompt: "Project instructions" }],
        };
      }
    });
    const shortcut = () =>
      rootEl.querySelector<HTMLButtonElement>('button[aria-label="Review"]')!;
    try {
      await act(async () =>
        root.render(
          <MemoryRouter>
            <TerminalQuickToolbar
              tools={[{ key: "codex", installed: true }]}
              projectId="app"
              worktreePath="/work"
              canAdd
              onLaunch={onLaunch}
            />
          </MemoryRouter>,
        ),
      );
      expect(shortcut().getAttribute("aria-disabled")).toBe("true");
      await act(async () => shortcut().click());
      expect(onLaunch).not.toHaveBeenCalled();
      busy = false;
      await act(async () => vi.advanceTimersByTimeAsync(1000));
      expect(shortcut().getAttribute("aria-disabled")).toBe("false");
      await act(async () => shortcut().click());
      expect(onLaunch).toHaveBeenCalledTimes(1);
      expect(onLaunch).toHaveBeenCalledWith(
        expect.objectContaining({ id: "review" }),
        expect.objectContaining({ prompt: "Project instructions" }),
        undefined,
      );
    } finally {
      act(() => root.unmount());
      vi.useRealTimers();
    }
  },
);
