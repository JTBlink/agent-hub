// @vitest-environment jsdom
import { act, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AutomationTerminalDock } from "./AutomationTerminalDock";
import {
  createAutomationTerminal,
  pendingAutomationTerminals,
} from "../../lib/terminalApi";
import type { TerminalSize, TerminalEvent } from "../../lib/terminalApi";

const native = vi.hoisted(() => ({
  notify: undefined as (() => void) | undefined,
  label: "main",
}));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("../../lib/workspaceWindow", () => ({
  workspaceWindowLabel: () => native.label,
  listenWorkspaceEvent: async (_event: string, notify: () => void) => {
    native.notify = notify;
    return () => {};
  },
}));
vi.mock("../../lib/terminalApi", () => ({
  createAutomationTerminal: vi.fn(),
  pendingAutomationTerminals: vi.fn(),
}));
vi.mock("./TerminalPane", () => ({
  TerminalPane: ({
    createSession,
    visible,
  }: {
    createSession: (
      size: TerminalSize,
      onEvent: (event: TerminalEvent) => void,
    ) => Promise<unknown>;
    visible: boolean;
  }) => {
    useEffect(() => {
      void createSession({ rows: 24, cols: 80 }, () => {});
    }, [createSession]);
    return <div hidden={!visible}>PTY</div>;
  },
}));
const translate = (key: string) => key;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: translate }) }));

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  native.label = "main";
  native.notify = undefined;
  vi.mocked(createAutomationTerminal).mockResolvedValue({
    id: "pty",
    project_id: "automation",
    cwd: "<workspace>",
    exited: false,
  });
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

it("starts a pending PTY while collapsed and keeps it through repeated notifications and toggles", async () => {
  vi.mocked(pendingAutomationTerminals).mockResolvedValue([
    { id: "once", title: "Scheduled review" },
  ]);
  await act(async () => root.render(<AutomationTerminalDock />));
  await act(async () => native.notify?.());
  expect(createAutomationTerminal).toHaveBeenCalledTimes(1);
  expect(createAutomationTerminal).toHaveBeenCalledWith(
    "once",
    { rows: 24, cols: 80 },
    expect.any(Function),
  );
  const toggle = host.querySelector<HTMLButtonElement>(
    "button[aria-expanded]",
  )!;
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  await act(async () => toggle.click());
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(host.textContent).toContain("Scheduled review");
  await act(async () => toggle.click());
  expect(createAutomationTerminal).toHaveBeenCalledTimes(1);
});

it("does not consume automation requests from another workspace", async () => {
  native.label = "workspace-other";
  await act(async () => root.render(<AutomationTerminalDock />));
  expect(pendingAutomationTerminals).not.toHaveBeenCalled();
});
