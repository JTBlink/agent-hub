// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { TerminalQuickToolbar } from "../TerminalQuickToolbar";
import type { ToolbarPreferences } from "../../../lib/terminalToolbar";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(async () => undefined),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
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

beforeEach(() => vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true));
afterEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

it("shows a prompt shortcut as busy and ignores repeat clicks until delivery settles", async () => {
  const settings: ToolbarPreferences = {
    schema_version: 1,
    show_labels: true,
    entries: [
      {
        id: "show-changes",
        action: "agent",
        agent: "codex",
        target: "embedded",
        visible: true,
        icon: "file",
        label: "Show changes",
        prompt: "/show-me summarize",
      },
    ],
  };
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command.includes("terminal_toolbar_settings"))
      return { document: settings, revision: "saved" };
  });
  let settle = () => {};
  const onLaunch = vi.fn(
    () => new Promise<void>((resolve) => (settle = resolve)),
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const shortcut = () =>
    host.querySelector<HTMLButtonElement>('button[aria-label="Show changes"]')!;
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
    await act(async () => shortcut().click());
    expect(shortcut().getAttribute("aria-busy")).toBe("true");
    await act(async () => shortcut().click());
    expect(onLaunch).toHaveBeenCalledTimes(1);

    await act(async () => settle());
    expect(shortcut().hasAttribute("aria-busy")).toBe(false);
    await act(async () => shortcut().click());
    expect(onLaunch).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
