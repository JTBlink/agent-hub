// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import PortManagementPage from "./PortManagementPage";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    i18n: { language: "en" },
    t: (key: string, params?: { endpoint?: string }) =>
      params?.endpoint ? `${key} ${params.endpoint}` : key,
  }),
}));

it("requires confirmation to stop an owner and disables stopping protected processes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const target = {
    protocol: "tcp",
    address: "127.0.0.1",
    port: 1420,
    pid: 42,
    started: 1000,
  };
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "list_local_ports") {
      return [
        { ...target, process: "vite", connections: 1, can_stop: true },
        {
          ...target,
          protocol: "udp",
          port: 5353,
          pid: 1,
          process: "example",
          connections: null,
          can_stop: false,
        },
      ];
    }
  });
  try {
    await act(async () => root.render(<PortManagementPage />));
    const btn = (address: string) =>
      host.querySelector<HTMLButtonElement>(
        `button[aria-label="ports.stopEndpoint ${address}"]`,
      )!;
    expect(btn("127.0.0.1:5353").disabled).toBe(true);
    await act(async () => btn("127.0.0.1:1420").click());
    expect(invoke).not.toHaveBeenCalledWith(
      "stop_local_port_process",
      expect.anything(),
    );
    const confirm = [
      ...host.querySelectorAll<HTMLButtonElement>(
        '[role="alertdialog"] button',
      ),
    ].find((button) => button.textContent === "ports.stop")!;
    await act(async () => confirm.click());
    expect(invoke).toHaveBeenCalledWith("stop_local_port_process", { target });
    expect(host.querySelector('[role="alertdialog"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("groups different PIDs by application, counts process resources once and sorts the groups", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const endpoint = {
    address: "127.0.0.1",
    protocol: "tcp",
    started: 1000,
    connections: 0,
    can_stop: true,
  };
  const editor = {
    ...endpoint,
    application: "Editor",
    application_path: "~/Applications/Editor.app",
    executable: "~/Applications/Editor.app/Contents/MacOS/editor",
    directory: "~/projects/example",
    pid: 71,
    process: "editor",
    uptime_seconds: 75,
    cpu_percent: 3,
    memory_bytes: 2 * 1024 ** 2,
  };
  vi.mocked(invoke).mockResolvedValue([
    { ...editor, port: 3200 },
    { ...editor, port: 3300 },
    { ...editor, port: 3400, pid: 72, cpu_percent: 4 },
    {
      ...endpoint,
      port: 4000,
      pid: 73,
      process: "worker",
      cpu_percent: 8,
      memory_bytes: 7 * 1024 ** 2,
    },
  ]);
  const groupLabels = () =>
    [...host.querySelectorAll("tbody")].map((row) =>
      row.getAttribute("aria-label"),
    );
  try {
    await act(async () => root.render(<PortManagementPage />));
    expect(groupLabels()).toEqual(["Editor", "worker"]);
    const group = host.querySelector('tbody[aria-label="Editor"]')!;
    expect(group.querySelector("tr")?.textContent).toContain("7%");
    expect(group.querySelector("tr")?.textContent).toContain("4 MB");
    expect(group.textContent?.match(/PID 71/g)).toHaveLength(1);
    expect(group.textContent).toContain("~/projects/example");
    expect(group.textContent).toContain(editor.executable);
    expect(group.textContent).toContain("ports.uptime");
    for (const metric of ["ports.cpu", "ports.memory"]) {
      const button = [...host.querySelectorAll("thead button")].find(
        (item) => item.textContent === metric,
      );
      await act(async () => (button as HTMLButtonElement).click());
      expect(groupLabels()).toEqual(["worker", "Editor"]);
      expect(button?.closest("th")?.getAttribute("aria-sort")).toBe(
        "descending",
      );
    }
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
