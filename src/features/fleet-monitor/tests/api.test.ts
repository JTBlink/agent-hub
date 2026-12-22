// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import { fleetMonitorSnapshot } from "../api";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(null),
}));

it("explains collector contention in the active language and preserves other IO failures", async () => {
  await i18nReady;
  const previous = i18n.language;
  try {
    for (const [locale, hint] of [
      ["en", "stop only"],
      ["zh", "仅停止"],
      ["zh-TW", "僅停止"],
    ]) {
      await i18n.changeLanguage(locale);
      vi.mocked(invoke).mockRejectedValueOnce({
        kind: "io",
        message: "fleet_monitor.collector_busy",
      });
      await expect(fleetMonitorSnapshot()).rejects.toMatchObject({
        kind: "io",
        message: expect.stringContaining(hint),
      });
    }
    const denied = { kind: "io", message: "Permission denied" };
    vi.mocked(invoke).mockRejectedValueOnce(denied);
    await expect(fleetMonitorSnapshot()).rejects.toBe(denied);
  } finally {
    await i18n.changeLanguage(previous);
  }
});
