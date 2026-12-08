// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import { projectWorkspaceRoute } from "../../lib/worktreeApi";
import { useExternalTerminalShortcut } from "./useExternalTerminalShortcut";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("../../lib/workspaceWindow", () => ({
  workspaceWindowLabel: () => "main",
  listenWorkspaceEvent: async () => () => {},
}));

it("routes a CLI shortcut to its checkout and hands it to the shared launcher once", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const entry = {
    id: "check",
    label: "Check",
    action: "command",
    icon: "terminal",
    visible: true,
    command: "echo checked",
  };
  vi.mocked(invoke)
    .mockResolvedValueOnce({
      id: "request",
      project_id: "demo",
      path: "/worktrees/topic",
      entry,
    })
    .mockResolvedValue(null);
  const launch = vi.fn(async () => {});
  const onError = vi.fn();
  function Workspace() {
    const location = useLocation();
    const workspace = projectWorkspaceRoute(location.pathname, location.search);
    useExternalTerminalShortcut(
      !!workspace,
      workspace?.worktreePath,
      launch,
      onError,
    );
    return <output>{location.pathname}</output>;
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
    expect(host.textContent).toBe("/project/demo");
    expect(launch).toHaveBeenCalledExactlyOnceWith(entry, {
      kind: "command",
      command: "echo checked",
    });
    expect(onError).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
