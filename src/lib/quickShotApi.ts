import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
export interface ShotPreferences {
  capture: string;
  copy: boolean;
}
export interface ShotStatus {
  settings: ShotPreferences;
  available: boolean;
  suspended: boolean;
}
export const quickShot = {
  start: () => invoke<void>("start_quick_shot"),
  read: () => invoke<ShotStatus>("quick_shot_settings"),
  save: (settings: ShotPreferences) =>
    invoke<ShotStatus>("set_quick_shot_settings", { settings }),
  present: () => invoke<void>("present_quick_shot"),
  frame: () => invoke<ArrayBuffer>("take_quick_shot"),
  export: (png: ArrayBuffer, action: "save" | "copy" | "agent") =>
    invoke<string>("export_quick_shot", png, {
      headers: { "x-output": action },
    }),
  pin: (width: number, height: number) =>
    invoke<void>("pin_quick_shot", { width, height }),
  drag: () => invoke<void>("drag_quick_shot"),
  attachment: (id: string) =>
    invoke<ArrayBuffer>("take_shot_attachment", { id }),
  changed: (callback: () => void) =>
    listen("quick-shot-settings-changed", callback),
  onAttachment: (receive: (image: string) => void) =>
    listen<string>("quick-shot-attachment", (event) => receive(event.payload)),
  close: () => invoke<void>("close_quick_shot"),
};
