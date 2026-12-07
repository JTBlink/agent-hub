import { useEffect, useState } from "react";
import { Settings2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../components/AppDialog";
import { ToggleSwitch } from "../../components/ToggleSwitch";
import { getErrorMessage } from "../../lib/error";
import { fleetMonitorSettings, type FleetSettings } from "./api";

export function FleetSettingsControl() {
  const { t } = useTranslation();
  const [shown, setShown] = useState(false);
  return (
    <>
      <button
        type="button"
        className="app-button-secondary"
        onClick={() => setShown(true)}
      >
        <Settings2 size={14} aria-hidden="true" />
        {t("fleetMonitor.settings", "Monitor settings")}
      </button>
      {shown && <FleetSettingsDialog dismiss={() => setShown(false)} />}
    </>
  );
}

function FleetSettingsDialog({ dismiss }: { dismiss: () => void }) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<FleetSettings>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const fallback = t(
    "fleetMonitor.settingsError",
    "Could not update monitor settings.",
  );

  useEffect(() => {
    let active = true;
    void fleetMonitorSettings().then(
      (value) => {
        if (active) setSettings(value);
      },
      (cause) => {
        if (active) setError(getErrorMessage(cause, fallback));
      },
    );
    return () => {
      active = false;
    };
  }, [fallback]);

  async function update(key: keyof FleetSettings, enabled: boolean) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    try {
      setSettings(await fleetMonitorSettings({ [key]: enabled }));
    } catch (cause) {
      setError(getErrorMessage(cause, fallback));
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppDialog
      title={t("fleetMonitor.settings", "Monitor settings")}
      busy={busy}
      onClose={dismiss}
    >
      {error && (
        <p role="alert" className="mb-3 text-sm text-warning">
          {error}
        </p>
      )}
      {settings ? (
        <div className="space-y-3">
          <FleetToggle
            label={t("fleetMonitor.background", "Background monitoring")}
            description={t(
              "fleetMonitor.backgroundHint",
              "Continue sampling while the monitor page is closed.",
            )}
            checked={settings.background}
            disabled={busy}
            change={(value) => void update("background", value)}
          />
          <FleetToggle
            label={t("fleetMonitor.notifications", "Desktop notifications")}
            description={t(
              "fleetMonitor.notificationsHint",
              "Show a desktop notification when a monitoring alert starts.",
            )}
            checked={settings.notifications}
            disabled={busy}
            change={(value) => void update("notifications", value)}
          />
        </div>
      ) : (
        !error && (
          <p role="status" className="text-sm text-muted">
            {t("common.loading", "Loading…")}
          </p>
        )
      )}
    </AppDialog>
  );
}

function FleetToggle({
  label,
  description,
  checked,
  disabled,
  change,
}: {
  label: string;
  description: string;
  checked: boolean;
  disabled: boolean;
  change: (value: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border-subtle p-3">
      <div>
        <p className="text-sm font-medium">{label}</p>
        <p className="mt-1 text-xs text-muted">{description}</p>
      </div>
      <ToggleSwitch
        checked={checked}
        disabled={disabled}
        title={label}
        onChange={() => change(!checked)}
      />
    </div>
  );
}
