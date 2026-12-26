// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { useShotShortcut } from "../useShotShortcut";
import { quickShot } from "../../../lib/quickShotApi";

function Location() {
  useShotShortcut();
  const { pathname, hash, state } = useLocation();
  return (
    <output>
      {pathname}
      {hash} {state?.permission}
    </output>
  );
}

it("only navigates on interactive permission failure, and does not recapture on focus", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const node = document.createElement("div");
  const root = createRoot(node);
  let unsubscriptions = 0;
  let denied!: () => void;
  vi.spyOn(quickShot, "onPermissionRequired").mockImplementation(async (cb) => {
    denied = cb;
    return () => {
      unsubscriptions++;
    };
  });
  vi.spyOn(quickShot, "changed").mockResolvedValue(() => {});
  vi.spyOn(quickShot, "read").mockResolvedValue({
    settings: { capture: "Shift+Meta+A", copy: false },
    available: true,
    suspended: false,
  });
  const start = vi.spyOn(quickShot, "start").mockResolvedValue(undefined);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/project"]}>
          <Location />
        </MemoryRouter>,
      ),
    );
    expect(node.textContent?.trim()).toBe("/project");
    await act(async () => denied());
    expect(node.textContent).toBe("/settings#permissions screen_capture");
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(start).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
  expect(unsubscriptions).toBeGreaterThan(0);
});
