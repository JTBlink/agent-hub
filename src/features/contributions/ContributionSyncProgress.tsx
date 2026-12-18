import {
  ChevronDown,
  CircleAlert,
  GitCommitHorizontal,
  GitPullRequest,
  GitBranch,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { RepositoryProgress } from "./api";
import {
  clock,
  countOutcomes,
  outcomeRuns,
  outcomes,
  remainingMs,
} from "./syncProgress";
import type { ContributionSync } from "./useContributionReport";

/** Rendering every finished row of a large host adds no information; the counts stay exact. */
const expandedRows = 200;
/** The folded list fits without scrolling and keeps the newest results in view. */
const latestRows = 8;

function useSyncLabel(platform: string, sync: ContributionSync) {
  const { t, i18n } = useTranslation();
  const format = new Intl.NumberFormat(i18n.language).format;
  const { progress } = sync;
  if (progress?.stage === "waiting")
    return t("contributions.progress.waiting", { platform });
  if (progress?.stage === "scanning")
    return t("contributions.progress.scanning", {
      host: progress.host,
      completed: format(progress.completed),
      total: format(progress.total),
    });
  if (progress)
    return t(`contributions.progress.${progress.stage}`, {
      host: progress.host,
    });
  return t("contributions.loading", { platform });
}

export function SyncActivity() {
  return (
    <span className="contribution-activity" aria-hidden="true">
      {Array.from({ length: 5 }, (_, column) => (
        <i key={column} style={{ animationDelay: `${column * 120}ms` }} />
      ))}
    </span>
  );
}

function ActiveRepositories({
  active,
  className,
}: {
  active: string[];
  className?: string;
}) {
  const { t } = useTranslation();
  return (
    <ul className={className}>
      {active.map((name) => (
        <li className="flex min-w-0 items-center gap-2" key={name} title={name}>
          <GitBranch
            size={13}
            className="shrink-0 text-accent"
            aria-hidden="true"
          />
          <span className="truncate">{name}</span>
        </li>
      ))}
      {active.length === 0 && (
        <li className="text-muted">{t("contributions.sync.waiting")}</li>
      )}
    </ul>
  );
}

/** Thin status line for refreshes that should not replace the report on screen. */
export function ContributionSyncStrip({
  platform,
  sync,
}: {
  platform: string;
  sync: ContributionSync;
}) {
  const { t } = useTranslation();
  const label = useSyncLabel(platform, sync);
  const { progress } = sync;
  const scan =
    progress?.stage === "scanning" && progress.total > 0 ? progress : undefined;
  const [expanded, setExpanded] = useState(false);
  return (
    <div className="grid shrink-0 gap-2 border-b border-border-subtle px-4 py-2 text-xs text-muted">
      <div className="flex items-center gap-2">
        <SyncActivity />
        <p role="status" className="min-w-0 break-words tabular-nums">
          {label}
        </p>
        {scan && (
          <button
            type="button"
            className="app-button-ghost ms-auto shrink-0 text-xs tabular-nums"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {t("contributions.sync.reading")} {scan.active.length}
            <ChevronDown
              size={13}
              aria-hidden="true"
              className={expanded ? "rotate-180" : undefined}
            />
          </button>
        )}
      </div>
      <div
        className="contribution-sync-tape contribution-sync-compact"
        data-indeterminate={!scan || undefined}
        role="progressbar"
        aria-label={t("contributions.syncStatus")}
        aria-valuemin={0}
        aria-valuemax={scan?.total}
        aria-valuenow={scan?.completed}
        aria-valuetext={label}
      >
        {scan ? (
          <>
            <i className="bg-accent" style={{ flexGrow: scan.completed }} />
            <i style={{ flexGrow: scan.total - scan.completed }} />
          </>
        ) : (
          <i data-outcome="active" />
        )}
      </div>
      {scan && expanded && (
        <ActiveRepositories
          active={scan.active}
          className="contribution-reading text-secondary"
        />
      )}
    </div>
  );
}

function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}

/** Full-page sync view: which host, which repositories are being read, and what each one returned. */
export function ContributionSyncStage({
  scope,
  platform,
  request,
  sync,
}: {
  scope: string;
  platform: string;
  request: string;
  sync: ContributionSync;
}) {
  const { t, i18n } = useTranslation();
  const format = new Intl.NumberFormat(i18n.language).format;
  const label = useSyncLabel(platform, sync);
  const now = useNow();
  const { progress, finished } = sync;
  const scanning = progress?.stage === "scanning" ? progress : undefined;
  const host = progress && "host" in progress ? progress.host : undefined;
  const active = scanning?.active ?? [];
  const total = scanning?.total ?? 0;
  const completed = scanning?.completed ?? 0;
  const counts = countOutcomes(finished);
  const remaining = remainingMs(sync, now);

  return (
    <section
      className="contribution-sync-stage"
      aria-label={t("contributions.syncStatus")}
    >
      <header className="contribution-sync-head">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-primary">
            <SyncActivity />
            {t("contributions.sync.title", { platform })}
          </h2>
          <p className="truncate text-xs text-muted" title={host}>
            {host ?? scope}
          </p>
        </div>
        <p className="shrink-0 text-end text-xs text-muted tabular-nums">
          {t("contributions.sync.elapsed", {
            time: clock(now - sync.startedAt),
          })}
          {remaining !== undefined && (
            <span className="block">
              {remaining < 60_000
                ? t("contributions.sync.underMinute")
                : t("contributions.sync.minutes", {
                    count: Math.ceil(remaining / 60_000),
                  })}
            </span>
          )}
        </p>
      </header>

      <p
        className="contribution-sync-count"
        aria-hidden={scanning ? true : undefined}
      >
        {scanning ? (
          <>
            <strong>{format(completed)}</strong>
            <span>
              {"/ "}
              {t("contributions.sync.repositories", {
                count: total,
                total: format(total),
              })}
            </span>
          </>
        ) : (
          <span>{label}</span>
        )}
      </p>
      <p role="status" className="sr-only">
        {label}
      </p>

      {scanning ? (
        <div
          className="contribution-sync-tape"
          role="progressbar"
          aria-label={t("contributions.syncStatus")}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={completed}
          aria-valuetext={label}
        >
          {outcomeRuns(finished).map(({ outcome, count }, index) => (
            <i key={index} data-outcome={outcome} style={{ flexGrow: count }} />
          ))}
          {active.length > 0 && (
            <i data-outcome="active" style={{ flexGrow: active.length }} />
          )}
          <i
            data-outcome="pending"
            style={{ flexGrow: Math.max(0, total - completed - active.length) }}
          />
        </div>
      ) : (
        <div className="contribution-sync-tape" data-indeterminate aria-hidden>
          <i data-outcome="active" />
        </div>
      )}

      {scanning && (
        <ul className="contribution-sync-legend">
          {outcomes.map((outcome) => (
            <li key={outcome}>
              <i data-outcome={outcome} aria-hidden="true" />
              {t(`contributions.sync.outcome.${outcome}`)}
              <strong className="tabular-nums">
                {format(counts[outcome])}
              </strong>
            </li>
          ))}
        </ul>
      )}

      {scanning && (
        <div className="contribution-sync-lists">
          <section aria-labelledby="contribution-sync-active">
            <h3 id="contribution-sync-active">
              {t("contributions.sync.reading")}
              <span className="tabular-nums">{format(active.length)}</span>
            </h3>
            <ActiveRepositories active={active} />
          </section>
          <FinishedList finished={finished} request={request} />
        </div>
      )}
    </section>
  );
}

/** Newest results first; older ones unfold into the page instead of an inner scroll box. */
function FinishedList({
  finished,
  request,
}: {
  finished: RepositoryProgress[];
  request: string;
}) {
  const { t, i18n } = useTranslation();
  const format = new Intl.NumberFormat(i18n.language).format;
  const [expanded, setExpanded] = useState(false);
  const shown = Math.min(finished.length, expanded ? expandedRows : latestRows);
  const hidden = Math.min(finished.length, expandedRows) - latestRows;
  const recent = finished.slice(finished.length - shown).reverse();
  return (
    <section aria-labelledby="contribution-sync-finished">
      <div className="contribution-sync-list-head">
        <h3 id="contribution-sync-finished">
          {t("contributions.sync.finished")}
          <span className="tabular-nums">{format(finished.length)}</span>
        </h3>
        {hidden > 0 && (
          <button
            type="button"
            className="app-button-ghost px-2 py-0.5 text-xs"
            aria-expanded={expanded}
            aria-controls="contribution-sync-finished-list"
            onClick={() => setExpanded(!expanded)}
          >
            {expanded
              ? t("contributions.sync.showLatest")
              : t("contributions.sync.showAll", {
                  count: hidden,
                  hidden: format(hidden),
                })}
          </button>
        )}
      </div>
      <ul id="contribution-sync-finished-list">
        {recent.map((entry) => (
          <FinishedRow
            key={entry.name}
            entry={entry}
            request={request}
            format={format}
          />
        ))}
        {finished.length === 0 && (
          <li className="text-muted">{t("contributions.sync.none")}</li>
        )}
      </ul>
    </section>
  );
}

function FinishedRow({
  entry,
  request,
  format,
}: {
  entry: RepositoryProgress;
  request: string;
  format: (value: number) => string;
}) {
  const { t } = useTranslation();
  const status = t(`contributions.sync.outcome.${entry.outcome}`);
  let detail;
  if (entry.outcome === "failed") {
    detail = (
      <span className="flex min-w-0 items-center gap-1 text-danger">
        <CircleAlert size={12} className="shrink-0" aria-hidden="true" />
        <span className="truncate">
          {t(`contributions.failure.${entry.failure}`, {
            defaultValue: t("contributions.failure.other"),
          })}
        </span>
      </span>
    );
  } else if (entry.outcome === "idle") {
    detail = <span className="text-muted">{status}</span>;
  } else {
    detail = (
      <span className="flex items-center gap-2.5 tabular-nums text-secondary">
        {entry.outcome === "unchanged" && (
          <span className="text-muted">{status}</span>
        )}
        <span
          className="flex items-center gap-1"
          title={t("contributions.commits")}
        >
          <GitCommitHorizontal size={13} aria-hidden="true" />
          {entry.commits === null ? "—" : format(entry.commits)}
          <span className="sr-only">{t("contributions.commits")}</span>
        </span>
        <span className="flex items-center gap-1" title={request}>
          <GitPullRequest size={12} aria-hidden="true" />
          {entry.requests === null ? "—" : format(entry.requests)}
          <span className="sr-only">{request}</span>
        </span>
      </span>
    );
  }
  return (
    <li title={`${entry.name} · ${status}`}>
      <i
        className="contribution-sync-dot"
        data-outcome={entry.outcome}
        aria-hidden="true"
      />
      <span className="min-w-0 flex-1 truncate">{entry.name}</span>
      {detail}
    </li>
  );
}
