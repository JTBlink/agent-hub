import { useAgentPageContext } from "../../hooks/useAgentSidebar";
import { useCallback, useEffect, useRef, useState } from "react";
import { Plug, RefreshCw, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { getErrorMessage } from "../../lib/error";
import { cn } from "../../utils";
import { PortList } from "./PortList";
import type { PortSort } from "./portGroups";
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
  const [sort, setSort] = useState<PortSort>("endpoint");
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
      row.application,
      row.directory,
      row.executable,
      String(row.pid),
      t(`ports.${addressScope(row.address)}`),
    ].some((value) => value?.toLowerCase().includes(search)),
  );
  useAgentPageContext(() => ({
    id: "local-ports",
    title: t("ports.title"),
    fields: [
      {
        label: t("agentSidebar.visibleItems"),
        value: !loading && !error ? rows.length : undefined,
      },
    ],
    // Only the visible port summary is attached. Process arguments and addresses stay in this page.
  }));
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
      <PortList
        ports={rows}
        sort={sort}
        setSort={setSort}
        loading={loading}
        error={!!error}
        searching={!!search}
        onStop={(row) => {
          setStopError("");
          setTarget(row);
        }}
      />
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
