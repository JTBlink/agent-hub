import { useNavigate } from "react-router-dom";
import { useEffect } from "react";
import { quickShot, type ShotStatus } from "../../lib/quickShotApi";
import { chord } from "./model";

const changed = "quick-shot-setting";
export function notifyShortcutChange(status: ShotStatus) {
  window.dispatchEvent(new CustomEvent(changed, { detail: status }));
}

// Remote input may arrive directly in the focused webview instead of the OS hotkey queue.
export function useShotShortcut() {
  const navigate = useNavigate();
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let active = true;
    const off = quickShot.onPermissionRequired(() => {
      if (active)
        navigate("/settings#permissions", {
          state: { permission: "screen_capture" },
        });
    });
    return () => {
      active = false;
      void off.then((stop) => stop());
    };
  }, [navigate]);
  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let key = "",
      revision = 0;
    const apply = (s: ShotStatus) => {
      key = s.available && !s.suspended ? s.settings.capture : "";
    };
    const refresh = () => {
      const request = ++revision;
      void quickShot
        .read()
        .then((s) => {
          if (request === revision) apply(s);
        })
        .catch(() => {
          if (request === revision) key = "";
        });
    };
    const update = (e: Event) => {
      revision++;
      apply((e as CustomEvent<ShotStatus>).detail);
    };
    const handle = (e: KeyboardEvent) => {
      if (
        !key ||
        e.defaultPrevented ||
        e.repeat ||
        e.isComposing ||
        !(e.altKey || e.ctrlKey || e.metaKey) ||
        key !== chord(e)
      )
        return;
      if (
        e.target instanceof Element &&
        e.target.closest("[data-recording-shortcut]")
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      void quickShot.start();
    };
    const off = quickShot.changed(refresh);
    refresh();
    window.addEventListener("focus", refresh);
    window.addEventListener(changed, update);
    window.addEventListener("keydown", handle, true);
    return () => {
      revision++;
      void off.then((stop) => stop());
      window.removeEventListener("focus", refresh);
      window.removeEventListener(changed, update);
      window.removeEventListener("keydown", handle, true);
    };
  }, []);
}
