// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, test, vi } from "vitest";
import { RemoteWorkspaceRoute } from "./RemoteWorkspaceRoute";
import { remoteUrl } from "./navigation";
import type { Machine, RemoteSnapshot } from "./api";

const backend = vi.hoisted(() => ({ snapshot: vi.fn(), spawn: vi.fn() }));
vi.mock("./api", async (load) => ({
  ...(await load<typeof import("./api")>()),
  remoteSnapshot: backend.snapshot,
  spawnRemote: backend.spawn,
}));
vi.mock("./RemoteTerminalTab", () => ({
  RemoteTerminalTab: () => <div data-remote-viewer />,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

const machine: Machine = {
  name: "build-machine",
  id: "fixture-core",
  session: null,
  state: "connected",
  target: "build.example.invalid",
  version: "0.1.23",
  why: null,
  keeps_running_after_logout: true,
  temporary: false,
};
const snapshot: RemoteSnapshot = {
  machine,
  spaces: [
    {
      id: "workspace",
      name: "Shared workspace",
      folder: "/srv",
      tabs: [
        {
          id: "tab",
          name: "Shell",
          layout: { pane: "hc:t7" },
          panes: [
            {
              address: "t7",
              identity: "fixture-terminal",
              name: "Shell",
              cwd: "/srv",
              app: null,
              status: null,
            },
          ],
        },
      ],
    },
  ],
};

test("reconciles an uncertain remote launch without submitting it again", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  backend.snapshot.mockResolvedValue(snapshot);
  backend.spawn
    .mockReset()
    .mockResolvedValue({ status: "uncertain", message: "lost reply" });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const url = remoteUrl({ session: "default", machine, space: "workspace" });
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <RemoteWorkspaceRoute />
        </MemoryRouter>,
      ),
    );
    expect(host.querySelector("[data-remote-viewer]")).toBeTruthy();
    const add = host.querySelector<HTMLButtonElement>(
      '[aria-label="herdr.remote.newTerminal"]',
    )!;
    await act(async () => add.click());
    expect(backend.spawn).toHaveBeenCalledWith(
      "default",
      expect.objectContaining({ id: machine.id }),
      expect.objectContaining({
        destination: { placement: "tab", space: "workspace", after: "tab" },
      }),
      false,
    );
    const request = backend.spawn.mock.calls[0][2];
    const check = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent === "herdr.remote.checkLaunch",
    )!;
    await act(async () => check.click());
    expect(backend.spawn).toHaveBeenLastCalledWith(
      "default",
      expect.objectContaining({ id: machine.id }),
      request,
      true,
    );
    expect(backend.spawn).toHaveBeenCalledTimes(2);
    expect(add.disabled).toBe(true);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
