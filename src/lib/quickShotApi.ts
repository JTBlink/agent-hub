import { getCurrentWebview } from "@tauri-apps/api/webview";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
const SHOT_ID_HEADER = "x-shot-id";

export const shotErrors = {
  expired: "shot_expired",
  clipboardChanged: "clipboard_changed",
  destinationChanged: "shot_destination_changed",
} as const;

export interface ShotPreferences {
  capture: string;
  copy: boolean;
}
export interface ShotStatus {
  settings: ShotPreferences;
  default_capture?: string;
  available: boolean;
  suspended: boolean;
  standby?: boolean;
}
export const quickShot = {
  start: () => invoke<void>("start_quick_shot"),
  read: () => invoke<ShotStatus>("quick_shot_settings"),
  save: (settings: ShotPreferences) =>
    invoke<ShotStatus>("set_quick_shot_settings", { settings }),
  present: () => invoke<void>("present_quick_shot"),
  captureId: () => invoke<string>("quick_shot_id"),
  frame: () => invoke<ArrayBuffer>("take_quick_shot"),
  export: (png: ArrayBuffer, action: "save" | "copy" | "agent", id?: string) =>
    invoke<string>("export_quick_shot", png, {
      headers: { "x-output": action, ...(id ? { [SHOT_ID_HEADER]: id } : {}) },
    }),
  pin: (width: number, height: number) =>
    invoke<void>("pin_quick_shot", { width, height }),
  drag: () => invoke<void>("drag_quick_shot"),
  onPermissionRequired: (callback: () => void) =>
    getCurrentWebview().listen("quick-shot-permission", callback),
  changed: (callback: () => void) =>
    listen("quick-shot-settings-changed", callback),
  confirmPaste: (id: string) => invoke<boolean>("confirm_shot_paste", { id }),
  onPane: (
    receive: (event: {
      id: string;
      label: string;
      stage: "begin" | "paste";
    }) => void,
  ) =>
    listen<{ id: string; label: string; stage: "begin" | "paste" }>(
      "quick-shot-pane",
      ({ payload }) => receive(payload),
    ),
  close: () => invoke<void>("close_quick_shot"),
};
