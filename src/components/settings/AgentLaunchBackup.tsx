import { Cloud } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import * as api from "../../lib/tauri";
import { getErrorMessage } from "../../lib/error";

/** Displays the existing Git service's actual state; owns no backup implementation. */
export function AgentLaunchBackup({
  revision,
  commitMessage,
  onSynced,
  active = true,
}: {
  revision?: string;
  commitMessage?: string;
  onSynced: () => Promise<void>;
  /** Hidden panels skip the status read: it holds the shared repository lock for seconds. */
  active?: boolean;
}) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<api.GitBackupStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [autoError, setAutoError] = useState("");
  const [generation, setGeneration] = useState(0);
  const statusRequest = useRef<Promise<void> | null>(null);
  // Re-showing the panel reuses the last read; only new revisions read again.
  const readKey = useRef<string | null>(null);
  useEffect(() => {
    const key = `${revision ?? ""}:${generation}`;
    if (!active || readKey.current === key) return;
    let current = true;
    const timer = window.setTimeout(async () => {
      // Full backup status projects user configuration under the repository
      // lock. Coalesce revision changes and keep at most one read in flight.
      await statusRequest.current;
      if (!current) return;
      const request = Promise.all([
        api.gitBackupStatus(),
        api.getSettings("backup_last_auto_error").catch(() => null),
      ])
        .then(([next, lastError]) => {
          if (current) {
            readKey.current = key;
            setStatus(next);
            setAutoError(lastError?.trim() ?? "");
            setReadError("");
          }
        })
        .catch((e) => {
          if (current) setReadError(getErrorMessage(e, String(e)));
        });
      statusRequest.current = request;
      await request;
      if (statusRequest.current === request) statusRequest.current = null;
    }, 600);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [revision, generation, active]);
  useEffect(() => {
    let subscribed = true;
    const unsubscribe = listen<{ error?: string | null }>(
      "backup-auto-completed",
      (event) => {
        if (subscribed) {
          setAutoError(event.payload?.error ?? "");
          setGeneration((n) => n + 1);
          void onSynced();
        }
      },
    );
    return () => {
      subscribed = false;
      void unsubscribe.then((stop) => stop()).catch(() => {});
    };
  }, [onSynced]);
  const sync = async () => {
    setBusy(true);
    setError("");
    try {
      await api.gitBackupSync(commitMessage ?? t("agentLaunch.syncCommit"));
      setAutoError("");
      setGeneration((n) => n + 1);
      await onSynced();
    } catch (e) {
      setError(getErrorMessage(e, String(e)));
    } finally {
      setBusy(false);
    }
  };
  const conflict = status?.changes.some(
    (change) => change.kind === "conflicted",
  );
  const pending =
    status?.upstream_health !== "healthy" ||
    status?.has_changes ||
    (status?.ahead ?? 0) > 0 ||
    (status?.behind ?? 0) > 0;
  const failure = error || readError || autoError;
  const label = busy
    ? "syncing"
    : conflict
      ? "conflict"
      : failure
        ? "failed"
        : !status?.remote_url
          ? "local"
          : pending
            ? "pending"
            : "synced";
  return (
    <div className="mb-3 flex min-w-0 flex-wrap items-center gap-3 rounded-lg border border-border bg-bg-secondary px-3 py-2 text-sm">
      <Cloud className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />
      <Link
        to="/backup"
        className="min-w-0 flex-1 truncate text-secondary hover:text-accent"
        title={`${t("agentLaunch.backup.details")}: ${t(`agentLaunch.backup.${label}`)}`}
        role="status"
      >
        {t(`agentLaunch.backup.${label}`)}
      </Link>
      <Link className="shrink-0 text-accent" to="/settings#backup">
        {t("agentLaunch.backup.settings")}
      </Link>
      <button
        type="button"
        className="app-button-secondary shrink-0 text-xs"
        disabled={busy || !status?.remote_url || !!conflict}
        onClick={() => void sync()}
      >
        {t("agentLaunch.backup.sync")}
      </button>
      {failure && (
        <span
          role="alert"
          className="max-w-48 truncate text-danger"
          title={failure}
        >
          {failure}
        </span>
      )}
    </div>
  );
}
