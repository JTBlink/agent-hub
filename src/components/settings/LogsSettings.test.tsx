// @vitest-environment jsdom
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { getRecentLogExcerpt } from "../../lib/tauri";
import { LogsSettings } from "./LogsSettings";

vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../../lib/tauri", () => ({ getRecentLogExcerpt: vi.fn() }));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});

it("copies the displayed log excerpt and reports a refresh failure", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const excerpt =
    "ERROR [app] Git operation failed\nfatal: Cannot fast-forward";
  vi.mocked(getRecentLogExcerpt)
    .mockResolvedValueOnce({
      log_path: "~/.agent-hub/logs/agent-hub.log",
      excerpt,
      line_count: 2,
      has_warnings: true,
    })
    .mockRejectedValueOnce({ kind: "io", message: "Log is unreadable" });
  const host = document.createElement("div");
  const root = createRoot(host);
  const copy = () =>
    host.querySelector<HTMLButtonElement>('[aria-label="settings.copyLogs"]');
  try {
    await act(async () => root.render(<LogsSettings />));
    expect(host.querySelector("pre")?.textContent).toBe(excerpt);
    await act(async () => copy()!.click());
    expect(writeText).toHaveBeenCalledExactlyOnceWith(excerpt);
    const refresh = [...host.querySelectorAll("button")].find((button) =>
      button.textContent?.includes("settings.refreshLogs"),
    );
    await act(async () => refresh!.click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "Log is unreadable",
    );
    expect(copy()).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
