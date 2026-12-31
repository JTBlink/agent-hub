import { notifyShortcutChange } from "./useShotShortcut";
import { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { ScanLine, Keyboard, RotateCcw } from "lucide-react";
import { useWorkbench } from "../../app/product/workbench";
import { ToggleSwitch } from "../../components/ToggleSwitch";
import {
  quickShot,
  type ShotStatus,
  type ShotPreferences as Preferences,
} from "../../lib/quickShotApi";
import { defaults, chord, conflict, shortcutLabel } from "./model";

export function ShortcutSettings({
  service = quickShot,
  mac = navigator.userAgent.includes("Mac"),
}: {
  mac?: boolean;
  service?: Pick<typeof quickShot, "read" | "save" | "start" | "changed">;
}) {
  const { t } = useTranslation();
  const { shortcuts } = useWorkbench();
  const [status, setStatus] = useState<ShotStatus>();
  const [record, setRecord] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    let version = 0;
    function refresh() {
      const request = ++version;
      service.read().then(
        (s) => {
          if (live && request === version) setStatus(s);
        },
        () => {
          if (live && request === version) setError("unavailable");
        },
      );
    }
    refresh();
    const off =
      "__TAURI_INTERNALS__" in window ? service.changed(refresh) : undefined;
    window.addEventListener("focus", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      live = false;
      void off?.then((stop) => stop());
    };
  }, [service]);
  async function change(next: Preferences) {
    if (busy) return;
    setError("");
    setRecord(false);
    setBusy(true);
    try {
      const saved = await service.save(next);
      setStatus(saved);
      notifyShortcutChange(saved);
    } catch (e) {
      setError(
        e === "conflict" ? "conflict" : e === "write" ? "write" : "unavailable",
      );
    } finally {
      setBusy(false);
    }
  }
  if (!status)
    return (
      <p role="status">
        {error ? t("quickShot.unavailable") : t("common.loading")}
      </p>
    );
  const { settings } = status;
  const key = shortcutLabel(settings.capture, mac);
  return (
    <section className="max-w-3xl space-y-4 text-sm text-primary">
      <h2 className="flex items-center gap-2 font-semibold">
        <Keyboard size={16} />
        {t("settings.tabs.shortcuts")}
      </h2>
      <div className="divide-y divide-border-subtle rounded-md border border-border-subtle bg-surface">
        <div className="flex flex-wrap items-center gap-3 p-4">
          <div className="grow">
            <h3 className="flex items-center gap-2 font-medium">
              <ScanLine size={16} />
              {t("quickShot.title")}
            </h3>
            <p className="mt-1 text-xs text-secondary">
              {t("quickShot.scope")}
            </p>
          </div>
          <button
            className="app-button-secondary border border-border rounded px-3 py-1 font-mono"
            disabled={busy}
            aria-label={t("quickShot.record")}
            aria-pressed={record}
            data-recording-shortcut={record ? "true" : undefined}
            onClick={(e) => {
              e.currentTarget.focus();
              setRecord(!record);
              setError("");
            }}
            onBlur={() => setRecord(false)}
            onKeyDown={(e) => {
              if (!record || e.key === "Tab") return;
              e.preventDefault();
              e.stopPropagation();
              if (e.key === "Escape") {
                setRecord(false);
                setError("");
                return;
              }
              if (
                e.repeat ||
                e.nativeEvent.isComposing ||
                ["Control", "Alt", "Meta", "Shift"].includes(e.key)
              )
                return;
              const value = chord(e);
              const problem = value
                ? conflict(value, mac, Object.values(shortcuts))
                : "modifier";
              if (problem) {
                setError(problem);
                return;
              }
              void change({ ...settings, capture: value });
            }}
          >
            {record ? t("quickShot.press") : key || t("quickShot.record")}
          </button>
          <button
            className="app-button-ghost"
            disabled={busy || !key}
            onClick={() => void change({ ...settings, capture: "" })}
          >
            {t("quickShot.disable")}
          </button>
          <button
            className="app-button-ghost inline-flex items-center gap-1"
            disabled={busy}
            onClick={() =>
              void change({
                ...settings,
                capture: status.default_capture ?? defaults(mac).capture,
              })
            }
          >
            <RotateCcw size={13} />
            {t("quickShot.reset")}
          </button>
        </div>
        <div className="flex items-center gap-3 p-4">
          <div className="grow">
            <h3>{t("quickShot.autoCopy")}</h3>
            <p className="mt-1 text-xs text-secondary">
              {t("quickShot.destination")}
            </p>
          </div>
          <ToggleSwitch
            title={t("quickShot.autoCopy")}
            checked={settings.copy}
            disabled={busy}
            onChange={() => void change({ ...settings, copy: !settings.copy })}
          />
        </div>
      </div>
      <p role="status" className="text-secondary">
        {!error && status.standby ? (
          t("quickShot.standby")
        ) : error || !status.available ? (
          <span className="text-danger">
            {t("quickShot." + (error || "unavailable"))}
          </span>
        ) : status.suspended ? (
          t("quickShot.paused")
        ) : (
          t("quickShot.remote")
        )}
      </p>
      <button
        className="app-button-secondary inline-flex items-center gap-2"
        onClick={() => void service.start()}
      >
        <ScanLine size={15} />
        {t("quickShot.try")}
      </button>
    </section>
  );
}
