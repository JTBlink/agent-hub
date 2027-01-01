// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, expect, it, vi } from "vitest";
import { ToolboxLinks } from "../Toolbox";
import Volumes from "../Volumes";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@app/cloud-sync", () => ({ cloudSyncEnabled: true }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

async function render(page: React.ReactNode) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<MemoryRouter>{page}</MemoryRouter>));
  return { host, close: () => act(async () => root.unmount()) };
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
  document.body.replaceChildren();
});

it("links independent tools without scanning hardware, processes or applications", async () => {
  const { host, close } = await render(<ToolboxLinks />);
  expect(
    [...host.querySelectorAll("a")].map((link) => link.getAttribute("href")),
  ).toEqual(["/toolbox/volumes", "/ports", "/applications"]);
  expect(invoke).not.toHaveBeenCalled();
  await close();
});

it("keeps the login opt-in local and sends the current revision for shared edits", async () => {
  const status = {
    supported: true,
    login: false,
    revision: "before",
    drives: [
      { uuid: "fixture", name: "Sample", connected: true, selected: false },
    ],
  };
  vi.mocked(invoke).mockImplementation(async (command) => {
    if (command === "volume_mount_status") return { ...status };
    if (command === "set_volume_login") status.login = true;
    if (command === "set_volume_mount") status.drives[0].selected = true;
  });
  const { host, close } = await render(<Volumes />);
  const toggle = host.querySelector<HTMLButtonElement>("[role=switch]")!;
  await act(async () => toggle.click());
  expect(invoke).toHaveBeenCalledWith("set_volume_login", { enabled: true });
  expect(toggle.getAttribute("aria-checked")).toBe("true");
  await act(async () =>
    host.querySelector<HTMLButtonElement>("li button")!.click(),
  );
  expect(invoke).toHaveBeenCalledWith("set_volume_mount", {
    uuid: "fixture",
    enabled: true,
    revision: "before",
  });
  expect(host.textContent).toContain("toolbox.remove");
  await close();
});

it("shows a retryable error when the drive scan fails", async () => {
  vi.mocked(invoke)
    .mockRejectedValueOnce(new Error("scan failed"))
    .mockResolvedValueOnce({ supported: true, login: false, drives: [] });
  const { host, close } = await render(<Volumes />);
  expect(host.querySelector("[role=alert]")?.textContent).toContain(
    "scan failed",
  );
  await act(async () => host.querySelector("button")!.click());
  expect(host.textContent).toContain("toolbox.empty");
  await close();
});

it("keeps the removal confirmation open on failure and retries the original revision", async () => {
  const drive = {
    uuid: "sample",
    name: "External",
    selected: true,
    connected: false,
  };
  const status = {
    supported: true,
    login: true,
    drives: [drive],
    revision: "first",
  };
  vi.mocked(invoke)
    .mockResolvedValueOnce(status)
    .mockRejectedValueOnce(new Error("busy"))
    .mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce({ ...status, drives: [] });
  const { host, close } = await render(<Volumes />);
  await act(async () =>
    host.querySelector<HTMLButtonElement>("li button")!.click(),
  );
  const confirm = () =>
    [...document.querySelectorAll("button")].find(
      (b) => b.textContent === "toolbox.remove",
    )!;
  await act(async () => confirm().click());
  expect(document.querySelector('[role="alert"]')?.textContent).toContain(
    "busy",
  );
  await act(async () => confirm().click());
  expect(invoke).toHaveBeenNthCalledWith(3, "set_volume_mount", {
    uuid: "sample",
    enabled: false,
    revision: "first",
  });
  expect(host.textContent).toContain("toolbox.empty");
  await close();
});
