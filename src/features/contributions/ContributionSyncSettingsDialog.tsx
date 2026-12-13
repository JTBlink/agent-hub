import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { AppDialog } from "../../components/AppDialog";
import { ThemedSelect } from "../../components/ThemedSelect";
import type { TaskProvider } from "../../lib/taskBrowserApi";
import {
  getContributionSyncSettings,
  saveContributionSyncSettings,
} from "./api";
import type { Schedule, SyncSettings } from "./report";

const schedules: Schedule[] = ["daily", "six_hours", "paused"];
const workerCounts = [1, 2, 3, 4, 5, 6, 7, 8];

export function ContributionSyncSettingsDialog({
  provider,
  close,
}: {
  provider: TaskProvider;
  close: () => void;
}) {
  const { t, i18n } = useTranslation();
  const format = new Intl.NumberFormat(i18n.language).format;
  const [value, setValue] = useState<SyncSettings>();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let disposed = false;
    void getContributionSyncSettings(provider).then(
      (settings) => {
        if (!disposed) setValue(settings);
      },
      () => {
        if (!disposed) setFailed(true);
      },
    );
    return () => {
      disposed = true;
    };
  }, [provider]);

  const save = async () => {
    if (!value) return;
    setSaving(true);
    setFailed(false);
    try {
      await saveContributionSyncSettings(provider, value);
      close();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  };
  return (
    <AppDialog
      title={t("contributions.syncSettings")}
      busy={saving}
      onClose={close}
    >
      {value && (
        <div className="grid gap-2 text-xs">
          <span id="contribution-sync-frequency" className="font-medium">
            {t("contributions.schedule")}
          </span>
          <ThemedSelect
            aria-labelledby="contribution-sync-frequency"
            aria-describedby="contribution-sync-frequency-hint"
            value={value.schedule}
            disabled={saving}
            onChange={(event) => {
              const next = schedules.find(
                (schedule) => schedule === event.target.value,
              );
              if (next) setValue({ ...value, schedule: next });
            }}
          >
            {schedules.map((schedule) => (
              <option key={schedule} value={schedule}>
                {t(`contributions.schedules.${schedule}`)}
              </option>
            ))}
          </ThemedSelect>
          <p id="contribution-sync-frequency-hint" className="text-muted">
            {t("contributions.scheduleHint")}
          </p>
          <span id="contribution-sync-concurrency" className="mt-2 font-medium">
            {t("contributions.concurrency")}
          </span>
          <ThemedSelect
            aria-labelledby="contribution-sync-concurrency"
            aria-describedby="contribution-sync-concurrency-hint"
            value={String(value.concurrency)}
            disabled={saving}
            onChange={(event) =>
              setValue({
                ...value,
                concurrency: Number(event.target.value),
              })
            }
          >
            {workerCounts.map((count) => (
              <option key={count} value={count}>
                {format(count)}
              </option>
            ))}
          </ThemedSelect>
          <p id="contribution-sync-concurrency-hint" className="text-muted">
            {t("contributions.concurrencyHint")}
          </p>
        </div>
      )}
      {!value && !failed && (
        <p role="status" className="text-xs text-muted">
          {t("common.loading")}
        </p>
      )}
      {failed && (
        <p role="alert" className="mt-2 text-xs text-warning">
          {t("common.error")}
        </p>
      )}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="app-button-secondary" onClick={close}>
          {t("common.cancel")}
        </button>
        <button
          type="button"
          className="app-button-primary"
          disabled={!value || saving}
          onClick={() => void save()}
        >
          {t("common.save")}
        </button>
      </div>
    </AppDialog>
  );
}
