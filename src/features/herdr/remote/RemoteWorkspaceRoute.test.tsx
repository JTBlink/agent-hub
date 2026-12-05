// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, test, vi } from "vitest";
import { RemoteSidebar } from "./RemoteSidebar";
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
vi.mock("react-i18next", async (load) => ({
  ...(await load<typeof import("react-i18next")>()),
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
      id: "sp123abc45",
      name: "",
      folder: "",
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
  const target = { session: "default", machine, space: "sp123abc45" };
  const url = remoteUrl(target);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={[url]}>
          <RemoteSidebar
            target={target}
            picker={null}
            onManage={() => {}}
            onOpen={() => {}}
          />
          <RemoteWorkspaceRoute />
        </MemoryRouter>,
      ),
    );
    expect(host.querySelector("[data-remote-viewer]")).toBeTruthy();
    const workspace = host.querySelector(
      '[data-herdr-workspace="hc:space/sp123abc45"]',
    );
    expect(workspace?.textContent).toContain("herdr.remote.unnamedSpace");
    expect(host.textContent).not.toContain("sp123abc45");
    const add = host.querySelector<HTMLButtonElement>(
      '[aria-label="terminal.newMenu"]',
    )!;
    const newTerminal = () =>
      Array.from(
        document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
      ).find((item) => item.textContent === "terminal.new")!;
    await act(async () => add.click());
    await act(async () => newTerminal().click());
    expect(backend.spawn).toHaveBeenCalledWith(
      "default",
      expect.objectContaining({ id: machine.id }),
      expect.objectContaining({
        destination: { placement: "tab", space: "sp123abc45", after: "tab" },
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
    await act(async () => add.click());
    expect(newTerminal().disabled).toBe(true);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
