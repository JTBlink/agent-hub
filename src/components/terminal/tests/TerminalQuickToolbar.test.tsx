// @vitest-environment jsdom
import { invokeArgs } from "../../../tests/invokeArgs";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { TerminalQuickToolbar } from "../TerminalQuickToolbar";
import type { ToolbarPreferences } from "../../../lib/terminalToolbar";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => undefined),
}));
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
            items: [
              { id: "default", name: "Default" },
              { id: "review", name: "Review" },
            ],
          },
        },
      },
    },
  }),
}));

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
beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it("keeps the configured shortcut names when selecting a launch scheme and duplicating a shortcut", async () => {
  const settings: ToolbarPreferences = {
    schema_version: 1,
    show_labels: true,
    entries: [
      {
        id: "review",
        action: "agent",
        agent: "codex",
        target: "embedded",
        visible: true,
        icon: "agent",
        label: "Audit",
      },
    ],
  };
  let snapshot = { document: settings, revision: "original" };
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "save_terminal_toolbar_settings") {
      expect(invokeArgs(args)?.revision).toBe("original");
      snapshot = {
        document: invokeArgs(args)?.document as ToolbarPreferences,
        revision: "saved",
      };
    }
    if (command.includes("terminal_toolbar_settings")) return snapshot;
  });

  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onLaunch = vi.fn();
  const button = (name: string) =>
    [...host.querySelectorAll("button")].find(
      (item) => (item.getAttribute("aria-label") ?? item.textContent) === name,
    )!;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TerminalQuickToolbar
            tools={[{ key: "codex", installed: true }]}
            canAdd
            onLaunch={onLaunch}
          />
        </MemoryRouter>,
      ),
    );
    expect(button("Audit").textContent).toBe("Audit");
    expect(button("Audit").querySelector(".terminal-agent-icon")).toBeNull();
    await act(async () => button("terminalToolbar.title").click());
    const shortcutPreview = () =>
      host.querySelector(
        'dialog li button[aria-pressed="true"] .terminal-agent-icon',
      );
    expect(shortcutPreview()).toBeNull();
    const scheme = button("terminalToolbar.scheme");
    expect(scheme.textContent).toBe("Default");
    await act(async () => scheme.click());
    const options = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    ];
    expect(options.map(({ textContent }) => textContent)).toEqual([
      "Default",
      "Review",
    ]);
    await act(async () => options[1].click());
    expect(scheme.textContent).toBe("Review");
    const search = host.querySelector<HTMLInputElement>(
      'dialog input[type="search"]',
    )!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(search, "Review");
      search.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const listedShortcut = host.querySelector(
      'dialog li button[aria-pressed="true"]',
    )!;
    expect(listedShortcut.textContent).toContain("Audit");
    expect(listedShortcut.textContent).not.toContain("Review");
    await act(async () => button("terminalToolbar.icon").click());
    const folder = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    ].find(
      ({ textContent }) => textContent === "terminalToolbar.icons.folder",
    )!;
    await act(async () => folder.click());
    expect(
      shortcutPreview()?.querySelectorAll(".terminal-agent-mark svg"),
    ).toHaveLength(2);
    await act(async () =>
      host.querySelector<HTMLElement>("dialog summary")!.click(),
    );
    const mode = button("terminalToolbar.runMode");
    expect(mode.textContent).toBe("terminalToolbar.useCurrentPane");
    await act(async () => mode.click());
    const modeOptions = [
      ...host.querySelectorAll<HTMLButtonElement>(
        '[aria-label="terminalToolbar.runMode"] [role="option"]',
      ),
    ];
    expect(modeOptions.map(({ textContent }) => textContent)).toEqual([
      "terminalToolbar.useCurrentPane",
      "terminalToolbar.newTab",
      "terminalToolbar.dedicatedTabterminalToolbar.runModeNeedsPrompt",
      "terminalToolbar.freshContextterminalToolbar.runModeNeedsPrompt",
    ]);
    expect(modeOptions.map(({ disabled }) => disabled)).toEqual([
      false,
      false,
      true,
      true,
    ]);
    expect(host.textContent).toContain("terminalToolbar.promptRunModesHint");
    await act(async () => modeOptions[1].click());
    expect(mode.textContent).toBe("terminalToolbar.newTab");
    await act(async () => button("terminalToolbar.duplicate").click());
    await act(async () => button("common.save").click());

    expect(snapshot.document.entries).toMatchObject([
      {
        id: "review",
        label: "Audit",
        scheme_id: "review",
        icon: "folder",
        new_tab: true,
      },
      {
        label: "terminalToolbar.copyName Audit",
        scheme_id: "review",
        icon: "folder",
        new_tab: true,
      },
    ]);
    expect(snapshot.document.entries[1].id).not.toBe("review");
    expect(button("Audit").textContent).toBe("Audit");
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      },
    );
    await act(async () => button("Audit").focus());
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(
      "Audit · terminalToolbar.agentDriven",
    );
    await act(async () => button("Audit").blur());
    expect(
      button("Audit").querySelectorAll(".terminal-agent-mark svg"),
    ).toHaveLength(2);
    const copy = button("terminalToolbar.copyName Audit");
    expect(copy.textContent).toBe("terminalToolbar.copyName Audit");
    await act(async () => copy.click());
    expect(onLaunch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        label: "terminalToolbar.copyName Audit",
        scheme_id: "review",
        new_tab: true,
      }),
      { kind: "agent", agent: "codex", scheme_id: "review" },
      "Review",
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("shows a saved fresh-chat mode and clears it when switching to continued conversation", async () => {
  const entry = {
    id: "review",
    action: "agent",
    agent: "codex",
    target: "embedded",
    visible: true,
    icon: "agent",
    label: "Review changes",
    prompt: "Summarize the changes",
    fresh_context: true,
  };
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_toolbar_settings")
      return {
        document: { schema_version: 1, show_labels: true, entries: [entry] },
        revision: "original",
      };
    if (command === "save_terminal_toolbar_settings")
      return { document: invokeArgs(args)?.document, revision: "saved" };
  });

  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const button = (label: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TerminalQuickToolbar
            tools={[{ key: "codex", installed: true }]}
            canAdd
            onLaunch={() => {}}
          />
        </MemoryRouter>,
      ),
    );
    await act(async () => button("terminalToolbar.title").click());
    await act(async () =>
      host.querySelector<HTMLElement>("dialog summary")!.click(),
    );
    const mode = button("terminalToolbar.runMode");
    expect(mode.textContent).toBe("terminalToolbar.freshContext");
    expect(host.textContent).toContain(
      "terminalToolbar.freshContextRequirement",
    );
    const prompt = host.querySelector<HTMLTextAreaElement>("dialog textarea")!;
    const setPrompt = (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLTextAreaElement.prototype,
          "value",
        )?.set?.call(prompt, value);
        prompt.dispatchEvent(new Event("input", { bubbles: true }));
      });
    await setPrompt("/goal Summarize the changes");
    expect(mode.textContent).toBe("terminalToolbar.newTab");
    expect(host.textContent).toContain("terminalToolbar.goalRunModeHelp");
    await act(async () => mode.click());
    const goalModes = [
      ...host.querySelectorAll<HTMLButtonElement>(
        '[aria-label="terminalToolbar.runMode"] [role="option"]',
      ),
    ];
    expect(goalModes.map(({ disabled }) => disabled)).toEqual([
      true,
      false,
      false,
      true,
    ]);
    await act(async () => mode.click());
    await setPrompt(entry.prompt);
    await act(async () => mode.click());
    const options = [
      ...host.querySelectorAll<HTMLButtonElement>(
        '[aria-label="terminalToolbar.runMode"] [role="option"]',
      ),
    ];
    expect(options.map(({ textContent }) => textContent)).toEqual([
      "terminalToolbar.useCurrentPane",
      "terminalToolbar.newTab",
      "terminalToolbar.dedicatedTab",
      "terminalToolbar.freshContext",
    ]);
    expect(options[3].getAttribute("aria-selected")).toBe("true");
    await act(async () => options[0].click());
    expect(mode.textContent).toBe("terminalToolbar.useCurrentPane");
    expect(host.textContent).toContain("terminalToolbar.reuseConversationHelp");
    await act(async () => button("common.save").click());
    expect(invoke).toHaveBeenCalledWith("save_terminal_toolbar_settings", {
      revision: "original",
      document: expect.objectContaining({
        entries: [
          expect.objectContaining({ ...entry, fresh_context: undefined }),
        ],
      }),
    });
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("searches the full saved list and adds a command from the same editor", async () => {
  const entries = Array.from({ length: 8 }, (_, index) => ({
    id: `action-${index}`,
    label: `Task ${index}`,
    action: "command",
    command: `echo ${index}`,
    icon: "terminal",
    visible: true,
  }));
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "terminal_toolbar_settings")
      return {
        document: { schema_version: 1, show_labels: true, entries },
        revision: "original",
      };
    if (command === "save_terminal_toolbar_settings")
      return { document: invokeArgs(args)?.document, revision: "saved" };
  });

  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TerminalQuickToolbar tools={[]} canAdd onLaunch={() => {}} />
        </MemoryRouter>,
      ),
    );
    const command = host.querySelector('button[aria-label="Task 7"]')!;
    expect(command.querySelector(".terminal-agent-icon")).toBeNull();
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          'button[aria-label="terminalToolbar.title"]',
        )!
        .click(),
    );
    const dialog = host.querySelector("dialog")!;
    const row = (name: string) =>
      [...dialog.querySelectorAll<HTMLButtonElement>("li button")].find(
        (button) => button.title.startsWith(`${name} ·`),
      );
    expect(row("Task 7")).toBeDefined();
    const search = dialog.querySelector<HTMLInputElement>(
      'input[type="search"]',
    )!;
    const setSearch = (value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!.call(search, value);
        search.dispatchEvent(new Event("input", { bubbles: true }));
      });
    await setSearch("ACTION-7");
    expect(row("Task 7")).toBeDefined();
    expect(row("Task 0")).toBeUndefined();
    await setSearch("Task 7");
    expect(row("Task 0")).toBeUndefined();
    await act(async () => row("Task 7")!.click());
    expect(dialog.querySelector("textarea")?.value).toBe("echo 7");
    await setSearch("");
    await act(async () =>
      dialog
        .querySelector<HTMLButtonElement>(
          'button[aria-label="terminalToolbar.up Task 7"]',
        )!
        .click(),
    );
    expect(
      row("Task 7")!.compareDocumentPosition(row("Task 6")!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    await setSearch("Task 7");
    await act(async () =>
      dialog
        .querySelector<HTMLButtonElement>('button[aria-label="common.add"]')!
        .click(),
    );
    const addCommand = [
      ...dialog.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    ].find((item) => item.textContent?.includes("terminalToolbar.addCommand"))!;
    await act(async () => addCommand.click());
    expect(search.value).toBe("");
    expect(dialog.querySelector("textarea")?.value).toBe("");
    expect(document.activeElement).toBe(
      dialog.querySelector('input[maxlength="80"]'),
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});

it("opens shared Agent settings and restores the unsaved shortcut on return", async () => {
  const entry = {
    id: "audit",
    label: "Audit",
    action: "agent",
    agent: "codex",
    target: "embedded",
    icon: "agent",
    visible: true,
    prompt: "Review changes",
  };
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "terminal_toolbar_settings")
      return {
        document: { schema_version: 1, show_labels: true, entries: [entry] },
        revision: "original",
      };
  });
  function Workspace() {
    const location = useLocation();
    const navigate = useNavigate();
    if (location.pathname === "/settings")
      return (
        <>
          <output>{location.pathname + location.search + location.hash}</output>
          <button onClick={() => navigate(-1)}>Back</button>
        </>
      );
    return (
      <TerminalQuickToolbar
        canAdd
        tools={[{ key: "codex", installed: true }]}
        onLaunch={() => {}}
      />
    );
  }
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <Workspace />
        </MemoryRouter>,
      ),
    );
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          'button[aria-label="terminalToolbar.title"]',
        )!
        .click(),
    );
    const prompt = host.querySelector<HTMLTextAreaElement>("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!.call(prompt, "Unsaved prompt");
      prompt.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const manage = [...host.querySelectorAll("button")].find(
      ({ textContent }) => textContent === "terminalToolbar.manageSchemes",
    )!;
    await act(async () => manage.click());
    expect(host.querySelector("output")?.textContent).toBe(
      "/settings?agent=codex#agents",
    );
    expect(host.querySelector("dialog")).toBeNull();
    await act(async () => host.querySelector("button")!.click());
    expect(host.querySelector("textarea")?.value).toBe("Unsaved prompt");
    expect(
      vi
        .mocked(invoke)
        .mock.calls.some(
          ([command]) => command === "save_terminal_toolbar_settings",
        ),
    ).toBe(false);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
