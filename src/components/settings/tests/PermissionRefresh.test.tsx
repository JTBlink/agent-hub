// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { PermissionSettings } from "../PermissionSettings";
import { getSystemPermissions } from "../../../lib/systemPermissions";

const { listen } = vi.hoisted(() => ({ listen: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ isTauri: () => true }));
vi.mock("@tauri-apps/api/window", () => ({
  getCurrentWindow: () => ({ onFocusChanged: listen }),
}));
vi.mock("../../../lib/systemPermissions", () => ({
  getSystemPermissions: vi.fn(),
}));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});

it("rechecks both permissions on native return and drops stale results on failure", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const stop = vi.fn();
  listen.mockResolvedValue(stop);
  const denied = {
    platform: "macos",
    accessibility: false,
    screen_capture: false,
  };
  vi.mocked(getSystemPermissions)
    .mockResolvedValueOnce(denied)
    .mockResolvedValueOnce(denied)
    .mockResolvedValue({
      ...denied,
      accessibility: true,
      screen_capture: true,
    });
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<PermissionSettings active />));
    const rows = host.querySelectorAll("article");
    expect(rows[3].textContent).toContain(
      "settings.permissions.screen_capture.unavailable",
    );
    expect(rows[3].querySelector("summary")?.textContent).toContain(
      "screen_capture.alreadyOn",
    );
    await act(async () => listen.mock.calls[0][0]({ payload: true }));
    await act(async () => vi.advanceTimersByTimeAsync(1500));
    for (const row of [rows[2], rows[3]])
      expect(row.textContent).toContain("settings.permissions.granted");
    expect(rows[3].querySelector("summary")).toBeNull();
    expect(rows[3].textContent).not.toContain("screen_capture.enable");
    vi.mocked(getSystemPermissions).mockRejectedValueOnce(new Error("offline"));
    await act(async () => host.querySelector("button")!.click());
    for (const row of [rows[2], rows[3]])
      expect(row.textContent).toContain("settings.permissions.unavailable");
    await act(async () => root.render(<PermissionSettings active={false} />));
    expect(stop).toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
