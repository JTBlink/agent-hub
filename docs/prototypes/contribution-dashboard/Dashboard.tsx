import {
  CalendarDays,
  Layers,
  RefreshCw,
  Settings2,
  UserRound,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { ThemedSelect } from "../../../src/components/ThemedSelect";
import { WorkspaceToolbar } from "../../../src/components/WorkspaceToolbar";
import { ContributionSidebar } from "./ContributionSidebar";
import { ContributionTable, type Detail, type View } from "./ContributionTable";
import {
  AccountsDialog,
  ContributionDetails,
  SyncDialog,
  type Frequency,
} from "./DashboardDialogs";
import {
  CoveragePanel,
  Overview,
  PlatformIcon,
  Trend,
  type Days,
  type Metric,
} from "./DashboardPanels";
import { DesktopFrame } from "./DesktopFrame";
import {
  allSources,
  commits,
  dateLabel,
  discoveredCommits,
  discoveredRepo,
  discoveredRequestEvents,
  platforms,
  repositories,
  requestEvents,
  type Platform,
  type Scope,
} from "./demo";

const periods: Days[] = [7, 30, 90];
const firstRun =
  new URLSearchParams(location.search).get("scenario") === "first-run";
type SyncPhase = "checking" | "discovering" | "aggregating" | "finished";

function useDemoSync(connected: Platform[]) {
  const [phase, setPhase] = useState<SyncPhase>("checking");
  const [completedRuns, setCompletedRuns] = useState(0);
  const [sawGitHub, setSawGitHub] = useState(false);
  const [discovered, setDiscovered] = useState(false);
  const [message, setMessage] = useState("");
  const hasGitHub = connected.includes("GitHub");
  const hasAccounts = connected.length > 0;
  const candidateRepos = repositories.filter((repo) =>
    connected.includes(repo.platform),
  );
  const listingCount = candidateRepos.length + Number(hasGitHub && sawGitHub);
  useEffect(() => {
    if (phase === "finished") return;
    const timer = window.setTimeout(() => {
      if (phase === "checking")
        setPhase(hasAccounts ? "discovering" : "finished");
      if (phase === "discovering") setPhase("aggregating");
      if (phase === "aggregating") {
        if (hasGitHub && sawGitHub && !discovered) {
          setDiscovered(true);
          setMessage("已发现 1 个新授权仓库并更新汇总");
        } else {
          setMessage(`统计已更新 · 发现 ${listingCount} 个仓库`);
        }
        setSawGitHub(hasGitHub);
        setCompletedRuns((count) => count + 1);
        setPhase("finished");
      }
    }, 475);
    return () => window.clearTimeout(timer);
  }, [phase, hasAccounts, hasGitHub, sawGitHub, discovered, listingCount]);
  const steps = {
    checking: "正在检查本机代码平台账号…",
    discovering: "正在发现账号可访问的仓库…",
    aggregating: `已发现 ${listingCount} 个仓库，正在统计提交与 MR / PR…`,
    finished: message,
  };
  return {
    hasSnapshot: completedRuns > 0,
    inventory:
      discovered && hasGitHub
        ? [...candidateRepos, discoveredRepo]
        : candidateRepos,
    discovered,
    syncing: phase !== "finished",
    status: steps[phase],
    refresh: () => setPhase("discovering"),
  };
}

export function Dashboard() {
  const [connected, setConnected] = useState<Platform[]>(
    firstRun ? [] : [...platforms],
  );
  const [scope, setScope] = useState<Scope>(allSources);
  const [days, setDays] = useState<Days>(30);
  const [metric, setMetric] = useState<Metric>("commits");
  const [view, setView] = useState<View>("authors");
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [detail, setDetail] = useState<Detail>();
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [frequency, setFrequency] = useState<Frequency>("每天");
  const [dark, setDark] = useState(
    new URLSearchParams(location.search).get("theme") !== "light",
  );
  const sync = useDemoSync(connected);
  const scopeOptions: Scope[] = [allSources, ...connected];
  const repos = sync.inventory.filter(
    (repo) => scope === allSources || repo.platform === scope,
  );
  const combined = sync.discovered
    ? [...commits, ...discoveredCommits].sort((a, b) => b.day - a.day)
    : commits;
  const records = combined.filter(
    (commit) => commit.day >= 90 - days && repos.includes(commit.repo),
  );

  const requests = (
    sync.discovered
      ? [...requestEvents, ...discoveredRequestEvents]
      : requestEvents
  ).filter((event) => event.day >= 90 - days && repos.includes(event.repo));

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const closeDetail = () => {
    setDetail(undefined);
    requestAnimationFrame(() =>
      detailTrigger.current?.focus({ preventScroll: true }),
    );
  };

  const showRepos = (showIssues: boolean) => {
    setDetail(undefined);
    setView("repositories");
    setIssuesOnly(showIssues);
    requestAnimationFrame(() => {
      const heading = document.getElementById("contributions-heading");
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView({ block: "nearest" });
    });
  };

  return (
    <DesktopFrame
      dark={dark}
      toggleTheme={() => setDark(!dark)}
      sidebar={
        <ContributionSidebar
          view={
            view === "authors"
              ? "overview"
              : issuesOnly
                ? "issues"
                : "repositories"
          }
          discovered={sync.hasSnapshot ? sync.inventory.length : undefined}
          changeView={(next) => {
            if (next === "overview") {
              setDetail(undefined);
              setView("authors");
              setIssuesOnly(false);
              document
                .querySelector(".contribution-report")
                ?.scrollTo({ top: 0 });
            } else {
              showRepos(next === "issues");
            }
          }}
        />
      }
    >
      <main className="contribution-workspace flex min-h-0 min-w-0 flex-1 flex-col">
        <WorkspaceToolbar
          compact
          className="contribution-toolbar"
          actions={
            <>
              <button
                type="button"
                className="app-button-ghost h-7 whitespace-nowrap"
                onClick={() => setAccountsOpen(true)}
                aria-label="登录账号"
                aria-haspopup="dialog"
              >
                {connected.length ? (
                  connected.map((provider) => (
                    <span className="account-chip" key={provider}>
                      <PlatformIcon platform={provider} />
                      @demo
                    </span>
                  ))
                ) : (
                  <>
                    <UserRound size={15} />
                    登录账号
                  </>
                )}
              </button>
              <button
                type="button"
                className="app-button-ghost h-7"
                aria-label="自动同步设置"
                aria-haspopup="dialog"
                title={`自动同步 · ${frequency}`}
                onClick={() => setSettingsOpen(true)}
              >
                <Settings2 size={15} />
              </button>
              <button
                type="button"
                className="app-button-ghost h-7"
                aria-label="立即同步"
                title="立即同步"
                disabled={sync.syncing || connected.length === 0}
                onClick={sync.refresh}
              >
                <RefreshCw
                  size={15}
                  className={sync.syncing ? "rotating" : undefined}
                />
              </button>
            </>
          }
        >
          <h1 className="text-sm font-semibold">代码贡献</h1>
        </WorkspaceToolbar>
        <div className="contribution-report-frame flex min-h-0 min-w-0 flex-1 gap-3">
          <div className="contribution-report workbench-page-scroll min-h-0 min-w-0 flex-1 overflow-y-auto">
            {sync.hasSnapshot ? (
              <>
                <div className="filter-bar">
                  <ThemedSelect
                    value={scope}
                    onChange={(event) => {
                      const next = scopeOptions.find(
                        (source) => source === event.currentTarget.value,
                      );
                      if (!next) return;
                      setScope(next);
                      setIssuesOnly(false);
                      setDetail(undefined);
                    }}
                    leadingIcon={<Layers size={15} />}
                    aria-label="仓库来源"
                    className="h-7 w-40 gap-1.5 px-2 text-xs"
                  >
                    <option value={allSources}>{allSources}</option>
                    {connected.map((provider) => (
                      <option key={provider} value={provider}>
                        {provider}
                      </option>
                    ))}
                  </ThemedSelect>
                  <div
                    className="segmented periods"
                    role="group"
                    aria-label="统计时间范围"
                  >
                    {periods.map((period) => (
                      <button
                        type="button"
                        key={period}
                        aria-pressed={days === period}
                        onClick={() => setDays(period)}
                      >
                        近 {period} 天
                      </button>
                    ))}
                  </div>
                  <span className="date-range">
                    <CalendarDays size={14} />
                    {dateLabel(90 - days)} – {dateLabel(89)}
                    <span className="date-zone">UTC+8</span>
                  </span>
                  <span className="sync-status" role="status">
                    <i />
                    {sync.status}
                  </span>
                </div>
                <Overview records={records} requests={requests} />
                <div className="analysis-grid">
                  <Trend
                    records={records}
                    requests={requests}
                    days={days}
                    metric={metric}
                    onMetric={setMetric}
                  />
                  <CoveragePanel repos={repos} showRepos={showRepos} />
                </div>
                <ContributionTable
                  view={view}
                  issuesOnly={issuesOnly}
                  records={records}
                  requests={requests}
                  repos={repos}
                  onView={(next) => {
                    setView(next);
                    setIssuesOnly(false);
                  }}
                  openDetail={(next, trigger) => {
                    detailTrigger.current = trigger;
                    setDetail(next);
                  }}
                />
              </>
            ) : (
              <section
                className="contribution-initial app-panel"
                aria-label="同步准备"
              >
                {sync.syncing ? (
                  <p role="status">
                    <RefreshCw size={17} className="rotating" />
                    {sync.status}
                  </p>
                ) : (
                  <>
                    <h2>登录代码平台账号</h2>
                    <p>
                      登录后自动发现全部有权限的远端仓库，汇总代码提交与 MR /
                      PR。
                    </p>
                    <button
                      className="app-button-primary"
                      type="button"
                      onClick={() => setAccountsOpen(true)}
                    >
                      登录账号
                    </button>
                  </>
                )}
              </section>
            )}
          </div>
          {detail && (
            <ContributionDetails
              detail={detail}
              key={
                "author" in detail ? detail.author.account : detail.repo.name
              }
              records={records}
              requests={requests}
              close={closeDetail}
              retry={() => {
                closeDetail();
                sync.refresh();
              }}
            />
          )}
        </div>
      </main>
      {settingsOpen && (
        <SyncDialog
          frequency={frequency}
          save={(next) => {
            setFrequency(next);
            setSettingsOpen(false);
          }}
          close={() => setSettingsOpen(false)}
        />
      )}
      {accountsOpen && (
        <AccountsDialog
          connected={connected}
          close={() => setAccountsOpen(false)}
          connect={(provider) => {
            setConnected((current) => [...current, provider]);
            setAccountsOpen(false);
            sync.refresh();
          }}
        />
      )}
    </DesktopFrame>
  );
}
