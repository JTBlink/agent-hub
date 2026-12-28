import { taskPlatforms } from "@app/platforms";
import {
  ChartNoAxesCombined,
  FolderGit2,
  RefreshCw,
  Settings2,
  TriangleAlert,
} from "lucide-react";
import { getContributionSyncSettings } from "./api";
import { useEffect, useContext, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { ContributionFailure, ReportNotes } from "./ContributionSyncNotes";
import { useSearchParams } from "react-router-dom";
import { PlatformAccountButton } from "../../components/accounts/PlatformAccountButton";
import { PlatformAccountsDialog } from "../../components/accounts/PlatformAccountsDialog";
import { PlatformAccountsProvider } from "../../components/accounts/PlatformAccountsProvider";
import { SingleChoiceGroup } from "../../components/SingleChoiceGroup";
import { WorkspaceToolbar } from "../../components/WorkspaceToolbar";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import { useAgentPageContext } from "../../hooks/useAgentSidebar";
import type { TaskPlatform } from "../../integrations/platforms/types";
import type { TaskProvider } from "../../lib/taskBrowserApi";
import {
  ContributionCoverage,
  ContributionMetrics,
} from "./ContributionMetrics";
import { ContributionTrend } from "./ContributionTrend";
import {
  ContributionDetail,
  ContributionRows,
  type Selection,
} from "./ContributionRows";
import {
  ContributionSyncStage,
  ContributionSyncStrip,
  SyncActivity,
} from "./ContributionSyncProgress";
import { ContributionSyncSettingsDialog } from "./ContributionSyncSettingsDialog";
import {
  contributionContext,
  contributionNumber,
  requestType,
  type Metric,
  type Schedule,
  type Report,
  type View,
} from "./report";
import { ScanRepositoryPicker } from "./ScanRepositoryPicker";
import { ContributionFilters } from "./ContributionFilters";
import { emptyFilters, useContributionFilters } from "./useContributionFilters";
import {
  scopeFormatter,
  previousResultLabel,
  contributionRangeLabel,
  contributionSummaryFields,
} from "./metrics";
import { useContributionReport } from "./useContributionReport";
import { useContributionPeriod } from "./useContributionPeriod";
import { ContributionPeriod } from "./ContributionPeriod";
import "./contributions.css";

/** GitLab is the primary contribution source; GitHub stays one click away. */
const defaultPlatform: TaskProvider = "gitlab";

export function ContributionPage() {
  const [params, setParams] = useSearchParams();
  const selected = params.get("platform");
  const platform =
    taskPlatforms.find(({ id }) => id === selected) ??
    taskPlatforms.find(({ id }) => id === defaultPlatform) ??
    taskPlatforms[0];
  if (!platform) return null;
  return (
    <ContributionWorkspace
      key={platform.id}
      platform={platform}
      onPlatform={(provider) => setParams({ platform: provider })}
    />
  );
}

function ContributionSidebar({
  platform,
  scope,
  report,
  view,
  onView,
}: {
  platform: string;
  scope: string;
  report?: Report;
  view: View;
  onView: (view: View) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
      <SingleChoiceGroup
        vertical
        label={t("contributions.title")}
        value={view}
        onChange={onView}
        options={[
          {
            value: "overview",
            label: t("contributions.overview"),
            icon: <ChartNoAxesCombined size={15} />,
          },
          {
            value: "repositories",
            label: t("contributions.repositories"),
            icon: <FolderGit2 size={15} />,
          },
          {
            value: "issues",
            label: t("contributions.issues"),
            icon: <TriangleAlert size={15} />,
          },
        ]}
      />
      <div className="app-sidebar-footer">
        <strong className="block text-xs text-secondary">
          {platform} · {scope}
        </strong>
        {report?.sources
          .filter((source) => source.username)
          .map((source) => (
            <div
              key={source.host}
              className="mt-1 truncate"
              title={`${source.host} · @${source.username}`}
            >
              {source.host} · @{source.username}
            </div>
          ))}
      </div>
    </div>
  );
}

function ContributionWorkspace({
  platform,
  onPlatform,
}: {
  platform: TaskPlatform;
  onPlatform: (provider: TaskProvider) => void;
}) {
  const { t, i18n } = useTranslation();
  const [metric, setMetric] = useState<Metric>("lines");
  const [view, setView] = useState<View>("overview");
  const [selection, setSelection] = useState<Selection>();
  // Bumped by the refresh button so it re-checks CLI identities like the task panel.
  const [accountRefresh, setAccountRefresh] = useState(0);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [schedule, setSchedule] = useState<Schedule>();
  useEffect(() => {
    if (scheduleOpen) return;
    let active = true;
    void getContributionSyncSettings(platform.id).then(
      (settings) => {
        if (active) setSchedule(settings?.schedule);
      },
      () => {
        if (active) setSchedule(undefined);
      },
    );
    return () => {
      active = false;
    };
  }, [platform.id, scheduleOpen]);
  const {
    report,
    syncedAt,
    scope: repositoryScope,
    busy,
    opening,
    failed,
    sync,
    refresh,
    refreshIdentity,
  } = useContributionReport(platform.id);
  const { bounds, period, pending, expired, selectPeriod } =
    useContributionPeriod(report, busy, refresh);
  const { options, filters, data, setFilters } = useContributionFilters(
    report,
    period,
    sync?.inventories,
  );
  // Only replace the dashboard when there is no matching report to display.
  const staged = sync !== undefined && !data;
  const previousResult = previousResultLabel(
    t,
    i18n.language,
    data ? syncedAt : undefined,
    !!sync,
  );
  const request = requestType(platform.id);
  const sidebar = useContext(SidebarVisibilityContext)?.routeSidebarContainer;
  const returnFocus = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const format = contributionNumber(i18n.language);
  const exact = new Intl.NumberFormat(i18n.language).format;
  const scopeLabel = scopeFormatter(t, platform.id, repositoryScope);
  const scope = scopeLabel(format);
  const coverageLabel = (display: (n: number) => string, target = data) =>
    target && target.totals.incomplete > 0
      ? t("contributions.incompleteCode", {
          value: display(target.totals.incomplete),
        })
      : undefined;
  const diffCoverage = coverageLabel(format);
  // Identities the last sync actually scanned; the account entry shows current CLI logins.
  const names =
    report?.sources.flatMap((source) =>
      source.username ? [source.username] : [],
    ) ?? [];
  const selectedHosts = new Set(
    filters.repositories.map((key) => options.targets.get(key)?.host),
  );
  const sourceFailures =
    report?.sources.filter(
      ({ failure, host }) =>
        failure && (!selectedHosts.size || selectedHosts.has(host)),
    ) ?? [];
  const detail =
    selection?.type === "author"
      ? data?.authors.find((row) => row.key === selection.key)
      : data?.repos.find((row) => row.key === selection?.key);
  useAgentPageContext(() => {
    const { data: visible, filters: scopeFilters } = contributionContext(
      !staged && names.length ? data : undefined,
      filters,
      detail,
    );
    const platformName = { platform: platform.label };
    const status = busy
      ? t("contributions.sync.title", platformName)
      : failed
        ? t("contributions.failed", platformName)
        : !data
          ? t("contributions.noSnapshot")
          : !names.length
            ? t("contributions.signIn", platformName)
            : undefined;
    return {
      id: "contributions",
      title: t("contributions.title"),
      fields: [
        { label: t("contributions.platform"), value: platform.label },
        { label: t("contributions.repositoryScope"), value: scopeLabel(exact) },
        { label: t("agentSidebar.view"), value: t(`contributions.${view}`) },
        {
          label: t("contributions.syncStatus"),
          value:
            visible && previousResult
              ? [status, previousResult].filter(Boolean).join(" · ")
              : status,
        },
        {
          label: t("contributions.range"),
          value: visible && contributionRangeLabel(t, period, report?.anchor),
        },
        {
          label: t("contributions.trend"),
          value:
            visible &&
            t(
              metric === "lines"
                ? "contributions.changed"
                : "contributions.codeCommits",
            ),
        },
        {
          label: t("contributions.author"),
          value:
            visible &&
            (scopeFilters.authors.length
              ? scopeFilters.authors
                  .map((key) => options.authors.get(key) ?? key)
                  .join(", ")
              : t("contributions.allAuthors")),
        },
        {
          label: t("contributions.repository"),
          value:
            (visible &&
              scopeFilters.repositories
                .map((key) => options.repositories.get(key))
                .join(", ")) ||
            undefined,
        },
        ...(visible
          ? contributionSummaryFields(visible, {
              t,
              request,
              exact,
              diffCoverage: coverageLabel(exact, visible),
              failedHosts: sourceFailures.length,
            })
          : []),
        {
          label: t("agentSidebar.item"),
          value:
            visible &&
            detail &&
            ("author" in detail ? detail.author.name : detail.name),
        },
      ],
    };
  });
  const onView = (next: View, scroll = false) => {
    setSelection(undefined);
    setView(next);
    if (!scroll) return;
    requestAnimationFrame(() => {
      if (next === "overview") content.current?.scrollTo({ top: 0 });
      else {
        const title = document.getElementById("contribution-rows-heading");
        title?.focus({ preventScroll: true });
        title?.scrollIntoView({ block: "nearest" });
      }
    });
  };
  const closeDetail = () => {
    setSelection(undefined);
    requestAnimationFrame(() =>
      returnFocus.current?.focus({ preventScroll: true }),
    );
  };
  return (
    // Same account entry and dialog as the task panel, sharing one identity snapshot.
    <PlatformAccountsProvider refreshKey={accountRefresh}>
      <main className="contribution-workspace flex min-h-0 min-w-0 flex-1 flex-col">
        {sidebar &&
          createPortal(
            <ContributionSidebar
              scope={scope}
              platform={platform.label}
              report={report}
              view={view}
              onView={(next) => onView(next, true)}
            />,
            sidebar,
          )}
        <WorkspaceToolbar
          compact
          className="min-h-8 flex-wrap"
          actions={
            <>
              <PlatformAccountButton
                provider={platform.id}
                refreshKey={accountRefresh}
                compact
                onClick={() => setAccountsOpen(true)}
              />
              <button
                type="button"
                className="app-button-ghost h-7"
                aria-label={t("contributions.syncSettings")}
                title={t("contributions.syncSettings")}
                onClick={() => setScheduleOpen(true)}
              >
                <Settings2 size={15} />
                {schedule && (
                  <span>
                    {t("contributions.schedule")} ·{" "}
                    {t(`contributions.schedules.${schedule}`)}
                  </span>
                )}
              </button>
              <button
                type="button"
                className="app-button-ghost h-7"
                disabled={busy}
                aria-label={t("contributions.syncNow")}
                title={t("contributions.syncNow")}
                onClick={() => {
                  setAccountRefresh((value) => value + 1);
                  refresh();
                }}
              >
                <RefreshCw
                  size={15}
                  className={
                    busy ? "animate-spin motion-reduce:animate-none" : undefined
                  }
                />
                {t("contributions.syncNow")}
              </button>
            </>
          }
        >
          <h1 className="text-sm font-semibold">{t("contributions.title")}</h1>
          {taskPlatforms.length > 1 ? (
            <SingleChoiceGroup
              label={t("contributions.platform")}
              value={platform.id}
              onChange={onPlatform}
              options={taskPlatforms.map(({ id, label, icon: Icon }) => ({
                value: id,
                label,
                icon: <Icon className="size-3.5" />,
              }))}
            />
          ) : (
            <span className="text-xs text-secondary">{platform.label}</span>
          )}
        </WorkspaceToolbar>
        {!sync && previousResult && (
          <p className="pb-2 text-xs text-muted">{previousResult}</p>
        )}
        {!opening && !sync && !report && !failed && (
          <p className="text-sm text-muted">{t("contributions.noSnapshot")}</p>
        )}
        {(busy ||
          (platform.id === "gitlab" && failed) ||
          repositoryScope !== "member" ||
          (data && names.length > 0)) && (
          <div className="shrink-0 space-y-2 pb-2">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
              <ContributionPeriod
                bounds={bounds}
                value={period}
                pending={pending}
                onChange={selectPeriod}
              />
              {platform.id === "gitlab" && (
                <ScanRepositoryPicker
                  scope={repositoryScope}
                  label={scope}
                  disabled={opening}
                  onApply={async (next) => {
                    if (!(await refresh(next))) return false;
                    setSelection(undefined);
                    setFilters(emptyFilters);
                    return true;
                  }}
                />
              )}
            </div>
            {expired && (
              <p role="status" className="text-xs text-muted">
                {t("contributions.periodExpired")}
              </p>
            )}
            {pending && (
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <span role="status">
                  {t(
                    busy
                      ? "contributions.periodSyncing"
                      : "contributions.periodSyncPending",
                  )}
                </span>
                {!busy && (
                  <button
                    type="button"
                    className="app-button-ghost"
                    onClick={() => void refresh()}
                  >
                    {t("common.retry")}
                  </button>
                )}
              </div>
            )}
            <ContributionFilters
              options={options}
              filters={filters}
              onChange={(next) => {
                setSelection(undefined);
                setFilters(next);
              }}
            />
            {busy && !options.repositories.size && (
              <p className="text-xs text-muted">
                {t("contributions.filtersPending")}
              </p>
            )}
          </div>
        )}
        {sync && !staged && (
          <ContributionSyncStrip platform={platform.label} sync={sync} />
        )}
        <div className="contribution-body flex min-h-0 min-w-0 flex-1 gap-3">
          <div
            aria-busy={busy}
            className="contribution-scroll workbench-page-scroll min-h-0 min-w-0 flex-1 space-y-3 overflow-auto"
            ref={content}
          >
            {opening && !sync && (
              <div className="contribution-sync-frame">
                <p
                  role="status"
                  className="flex items-center gap-2 text-sm text-secondary"
                >
                  <SyncActivity />
                  {t("contributions.loading", { platform: platform.label })}
                </p>
              </div>
            )}
            {sync && staged && (
              <div className="contribution-sync-frame">
                <ContributionSyncStage
                  scope={scope}
                  platform={platform.label}
                  request={request}
                  sync={sync}
                />
              </div>
            )}
            {failed && (
              <p role="status" className="text-xs text-warning">
                {t("contributions.failed", {
                  platform: platform.label,
                })}
              </p>
            )}
            {!staged && sourceFailures.length > 0 && (
              <ul
                className="app-panel space-y-1 p-3 text-xs text-warning"
                aria-label={t("contributions.issues")}
              >
                {sourceFailures.map(({ host, failure }) => (
                  <li key={host}>
                    {host} · <ContributionFailure failure={failure} />
                  </li>
                ))}
              </ul>
            )}
            {!staged && data && !names.length && (
              <section className="app-panel grid justify-items-start gap-2 p-4">
                <h2 className="text-sm font-semibold">
                  {t("contributions.signIn", { platform: platform.label })}
                </h2>
                <p className="text-xs text-muted">
                  {t(
                    platform.id === "gitlab" && repositoryScope === "member"
                      ? "contributions.memberScopeHint"
                      : "contributions.scopeHint",
                  )}
                </p>
                <button
                  type="button"
                  className="app-button-primary"
                  onClick={() => setAccountsOpen(true)}
                >
                  {t("tasks.accounts")}
                </button>
              </section>
            )}
            {!staged && data && names.length > 0 && (
              <>
                <ReportNotes
                  previousResult={sync ? previousResult : undefined}
                  diffCoverage={diffCoverage}
                />
                <ContributionMetrics
                  data={data}
                  request={request}
                  format={format}
                />
                <div className="contribution-analysis">
                  <ContributionTrend
                    data={data}
                    metric={metric}
                    onMetric={setMetric}
                    format={format}
                  />
                  <ContributionCoverage
                    scope={scope}
                    data={data}
                    format={format}
                    onOpen={(issues) =>
                      onView(issues ? "issues" : "repositories", true)
                    }
                  />
                </div>
                <ContributionRows
                  key={view}
                  data={data}
                  view={view}
                  onView={onView}
                  request={request}
                  format={format}
                  select={(next, trigger) => {
                    returnFocus.current = trigger;
                    setSelection(next);
                  }}
                />
              </>
            )}
          </div>
          {detail && !staged && (
            <ContributionDetail
              key={detail.key}
              row={detail}
              request={request}
              requestsReadable={
                "author" in detail
                  ? (data?.requestCoverage.hosts.has(detail.host) ?? false)
                  : detail.requestsReadable
              }
              format={format}
              close={closeDetail}
            />
          )}
        </div>
        {accountsOpen && (
          <PlatformAccountsDialog
            initialProvider={platform.id}
            onChanged={async () => {
              setFilters(emptyFilters);
              setSelection(undefined);
              refreshIdentity();
            }}
            onClose={() => setAccountsOpen(false)}
          />
        )}
        {scheduleOpen && (
          <ContributionSyncSettingsDialog
            provider={platform.id}
            close={() => setScheduleOpen(false)}
          />
        )}
      </main>
    </PlatformAccountsProvider>
  );
}
