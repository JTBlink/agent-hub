import { useCallback, useEffect, useRef, useState } from "react";
import { Plug, RefreshCw, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { getErrorMessage } from "../../lib/error";
import { cn } from "../../utils";
import {
  addressScope,
  endpointLabel,
  listLocalPorts,
  stopPortProcess,
  type LocalPort,
} from "./portsApi";

export default function PortManagementPage() {
  const { t } = useTranslation();
  const [ports, setPorts] = useState<LocalPort[]>([]);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<unknown>();
  const [target, setTarget] = useState<LocalPort>();
  const [stopError, setStopError] = useState("");
  const generation = useRef({ request: 0 });

  const refresh = useCallback(async () => {
    const request = ++generation.current.request;
    setLoading(true);
    setError(undefined);
    try {
      const rows = await listLocalPorts();
      if (request === generation.current.request) setPorts(rows);
    } catch (reason) {
      if (request === generation.current.request) setError(reason);
    } finally {
      if (request === generation.current.request) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const lifetime = generation.current;
    void refresh();
    return () => {
      lifetime.request++;
    };
  }, [refresh]);

  const search = query.trim().toLowerCase();
  const rows = ports.filter((row) =>
    [
      endpointLabel(row),
      row.protocol,
      row.process,
      String(row.pid),
      t(`ports.${addressScope(row.address)}`),
    ].some((value) => value.toLowerCase().includes(search)),
  );
  const targetPorts = target
    ? ports.filter(
        (row) => row.pid === target.pid && row.started === target.started,
      )
    : [];
  const processName = (row: LocalPort) =>
    row.process || t("ports.unknownProcess");

  return (
    <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col gap-4">
      <header className="workbench-document-header shrink-0">
        <h1 className="app-page-title flex items-center gap-2">
          <Plug size={16} className="text-accent" aria-hidden />
          {t("ports.title")}
        </h1>
        <p className="app-page-subtitle">{t("ports.subtitle")}</p>
      </header>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="relative flex min-w-0 items-center">
          <Search
            size={14}
            className="pointer-events-none absolute left-3 text-muted"
            aria-hidden
          />
          <span className="sr-only">{t("ports.search")}</span>
          <input
            className="app-input w-72 max-w-full pl-9"
            placeholder={t("ports.search")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="flex items-center gap-3">
          <span className="text-xs text-muted" aria-live="polite">
            {t("ports.count", { shown: rows.length, total: ports.length })}
          </span>
          <button
            type="button"
            className="app-button-ghost"
            disabled={loading}
            onClick={() => void refresh()}
          >
            <RefreshCw
              size={14}
              className={cn(loading && "motion-safe:animate-spin")}
              aria-hidden
            />
            {t("ports.refresh")}
          </button>
        </div>
      </div>
      {!!error && (
        <p role="alert" className="text-sm text-danger">
          {getErrorMessage(error, t("common.error"))}
        </p>
      )}
      <div className="app-panel min-h-0 overflow-auto" aria-busy={loading}>
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{t("ports.title")}</caption>
          <thead className="sticky top-0 bg-surface text-xs text-muted">
            <tr>
              {[
                "endpoint",
                "protocol",
                "process",
                "connections",
                "actions",
              ].map((column) => (
                <th
                  className="px-3 py-2.5 font-medium"
                  scope="col"
                  key={column}
                >
                  {t(`ports.${column}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                className="border-t border-border-subtle hover:bg-surface-hover"
                key={`${row.pid}:${row.protocol}:${endpointLabel(row)}`}
              >
                <td className="px-3 py-2">
                  <span className="block break-all font-mono text-primary">
                    {endpointLabel(row)}
                  </span>
                  <span
                    className={cn(
                      "text-xs",
                      addressScope(row.address) === "allInterfaces"
                        ? "text-warning"
                        : "text-muted",
                    )}
                  >
                    {t(`ports.${addressScope(row.address)}`)}
                  </span>
                </td>
                <td className="px-3 py-2 text-xs uppercase text-muted">
                  {row.protocol}
                </td>
                <td className="px-3 py-2">
                  <span className="break-all text-primary">
                    {processName(row)}
                  </span>
                  <span className="ml-2 font-mono text-xs text-muted">
                    {row.pid}
                  </span>
                </td>
                <td className="px-3 py-2 font-mono tabular-nums">
                  {row.connections ?? "—"}
                </td>
                <td className="px-3 py-2">
                  <button
                    className="app-button-ghost whitespace-nowrap text-danger"
                    type="button"
                    disabled={!row.can_stop || loading || !!error}
                    title={t(row.can_stop ? "ports.stop" : "ports.protected")}
                    aria-label={t("ports.stopEndpoint", {
                      endpoint: endpointLabel(row),
                    })}
                    onClick={() => {
                      setStopError("");
                      setTarget(row);
                    }}
                  >
                    {t("ports.stop")}
                  </button>
                </td>
              </tr>
            ))}
            {!rows.length && (
              <tr>
                <td
                  colSpan={5}
                  className="px-3 py-9 text-center text-sm text-muted"
                >
                  {t(
                    loading
                      ? "common.loading"
                      : error
                        ? "ports.unavailable"
                        : search
                          ? "ports.noMatches"
                          : "ports.empty",
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {target && (
        <ConfirmDialog
          open
          title={t("ports.stop")}
          message={t("ports.confirm", {
            process: processName(target),
            pid: target.pid,
          })}
          details={targetPorts.map(
            (row) => `${row.protocol.toUpperCase()} ${endpointLabel(row)}`,
          )}
          confirmLabel={t("ports.stop")}
          onClose={() => setTarget(undefined)}
          onConfirm={async () => {
            try {
              await stopPortProcess(target);
              toast.success(t("ports.stopRequested"));
              void refresh();
            } catch (reason) {
              setStopError(getErrorMessage(reason, t("common.error")));
              void refresh();
              return false;
            }
          }}
        >
          {stopError && (
            <p role="alert" className="text-sm text-danger">
              {stopError}
            </p>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
