import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  CircleAlert,
  GitCommitHorizontal,
  GitFork,
  Github,
  Gitlab,
  UsersRound,
} from "lucide-react";
import type { CSSProperties } from "react";
import {
  dateLabel,
  number,
  summarize,
  type Commit,
  type Platform,
  type Repository,
} from "./demo";

export type Days = 7 | 30 | 90;
export type Metric = "commits" | "lines";

export function PlatformIcon({ platform }: { platform: Platform }) {
  return platform === "GitHub" ? <Github size={16} /> : <Gitlab size={16} />;
}

export function Overview({ records }: { records: Commit[] }) {
  const totals = summarize(records);
  const active = new Set(records.map((commit) => commit.author)).size;
  const repoCount = new Set(records.map((commit) => commit.repo)).size;
  const completeness =
    totals.measured === totals.count
      ? "按 Git 差异统计"
      : `已覆盖 ${number(totals.measured)} / ${number(totals.count)} 条提交`;
  const metrics = [
    {
      label: "提交数",
      value: number(totals.count),
      note: "默认分支 · 排除合并提交",
      icon: GitCommitHorizontal,
      style: "commits",
    },
    {
      label: "新增行数",
      value: totals.measured ? `+${number(totals.additions)}` : "—",
      note: completeness,
      icon: ArrowUpRight,
      style: "additions",
    },
    {
      label: "删除行数",
      value: totals.measured ? `−${number(totals.deletions)}` : "—",
      note: completeness,
      icon: ArrowDownLeft,
      style: "deletions",
    },
    {
      label: "活跃作者",
      value: number(active),
      note: `在 ${repoCount} 个仓库有提交`,
      icon: UsersRound,
      style: "people",
    },
  ];
  return (
    <section className="metrics" aria-label="统计概览">
      {metrics.map(({ label, value, note, icon: Icon, style }) => (
        <div className={`metric ${style}`} key={label}>
          <div className="metric-label">
            <span className="metric-icon">
              <Icon size={16} />
            </span>
            {label}
          </div>
          <strong>{value}</strong>
          <span className="metric-note">{note}</span>
        </div>
      ))}
    </section>
  );
}

function trendBuckets(records: Commit[], days: Days, metric: Metric) {
  const start = 90 - days;
  const interval = days === 90 ? 7 : 1;
  return Array.from({ length: Math.ceil(days / interval) }, (_, index) => {
    const from = start + index * interval;
    const to = Math.min(from + interval - 1, 89);
    const entries = records.filter(
      (commit) => commit.day >= from && commit.day <= to,
    );
    const totals = summarize(entries);
    const first =
      metric === "commits"
        ? entries.filter((entry) => entry.repo.platform === "GitHub").length
        : totals.additions;
    const second =
      metric === "commits" ? totals.count - first : totals.deletions;
    return { from, to, first, second, totals };
  });
}

function axisStep(peak: number) {
  const rawStep = peak / 4;
  const unit = 5 * 10 ** Math.floor(Math.log10(Math.max(rawStep, 5) / 5));
  return rawStep <= 5
    ? Math.max(1, Math.ceil(rawStep))
    : Math.ceil(rawStep / unit) * unit;
}

export function Trend({
  records,
  days,
  metric,
  onMetric,
}: {
  records: Commit[];
  days: Days;
  metric: Metric;
  onMetric: (metric: Metric) => void;
}) {
  const buckets = trendBuckets(records, days, metric);
  const step = axisStep(
    Math.max(...buckets.map((bucket) => bucket.first + bucket.second)),
  );
  const maximum = step * 4;
  const [firstLabel, secondLabel] =
    metric === "commits" ? ["GitHub", "GitLab"] : ["新增", "删除"];
  const labels = buckets.filter(
    (_, index) =>
      index === buckets.length - 1 ||
      (index % Math.ceil(buckets.length / 6) === 0 &&
        index < buckets.length - 2),
  );
  return (
    <section className="panel trend" aria-labelledby="trend-heading">
      <div className="panel-head">
        <div>
          <h2 id="trend-heading">提交趋势</h2>
          <p>{days === 90 ? "按周汇总" : "按日汇总"}</p>
        </div>
        <div className="segmented" role="group" aria-label="趋势指标">
          <button
            type="button"
            aria-pressed={metric === "commits"}
            onClick={() => onMetric("commits")}
          >
            提交数
          </button>
          <button
            type="button"
            aria-pressed={metric === "lines"}
            onClick={() => onMetric("lines")}
          >
            变更行
          </button>
        </div>
      </div>
      <div className="trend-plot" data-metric={metric}>
        <div className="trend-axis" aria-hidden="true">
          {[4, 3, 2, 1, 0].map((tick) => (
            <span key={tick}>{number(tick * step)}</span>
          ))}
        </div>
        <div className="trend-bars">
          <div className="trend-grid" aria-hidden="true">
            {[4, 3, 2, 1, 0].map((tick) => (
              <span key={tick} />
            ))}
          </div>
          {buckets.map(({ from, to, first, second, totals }) => {
            const description = `${dateLabel(from)}${from === to ? "" : ` 至 ${dateLabel(to)}`} · ${firstLabel} ${number(first)} · ${secondLabel} ${number(second)}${metric === "lines" && totals.count > totals.measured ? ` · ${totals.count - totals.measured} 条提交缺少行数` : ""}`;
            return (
              <div
                className="trend-bar"
                key={from}
                tabIndex={0}
                role="img"
                aria-label={description}
                title={description}
              >
                <span
                  className="bar-second"
                  style={{ height: `${(second / maximum) * 100}%` }}
                />
                <span
                  className="bar-first"
                  style={{ height: `${(first / maximum) * 100}%` }}
                />
              </div>
            );
          })}
        </div>
        <div className="trend-dates" aria-hidden="true">
          {labels.map((bucket) => (
            <span key={bucket.from}>{dateLabel(bucket.from)}</span>
          ))}
        </div>
        <div className="trend-legend">
          <span>
            <i className="bar-first" />
            {firstLabel}
          </span>
          <span>
            <i className="bar-second" />
            {secondLabel}
          </span>
        </div>
      </div>
    </section>
  );
}

export function CoveragePanel({
  repos,
  showRepos,
}: {
  repos: Repository[];
  showRepos: (issuesOnly: boolean) => void;
}) {
  const complete = repos.filter((repo) => repo.coverage === "complete").length;
  const partial = repos.filter((repo) => repo.coverage === "partial").length;
  const denied = repos.length - complete - partial;
  const coverage = [
    { label: "已同步", count: complete, key: "complete", icon: CheckCircle2 },
    { label: "缺少行数", count: partial, key: "partial", icon: CircleAlert },
    { label: "读取受限", count: denied, key: "denied", icon: CircleAlert },
  ];
  return (
    <section className="panel coverage" aria-labelledby="coverage-heading">
      <div className="panel-head">
        <div>
          <h2 id="coverage-heading">仓库覆盖</h2>
          <p>当前来源 · 默认分支</p>
        </div>
        <GitFork className="coverage-icon" size={19} />
      </div>
      <div className="coverage-total">
        <strong>{complete}</strong>
        <span> / {repos.length} 个仓库完整同步</span>
      </div>
      <div className="coverage-track" aria-hidden="true">
        {coverage
          .filter((item) => item.count > 0)
          .map(({ count, key }) => (
            <span
              className={key}
              key={key}
              style={{ "--segment-size": count } as CSSProperties}
            />
          ))}
      </div>
      <ul className="coverage-list">
        {coverage.map(({ label, count, key, icon: Icon }) => (
          <li key={key}>
            <Icon size={14} className={key} />
            <span>{label}</span>
            <strong>{count}</strong>
          </li>
        ))}
      </ul>
      <button
        className="panel-link"
        type="button"
        onClick={() => showRepos(partial + denied > 0)}
      >
        {partial + denied > 0 ? "查看同步问题" : "查看仓库"}
        <ArrowRight size={15} />
      </button>
    </section>
  );
}
