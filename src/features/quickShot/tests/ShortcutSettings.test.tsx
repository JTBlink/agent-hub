// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { expect, it, vi } from "vitest";
import zh from "../../../i18n/zh.json";
import { quickShot } from "../../../lib/quickShotApi";
import { ShortcutSettings } from "../ShortcutSettings";
import { defaults } from "../model";

it.each([defaults(true).capture, ""])(
  "records, rejects collisions without changing the previous key, disables and resets to %s",
  async (default_capture) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    const i18n = createInstance();
    await i18n.init({ lng: "zh", resources: { zh: { translation: zh } } });
    const original = {
      settings: defaults(true),
      default_capture,
      available: true,
      suspended: false,
    };
    vi.spyOn(quickShot, "read").mockResolvedValue(original);
    const save = vi
      .spyOn(quickShot, "save")
      .mockImplementation(async (settings) => ({ ...original, settings }));
    try {
      await act(async () =>
        root.render(
          <I18nextProvider i18n={i18n}>
            <ShortcutSettings mac />
          </I18nextProvider>,
        ),
      );
      const trigger = container.querySelector<HTMLButtonElement>(
        '[aria-label="录入快捷键"]',
      )!;
      const press = async (code: string, modifiers: KeyboardEventInit) =>
        act(async () => {
          trigger.dispatchEvent(
            new KeyboardEvent("keydown", {
              bubbles: true,
              cancelable: true,
              code,
              ...modifiers,
            }),
          );
        });
      await act(async () => trigger.click());
      await press("KeyA", { altKey: true, key: "å" });
      expect(container.textContent).toContain(zh.quickShot.option);
      await press("KeyS", { metaKey: true });
      expect(container.textContent).toContain(zh.quickShot.reserved);
      expect(save).not.toHaveBeenCalled();
      save.mockRejectedValueOnce("conflict");
      await press("KeyG", { ctrlKey: true, shiftKey: true });
      expect(trigger.textContent).toBe("⌘+Shift+A");
      expect(container.textContent).toContain(zh.quickShot.conflict);
      await act(async () => trigger.click());
      await press("KeyG", { ctrlKey: true, shiftKey: true });
      expect(trigger.textContent).toBe("Ctrl+Shift+G");
      const click = async (label: string) =>
        act(async () => {
          [...container.querySelectorAll("button")]
            .find((b) => b.textContent === label)!
            .click();
        });
      await click(zh.quickShot.disable);
      expect(save).toHaveBeenLastCalledWith({ capture: "", copy: false });
      await click(zh.quickShot.reset);
      expect(save).toHaveBeenLastCalledWith({
        capture: default_capture,
        copy: false,
      });
    } finally {
      await act(async () => root.unmount());
      container.remove();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    }
  },
);

it("shows standby until another edition releases the shortcut", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  const i18n = createInstance();
  await i18n.init({ lng: "zh", resources: { zh: { translation: zh } } });
  const active = {
    settings: defaults(true),
    available: true,
    suspended: false,
  };
  vi.spyOn(quickShot, "read")
    .mockResolvedValueOnce({ ...active, available: false, standby: true })
    .mockResolvedValue(active);
  try {
    await act(async () =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <ShortcutSettings mac />
        </I18nextProvider>,
      ),
    );
    expect(container.textContent).toContain(zh.quickShot.standby);
    expect(container.textContent).not.toContain(zh.quickShot.unavailable);
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(container.textContent).toContain(zh.quickShot.remote);
  } finally {
    await act(async () => root.unmount());
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
