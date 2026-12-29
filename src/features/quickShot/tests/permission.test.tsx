// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { useShotShortcut } from "../useShotShortcut";
import { quickShot } from "../../../lib/quickShotApi";

import { ShotPermissionDialog } from "../ShotPermissionDialog";
import {
  getSystemPermissions,
  openSystemPermissionSettings,
} from "../../../lib/systemPermissions";
vi.mock("../../../lib/systemPermissions", () => ({
  getSystemPermissions: vi.fn(),
  openSystemPermissionSettings: vi.fn(),
}));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});

function Location() {
  const { permissionOpen, closePermission } = useShotShortcut();
  const { pathname, hash, state } = useLocation();
  return (
    <>
      <output>
        {pathname}
        {hash} {state?.permission}
      </output>
      {permissionOpen && <ShotPermissionDialog onClose={closePermission} />}
    </>
  );
}

it("keeps the route, opens settings only on click and rechecks without recapturing", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  const node = document.createElement("div");
  const prototype = HTMLDialogElement.prototype;
  const original = { showModal: prototype.showModal, close: prototype.close };
  prototype.showModal = function () {
    this.open = true;
    this.querySelector("button")?.focus();
  };
  prototype.close = function () {
    this.open = false;
  };
  document.body.append(node);
  vi.mocked(getSystemPermissions).mockResolvedValue({
    platform: "macos",
    accessibility: false,
    screen_capture: false,
  });
  vi.mocked(openSystemPermissionSettings).mockResolvedValue();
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
    expect(node.querySelector("output")?.textContent?.trim()).toBe("/project");
    expect(node.querySelectorAll("dialog article")).toHaveLength(1);
    expect(document.activeElement).toBe(node.querySelector("dialog section"));
    expect(node.querySelector("dialog h2")?.textContent).toBe(
      "settings.permissions.screen_capture.dialogTitle",
    );
    expect(node.querySelector("dialog strong")?.textContent).toBe(
      "settings.permissions.screen_capture.toggle",
    );
    expect(node.querySelector("summary")?.textContent).toContain(
      "settings.permissions.screen_capture.alreadyOn",
    );
    expect(openSystemPermissionSettings).not.toHaveBeenCalled();
    await act(async () => denied());
    expect(node.querySelectorAll("dialog")).toHaveLength(1);
    const openButton = () =>
      Array.from(node.querySelectorAll("article button")).find(
        (button) =>
          button.textContent === "settings.permissions.screen_capture.openPane",
      ) as HTMLButtonElement | undefined;
    await act(async () => openButton()!.click());
    expect(openSystemPermissionSettings).toHaveBeenCalledExactlyOnceWith(
      "screen_capture",
    );
    await act(async () => node.querySelector("summary")!.click());
    await act(async () =>
      node.querySelector<HTMLButtonElement>("details button")!.click(),
    );
    expect(openSystemPermissionSettings).toHaveBeenLastCalledWith(
      "screen_capture",
      true,
    );
    node.querySelector("dialog")!.close();
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(document.activeElement).toBe(node.querySelector("dialog section"));
    expect(node.querySelector("details")?.open).toBe(true);
    vi.mocked(openSystemPermissionSettings).mockRejectedValueOnce(
      new Error("not bundled"),
    );
    await act(async () =>
      node.querySelector<HTMLButtonElement>("details button")!.click(),
    );
    expect(node.querySelector('[role="alert"]')?.textContent).toBe(
      "settings.permissions.screen_capture.revealError",
    );
    vi.mocked(getSystemPermissions).mockResolvedValue({
      platform: "macos",
      accessibility: false,
      screen_capture: true,
    });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(node.querySelector("article")?.textContent).toContain(
      "settings.permissions.granted",
    );
    expect(node.querySelector("article strong")).toBeNull();
    expect(openButton()).toBeUndefined();
    expect(openSystemPermissionSettings).toHaveBeenCalledTimes(3);
    await act(async () => {
      node.querySelector("dialog")!.dispatchEvent(new Event("cancel"));
    });
    expect(node.querySelector("dialog")).toBeNull();
    expect(node.textContent?.trim()).toBe("/project");
    expect(start).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    Object.assign(prototype, original);
    node.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  }
  expect(unsubscriptions).toBeGreaterThan(0);
});
