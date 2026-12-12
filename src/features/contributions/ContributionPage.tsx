import { taskPlatforms } from "@app/platforms";
import {
  CalendarDays,
  ChartNoAxesCombined,
  FolderGit2,
  RefreshCw,
  Settings2,
  TriangleAlert,
  UserRound,
} from "lucide-react";
import { useContext, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";
import { AppDialog } from "../../components/AppDialog";
import { PlatformAccountsDialog } from "../../components/accounts/PlatformAccountsDialog";
import { SingleChoiceGroup } from "../../components/SingleChoiceGroup";
import { ThemedSelect } from "../../components/ThemedSelect";
import { WorkspaceToolbar } from "../../components/WorkspaceToolbar";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import type { TaskPlatform } from "../../integrations/platforms/types";
import type { TaskProvider } from "../../lib/taskBrowserApi";
import {
  ContributionCoverage,
  ContributionMetrics,
  ContributionTrend,
} from "./ContributionMetrics";
import {
  ContributionDetail,
  ContributionRows,
  type Selection,
} from "./ContributionRows";
import {
  dayMs,
  filterReport,
  requestType,
  timeZone,
  type Days,
  type Metric,
  type Report,
  type Schedule,
  type View,
} from "./report";
import { useContributionReport } from "./useContributionReport";
import "./contributions.css";

const periods: Days[] = [7, 30, 90];
const schedules: Schedule[] = ["daily", "six_hours", "paused"];

export function ContributionPage() {
  const [params, setParams] = useSearchParams();
  const selected = params.get("platform");
  const platform =
    taskPlatforms.find(({ id }) => id === selected) ?? taskPlatforms[0];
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
  report,
  view,
  onView,
}: {
  platform: string;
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
          {platform} · {t("contributions.remoteScope")}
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

function ScheduleDialog({
  current,
  close,
  save,
}: {
  current: Schedule;
  close: () => void;
  save: (value: Schedule) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [value, setValue] = useState(current);
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <AppDialog
      title={t("contributions.schedule")}
      busy={saving}
      onClose={close}
    >
      <p className="mb-3 text-xs text-muted">
        {t("contributions.scheduleHint")}
      </p>
      <ThemedSelect
        aria-label={t("contributions.schedule")}
        value={value}
        disabled={saving}
        onChange={(event) => {
          const next = schedules.find(
            (schedule) => schedule === event.target.value,
          );
          if (next) setValue(next);
        }}
      >
        {schedules.map((schedule) => (
          <option key={schedule} value={schedule}>
            {t(`contributions.schedules.${schedule}`)}
          </option>
        ))}
      </ThemedSelect>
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
          disabled={saving}
          onClick={async () => {
            setSaving(true);
            setFailed(false);
            if (await save(value)) {
              close();
              return;
            }
            setSaving(false);
            setFailed(true);
          }}
        >
          {t("common.save")}
        </button>
      </div>
    </AppDialog>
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
  const [days, setDays] = useState<Days>(30);
  const [metric, setMetric] = useState<Metric>("commits");
  const [view, setView] = useState<View>("overview");
  const [selection, setSelection] = useState<Selection>();
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const { report, busy, failed, update, refreshIdentity } =
    useContributionReport(platform.id);
  const data = useMemo(
    () => report && filterReport(report, days),
    [report, days],
  );
  const request = requestType(platform.id);
  const sidebar = useContext(SidebarVisibilityContext)?.routeSidebarContainer;
  const returnFocus = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const format = new Intl.NumberFormat(i18n.language).format;
  const names =
    report?.sources.flatMap((source) =>
      source.username ? [source.username] : [],
    ) ?? [];
  const sourceFailures =
    report?.sources.filter((source) => source.failure) ?? [];
  const detail =
    selection?.type === "author"
      ? data?.authors.find((row) => row.key === selection.key)
      : data?.repos.find((row) => row.key === selection?.key);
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
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    month: "short",
    day: "numeric",
    timeZone,
  });

  return (
    <main className="contribution-workspace flex min-h-0 min-w-0 flex-1 flex-col">
      {sidebar &&
        createPortal(
          <ContributionSidebar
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
            <button
              type="button"
              className="app-button-ghost h-7"
              aria-label={t("tasks.accounts")}
              title={t("tasks.accounts")}
              onClick={() => setAccountsOpen(true)}
            >
              <UserRound size={15} />
              {names.length > 0 && (
                <span className="max-w-28 truncate text-xs">
                  @{names[0]}
                  {names.length > 1 ? ` +${names.length - 1}` : ""}
                </span>
              )}
            </button>
            <button
              type="button"
              className="app-button-ghost h-7"
              disabled={!report || busy}
              aria-label={t("contributions.schedule")}
              title={t("contributions.schedule")}
              onClick={() => setScheduleOpen(true)}
            >
              <Settings2 size={15} />
            </button>
            <button
              type="button"
              className="app-button-ghost h-7"
              disabled={busy}
              aria-label={t("common.refresh")}
              title={t("common.refresh")}
              onClick={() => void update()}
            >
              <RefreshCw
                size={15}
                className={
                  busy ? "animate-spin motion-reduce:animate-none" : undefined
                }
              />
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
      <div className="contribution-body flex min-h-0 min-w-0 flex-1 gap-3">
        <div
          className="contribution-scroll workbench-page-scroll min-h-0 min-w-0 flex-1 space-y-3 overflow-auto"
          ref={content}
        >
          {(busy || failed) && (
            <p
              role="status"
              className={`text-xs ${failed ? "text-warning" : "text-muted"}`}
            >
              {t(failed ? "contributions.failed" : "contributions.loading", {
                platform: platform.label,
              })}
            </p>
          )}
          {sourceFailures.length > 0 && (
            <ul
              className="app-panel space-y-1 p-3 text-xs text-warning"
              aria-label={t("contributions.issues")}
            >
              {sourceFailures.map(({ host, failure }) => (
                <li key={host}>
                  {host} ·{" "}
                  {t(`contributions.failure.${failure}`, {
                    defaultValue: t("contributions.failure.other"),
                  })}
                </li>
              ))}
            </ul>
          )}
          {data && !names.length && (
            <section className="app-panel grid justify-items-start gap-2 p-4">
              <h2 className="text-sm font-semibold">
                {t("contributions.signIn", { platform: platform.label })}
              </h2>
              <p className="text-xs text-muted">
                {t("contributions.scopeHint")}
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
          {data && names.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
                <SingleChoiceGroup
                  label={t("contributions.range")}
                  value={String(days)}
                  onChange={(value) => {
                    const next = periods.find(
                      (period) => String(period) === value,
                    );
                    if (next) setDays(next);
                  }}
                  options={periods.map((period) => ({
                    value: String(period),
                    label: t("contributions.days", { count: period }),
                  }))}
                />
                <span className="flex items-center gap-1.5">
                  <CalendarDays size={13} />
                  {dateFormat.format(data.start)} –{" "}
                  {dateFormat.format(data.end - dayMs)} · UTC+8
                </span>
              </div>
              <ContributionMetrics
                data={data}
                request={request}
                format={format}
              />
              <div className="contribution-analysis">
                <ContributionTrend
                  data={data}
                  days={days}
                  metric={metric}
                  onMetric={setMetric}
                  request={request}
                  format={format}
                />
                <ContributionCoverage
                  data={data}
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
        {detail && (
          <ContributionDetail
            key={detail.key}
            row={detail}
            request={request}
            format={format}
            close={closeDetail}
          />
        )}
      </div>
      {accountsOpen && (
        <PlatformAccountsDialog
          initialProvider={platform.id}
          fixedProvider={platform.id}
          onChanged={async () => {
            refreshIdentity();
          }}
          onClose={() => setAccountsOpen(false)}
        />
      )}
      {scheduleOpen && report && (
        <ScheduleDialog
          current={report.schedule}
          close={() => setScheduleOpen(false)}
          save={(value) => update(value)}
        />
      )}
    </main>
  );
}
