import { useTranslation } from "react-i18next";
import { ProcessTable } from "./ProcessTable";
import type { useProcessRows } from "./useProcessRows";
import type { useProcessSample } from "./useProcessSample";

export function FleetProcesses({
  readings,
  table,
}: {
  readings: ReturnType<typeof useProcessSample>;
  table: ReturnType<typeof useProcessRows>;
}) {
  const { t, i18n } = useTranslation();
  const { sample, error, online, busy, retry } = readings;
  if (!online) {
    return (
      <p className="p-2 text-sm text-muted">
        {t(
          "fleetMonitor.processOffline",
          "Process details require an online machine.",
        )}
      </p>
    );
  }
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-1 text-xs text-muted">
        <span>{t("fleetMonitor.processScope")}</span>
        {sample && (
          <time
            className="tabular-nums"
            dateTime={new Date(sample.at).toISOString()}
          >
            {t("fleetMonitor.processUpdate", {
              time: new Date(sample.at).toLocaleTimeString(i18n.language),
            })}
          </time>
        )}
      </div>
      {error && (
        <div className="flex items-center justify-between gap-2">
          <span role="status" className="break-words text-sm text-warning">
            {error}
          </span>
          <button
            type="button"
            className="app-button-ghost shrink-0"
            disabled={busy}
            onClick={retry}
          >
            {t("common.retry")}
          </button>
        </div>
      )}
      {sample ? (
        <ProcessTable table={table} empty={!sample.rows.length} />
      ) : (
        !error && (
          <p className="p-2 text-sm text-muted" role="status">
            {t("common.loading")}
          </p>
        )
      )}
    </>
  );
}
