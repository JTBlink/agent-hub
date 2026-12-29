// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { BackupPreferences } from "../BackupPreferences";
import { getSettings, setSettings } from "../../lib/tauri";
vi.mock("../../lib/tauri", () => ({
  getSettings: vi.fn(),
  setSettings: vi.fn(),
}));
vi.mock("@app/github-backup", () => ({ GhCredentialSetting: () => null }));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
it("opts this device into SSH sync separately from automatic sync", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(getSettings).mockResolvedValue(null);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <BackupPreferences
          disabled={false}
          autoBackupEnabled
          autoBackupSaving={false}
          onToggleAutoBackup={vi.fn()}
        />,
      ),
    );
    const button = host.querySelector<HTMLButtonElement>(
      '[aria-label="backup.sshTitle"]',
    )!;
    expect(button.getAttribute("aria-checked")).toBe("false");
    await act(async () => button.click());
    expect(setSettings).toHaveBeenCalledWith("backup_ssh_enabled", "on");
    expect(button.getAttribute("aria-checked")).toBe("true");
    await act(async () => button.click());
    expect(setSettings).toHaveBeenLastCalledWith("backup_ssh_enabled", "off");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
