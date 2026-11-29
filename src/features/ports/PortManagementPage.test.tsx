// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import PortManagementPage from "./PortManagementPage";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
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
