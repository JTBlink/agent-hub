// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AgentLaunchBackup } from "../AgentLaunchBackup";

const api = vi.hoisted(() => ({
  gitBackupStatus: vi.fn(async () => ({
    is_repo: true,
    remote_url: null,
    changes: [],
    ahead: 0,
    behind: 0,
    has_changes: false,
    upstream_health: "no_remote",
  })),
  getSettings: vi.fn(async () => null),
  gitBackupSync: vi.fn(),
}));
vi.mock("../../../lib/tauri", () => api);
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const render = (active: boolean) =>
  act(async () =>
    root.render(
      <MemoryRouter>
        <AgentLaunchBackup active={active} onSynced={async () => {}} />
      </MemoryRouter>,
    ),
  );

it("reads backup status only while its settings panel is visible", async () => {
  // The status read holds the shared repository lock for seconds, so a hidden
  // Agents panel must not delay other settings panels such as Hosts.
  await render(false);
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(api.gitBackupStatus).not.toHaveBeenCalled();

  await render(true);
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(api.gitBackupStatus).toHaveBeenCalledOnce();

  // Switching tabs away and back reuses the read for the same revision.
  await render(false);
  await render(true);
  await act(async () => vi.advanceTimersByTimeAsync(1000));
  expect(api.gitBackupStatus).toHaveBeenCalledOnce();
});
