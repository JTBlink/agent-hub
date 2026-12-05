import { ArrowLeft, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getErrorMessage } from "../../lib/error";
import {
  execute,
  readHistory,
  type Batch,
  type Change,
  type Mode,
} from "./api";
import { History } from "./History";

export function ApplicationExecutions({ back }: { back: () => void }) {
  const { t } = useTranslation();
  const [batches, setBatches] = useState<Batch[]>();
  const [error, setError] = useState("");
  const [requested, setRequested] = useState(false);
  const request = useRef(0);
  const active = batches?.[0]?.records.some(
    (record) => record.status === "running" || record.status === "pending",
  );
  const refresh = useCallback(async () => {
    const id = ++request.current;
    try {
      const data = await readHistory();
      if (id === request.current) {
        setBatches(data);
        setError("");
      }
    } catch (cause) {
      if (id === request.current)
        setError(getErrorMessage(cause, String(cause)));
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => {
      request.current += 1;
    };
  }, [refresh]);

  useEffect(() => {
    if (!requested && !active) return;
    const timer = window.setInterval(() => void refresh(), 1000);
    return () => window.clearInterval(timer);
  }, [active, refresh, requested]);

  async function retry(changes: Change[], mode: Mode, session: string) {
    setRequested(true);
    setError("");
    try {
      const batch = await execute(session, changes, mode);
      request.current += 1;
      setBatches((current) => [
        batch,
        ...(current ?? []).filter((item) => item.id !== batch.id),
      ]);
    } catch (cause) {
      setError(getErrorMessage(cause, String(cause)));
    } finally {
      setRequested(false);
    }
  }

  return (
    <main className="app-page mx-auto max-w-7xl p-3">
      <header className="app-page-header app-toolbar">
        <h1 className="app-page-title">{t("applications.history")}</h1>
        <button type="button" className="app-button-secondary" onClick={back}>
          <ArrowLeft size={15} aria-hidden="true" />
          {t("applications.backToManagement")}
        </button>
      </header>
      {error && (
        <div role="alert" className="app-panel app-toolbar p-2">
          <p className="break-words text-danger">{error}</p>
          <button
            type="button"
            className="app-button-secondary"
            onClick={() => void refresh()}
          >
            {t("common.retry")}
          </button>
        </div>
      )}
      {!batches && !error && (
        <p className="flex items-center gap-2 text-sm text-muted" role="status">
          <LoaderCircle
            size={16}
            className="motion-safe:animate-spin"
            aria-hidden="true"
          />
          {t("applications.loadingHistory")}
        </p>
      )}
      {batches && (
        <History
          batches={batches}
          busy={requested || active === true}
          run={retry}
        />
      )}
    </main>
  );
}
