// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { TerminalQuickToolbar } from "./TerminalQuickToolbar";
import type { ToolbarPreferences } from "../../lib/terminalToolbar";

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
vi.mock("../../hooks/useAgentLaunchSettings", () => ({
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

it("saves an independently named copy and starts its selected scheme", async () => {
  const settings: ToolbarPreferences = {
    schema_version: 1,
    show_labels: true,
    entries: [
      {
        id: "review",
        action: "agent",
        agent: "codex",
        target: "embedded",
        scheme_id: "review",
        visible: true,
        icon: "code",
        label: "Audit",
      },
    ],
  };
  let snapshot = { document: settings, revision: "original" };
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "save_terminal_toolbar_settings") {
      expect(args?.revision).toBe("original");
      snapshot = {
        document: args?.document as ToolbarPreferences,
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
    await act(async () => button("terminalToolbar.title").click());
    await act(async () => button("terminalToolbar.duplicate").click());
    await act(async () => button("common.save").click());

    expect(snapshot.document.entries).toMatchObject([
      { id: "review", label: "Audit", scheme_id: "review" },
      { label: "terminalToolbar.copyName Audit", scheme_id: "review" },
    ]);
    expect(snapshot.document.entries[1].id).not.toBe("review");
    await act(async () =>
      button("terminalToolbar.copyName Audit · Review").click(),
    );
    expect(onLaunch).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        label: "terminalToolbar.copyName Audit",
        scheme_id: "review",
      }),
      { kind: "agent", agent: "codex", scheme_id: "review" },
      "Review",
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
