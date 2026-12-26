import type { ShotPreferences as Preferences } from "../../lib/quickShotApi";
export const defaults = (mac: boolean): Preferences => ({
  capture: mac ? "Shift+Meta+A" : "Alt+A",
  copy: false,
});
export function chord(
  e: Pick<
    KeyboardEvent,
    "code" | "ctrlKey" | "altKey" | "shiftKey" | "metaKey"
  >,
) {
  const key = e.code.replace(/^(Key|Digit)/, "");
  if (!/^([A-Z0-9]|F([1-9]|1[0-9]|2[0-4]))$/.test(key)) return "";
  return [
    e.ctrlKey && "Ctrl",
    e.altKey && "Alt",
    e.shiftKey && "Shift",
    e.metaKey && "Meta",
    key,
  ]
    .filter(Boolean)
    .join("+");
}
export function conflict(value: string, mac: boolean, reserved: string[]) {
  if (!value) return null;
  if (!value.includes("+") || /^Shift\+[^+]+$/.test(value)) return "modifier";
  if (mac && /^Alt\+(Shift\+)?[^+]+$/.test(value)) return "option";
  if (
    (mac && /^(Ctrl\+)?Shift\+Meta\+[3456]$/.test(value)) ||
    (!mac && value === "Shift+Meta+S") ||
    /^(Meta|Ctrl)\+[ACVXZQWS]$/.test(value) ||
    /^(Ctrl\+Shift|Shift\+Meta)\+[ZP]$/.test(value) ||
    value === "Alt+F4" ||
    reserved.some((s) =>
      [
        s
          .replace("Mod+", mac ? "Meta+" : "Ctrl+")
          .replace("Meta+Shift+", "Shift+Meta+"),
        s.replace("Mod+", "Ctrl+"),
      ].includes(value),
    )
  )
    return "reserved";
  return null;
}

export function shortcutLabel(chord: string, mac: boolean) {
  return mac
    ? chord.replace("Shift+Meta+", "⌘+Shift+").replace("Meta+", "⌘+")
    : chord.replace("Meta+", "Win+");
}
