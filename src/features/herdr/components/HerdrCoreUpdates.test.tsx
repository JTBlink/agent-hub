// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { beforeEach, expect, it, vi } from "vitest";
import * as api from "../api";
import { HerdrCoreUpdates } from "./HerdrCoreUpdates";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../api", () => ({
  detectHerdr: vi.fn(),
  checkHerdrUpdate: vi.fn(),
  updateHerdr: vi.fn(),
}));

beforeEach(() => vi.resetAllMocks());

it("checks on open and updates official Core only when requested", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const installed = {
    path: "<workspace>/hc",
    version: "0.1.23",
    managed: false,
  };
  vi.mocked(api.detectHerdr).mockResolvedValue(installed);
  vi.mocked(api.checkHerdrUpdate)
    .mockResolvedValueOnce({
      latest_version: installed.version,
      has_update: false,
      managed: false,
    })
    .mockResolvedValue({
      latest_version: "0.1.24",
      has_update: true,
      managed: false,
      self_update: true,
    });
  vi.mocked(api.updateHerdr)
    .mockRejectedValueOnce(new Error("Update failed"))
    .mockResolvedValueOnce({ ...installed, version: "0.1.24" });
  const onUpdated = vi.fn();
  const host = document.createElement("div");
  const root = createRoot(host);
  const button = (label: string) =>
    [...host.querySelectorAll("button")].find(
      (item) => item.textContent === label,
    );
  try {
    await act(async () =>
      root.render(<HerdrCoreUpdates onUpdated={onUpdated} />),
    );
    expect(host.textContent).toContain("Herdr Core 0.1.23");
    expect(host.textContent).toContain("herdr.upToDate");
    expect(host.textContent).toContain("herdr.coreUpdates.checkedAt");
    expect(button("herdr.updateVersion")).toBeUndefined();
    await act(async () => button("herdr.checkUpdate")?.click());
    expect(api.updateHerdr).not.toHaveBeenCalled();
    await act(async () => button("herdr.updateVersion")?.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "Update failed",
    );
    expect(onUpdated).not.toHaveBeenCalled();
    await act(async () => button("herdr.updateVersion")?.click());
    expect(api.updateHerdr).toHaveBeenLastCalledWith("0.1.24");
    expect(host.textContent).toContain("Herdr Core 0.1.24");
    expect(onUpdated).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("keeps package-manager updates in their original installation channel", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(api.detectHerdr).mockResolvedValue({
    path: "<workspace>/hc",
    version: "0.1.23",
    managed: false,
  });
  vi.mocked(api.checkHerdrUpdate).mockResolvedValue({
    latest_version: "0.1.24",
    has_update: true,
    managed: false,
    self_update: false,
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(<HerdrCoreUpdates onUpdated={vi.fn()} />),
    );
    expect(host.textContent).toContain("herdr.coreUpdates.external");
    expect(
      [...host.querySelectorAll("button")].map((b) => b.textContent),
    ).toEqual(["herdr.checkUpdate"]);
    expect(api.updateHerdr).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("reports a failed check without claiming the Core is up to date and allows retry", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(api.detectHerdr).mockResolvedValue({
    path: "<workspace>/hc",
    version: "0.1.23",
    managed: true,
  });
  vi.mocked(api.checkHerdrUpdate)
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValue({
      latest_version: "0.1.24",
      has_update: true,
      managed: true,
    });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(<HerdrCoreUpdates onUpdated={vi.fn()} />),
    );
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("offline");
    expect(host.textContent).not.toContain("herdr.upToDate");
    expect(host.textContent).not.toContain("herdr.coreUpdates.checkedAt");
    await act(async () => host.querySelector("button")?.click());
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.textContent).toContain("herdr.updateVersion");
    expect(api.updateHerdr).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
