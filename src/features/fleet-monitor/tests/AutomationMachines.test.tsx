// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { it, expect, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import i18n, { i18nReady } from "../../../i18n";
import { SidebarVisibilityContext } from "../../../hooks/sidebarVisibility";
import { AutomationMachines } from "../AutomationMachines";
import { fleetMonitorSnapshot, type FleetSnapshot } from "../api";

vi.mock("../../../lib/settingsApi", () => ({
  getSettings: vi.fn().mockResolvedValue(null),
  setSettings: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(null),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: vi.fn().mockResolvedValue(() => {}),
}));
vi.mock("@app/herdr", () => ({
  HerdrMachineSidebarControls: () => null,
  useRemoteMachinePins: () => ({ ids: new Set(["remote:b"]) }),
}));
vi.mock("../api", () => ({ fleetMonitorSnapshot: vi.fn() }));

it("shares the pinned fleet list, isolates late replies and targets actions at the selected peer", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("zh");
  const remoteSidebar = document.createElement("div");
  const sidebar = document.createElement("div"),
    host = document.createElement("div");
  const root = createRoot(host);
  vi.mocked(fleetMonitorSnapshot).mockResolvedValue({
    session: "hc:work",
    loaded: true,
    refreshing: false,
    alerts: [],
    error: null,
    unread: 0,
    thresholds: { cpu: 90, memory: 95, disk_free_bytes: 1000 },
    sources: [{ id: "hc:work", name: "work" }],
    machines: ["local", "a", "b", "offline"].map((id) => ({
      id: id === "local" ? id : "remote:" + id,
      name: "node-" + id,
      local: id === "local",
      connection: id === "offline" ? "offline" : "online",
      sampling: "fresh",
      os: "macOS",
      arch: "arm64",
      sample: null,
      history: [],
      observed_at: 1,
      last_attempt_at: null,
    })),
  } as FleetSnapshot);
  const task = {
    id: "agent_hub:task",
    name: "清理磁盘",
    status: "active",
    enabled: true,
    revision: 3,
    can_toggle: true,
    can_run: true,
    schedule: "0 8 * * *",
  };
  let late!: (value: unknown) => void;
  const call = vi.mocked(invoke).mockClear();
  call
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          late = resolve;
        }),
    )
    .mockImplementation(async (_, args) => {
      if (
        (args as { request: { kind: string } }).request.kind === "capabilities"
      )
        return {
          scope: "test",
          invalid: 0,
          providers: [
            {
              product_id: "standard",
              version: "1",
              automatic: true,
              protocol: "1",
              binding: "bound",
              reason: null,
              operations: ["list_summary", "logs", "run", "pause", "resume"],
            },
            {
              product_id: "custom",
              version: "3",
              executable: "/tmp/custom-cli",
              automatic: false,
              protocol: "1",
              binding: "other",
              reason: null,
              operations: ["list_summary"],
            },
          ],
        };
      return { ticket: "from-list", tasks: [task], issues: [] };
    });
  const select = async (name: string) =>
    act(async () =>
      Array.from(sidebar.querySelectorAll("button"))
        .find((b) => b.textContent?.includes(name))!
        .click(),
    );
  const action = async (label: string) =>
    act(async () =>
      host
        .querySelector<HTMLButtonElement>('[aria-label^="' + label + '"]')!
        .click(),
    );
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/automation?source=hc:work"]}>
          <SidebarVisibilityContext.Provider
            value={{
              routeSidebarContainer: sidebar,
              resourcePanelVisible: true,
              setResourcePanelVisible: () => {},
            }}
          >
            <AutomationMachines remoteSidebar={remoteSidebar}>
              LOCAL
            </AutomationMachines>
          </SidebarVisibilityContext.Provider>
        </MemoryRouter>,
      ),
    );
    expect(host.textContent).toContain("LOCAL");
    expect(sidebar.textContent!.indexOf("node-b")).toBeLessThan(
      sidebar.textContent!.indexOf("node-a"),
    );
    await select("node-offline");
    expect(remoteSidebar.textContent).toContain(
      i18n.t("automation.remoteOffline"),
    );
    expect(call).not.toHaveBeenCalled();
    await select("node-a");
    expect(remoteSidebar.textContent).toContain(i18n.t("common.loading"));
    await select("node-b");
    await act(async () =>
      late({ tasks: [{ ...task, name: "Wrong peer" }], issues: [] }),
    );
    expect(host.textContent).toContain("清理磁盘");
    expect(host.textContent).toContain("返回本机");
    expect(host.querySelector('td[title="0 8 * * *"]')?.textContent).toBe(
      "每天 08:00",
    );
    const search = host.querySelector('input[type="search"]')!;
    const filter = (query: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )?.set?.call(search, query);
        search.dispatchEvent(new Event("input", { bubbles: true }));
      });
    await filter("工作日");
    expect(host.textContent).not.toContain("清理磁盘");
    await filter("每天 08:00");
    expect(host.textContent).toContain("清理磁盘");
    await filter("0 8 * * *");
    expect(host.textContent).toContain("清理磁盘");
    expect(host.textContent).not.toContain("Wrong peer");
    expect(remoteSidebar.textContent).toContain("清理磁盘");
    expect(remoteSidebar.textContent).not.toContain("Wrong peer");
    const lists = () =>
      call.mock.calls.filter(
        ([, args]) =>
          (args as { request: { kind: string } }).request.kind === "list",
      );
    expect(lists()).toHaveLength(1);
    await act(async () =>
      remoteSidebar
        .querySelector<HTMLButtonElement>(".group-caption button")!
        .click(),
    );
    expect(lists()).toHaveLength(2);
    expect(lists()[1][1]).toMatchObject({
      source: "hc:work",
      target: "remote:b",
    });
    await action("停用定时运行");
    expect(call).toHaveBeenCalledWith("herdr_remote_automation", {
      source: "hc:work",
      target: "remote:b",
      binding: "from-list",
      request: { kind: "pause", id: task.id, revision: 3 },
    });
    call.mockResolvedValueOnce({ available: true, content: "remote output" });
    await action("当前 / 最近一次输出");
    expect(host.textContent).toContain("remote output");
    call.mockRejectedValueOnce(new Error("lost response"));
    await action("立即运行");
    expect(host.textContent).toContain("lost response");
    expect(remoteSidebar.querySelector(".member")).toBeNull();
    expect(
      call.mock.calls.filter(
        ([, args]) =>
          (args as { request: { kind: string } }).request.kind === "run",
      ),
    ).toHaveLength(1);
    const pick = Array.from(host.querySelectorAll("button")).find(
      (button) =>
        button.textContent?.includes("信任并固定") &&
        button.parentElement?.textContent?.includes("custom"),
    );
    expect(pick).toBeDefined();
    await act(async () => pick!.click());
    expect(call).toHaveBeenCalledWith("herdr_remote_automation", {
      source: "hc:work",
      target: "remote:b",
      request: { kind: "list" },
      binding: "other",
    });
    expect(host.textContent).toContain("仅可查看");
    expect(host.querySelector('[aria-label^="立即运行"]')).toBeNull();
    expect(
      host.querySelector('[aria-label^="当前 / 最近一次输出"]'),
    ).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
