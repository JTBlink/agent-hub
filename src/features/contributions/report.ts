import type { TaskProvider } from "../../lib/taskBrowserApi";

export type Schedule = "six_hours" | "daily" | "paused";
export interface SyncSettings {
  schedule: Schedule;
  concurrency: number;
}
export type Days = 7 | 30 | 90;
export type Metric = "commits" | "lines" | "requests";
export type View = "overview" | "repositories" | "issues";

export interface Author {
  id: string;
  name: string;
  login: string | null;
}
interface Lines {
  additions: number;
  deletions: number;
}
interface Commit {
  sha: string;
  title: string;
  date: string;
  author: Author;
  lines: Lines | null;
}
interface Request {
  number: number;
  title: string;
  author: Author;
  opened_at: string;
  merged_at: string | null;
}
interface Repository {
  id: number;
  name: string;
  branch: string | null;
}
interface RepositoryActivity {
  repository: Repository;
  commits: Commit[] | null;
  requests: Request[] | null;
  failure: string | null;
}
interface Source {
  host: string;
  username: string | null;
  updated_at: string | null;
  failure: string | null;
  repositories: RepositoryActivity[];
}
export interface Report {
  provider: TaskProvider;
  anchor: string;
  sources: Source[];
}

export interface Totals {
  count: number;
  additions: number;
  deletions: number;
  changed: number;
  measured: number;
  opened: number;
  merged: number;
}

export interface Entry {
  id: string;
  key: string;
  title: string;
  repo: string;
  host: string;
  author: Author;
  date: string;
  kind: "commit" | "opened" | "merged";
  lines?: Lines | null;
}

export interface RepoRow extends Totals {
  key: string;
  name: string;
  host: string;
  branch: string | null;
  entries: Entry[];
  commitsReadable: boolean;
  requestsReadable: boolean;
  failure: string | null;
  status: "complete" | "partial" | "unavailable";
}

export interface AuthorRow extends Totals {
  key: string;
  author: Author;
  host: string;
  entries: Entry[];
  repositories: number;
}

export const dayMs = 86_400_000;
export const timeZone = "Asia/Shanghai";
export const reportEnd = (report: Report) =>
  Date.parse(`${report.anchor}T00:00:00+08:00`) + dayMs;
export const requestType = (provider: TaskProvider) =>
  provider === "github" ? "PR" : "MR";

const emptyTotals: Totals = {
  count: 0,
  additions: 0,
  deletions: 0,
  changed: 0,
  measured: 0,
  opened: 0,
  merged: 0,
};

export function summarize(entries: Entry[]) {
  const total = { ...emptyTotals };
  for (const entry of entries) {
    if (entry.kind === "opened") total.opened++;
    if (entry.kind === "merged") total.merged++;
    if (entry.kind !== "commit") continue;
    total.count++;
    if (!entry.lines) continue;
    total.measured++;
    total.additions += entry.lines.additions;
    total.deletions += entry.lines.deletions;
  }
  total.changed = total.additions + total.deletions;
  return total;
}

function repositoryRow(
  source: Source,
  activity: RepositoryActivity,
  start: number,
  end: number,
): RepoRow {
  const key = `${source.host}/${activity.repository.id}`;
  const context = { key, host: source.host, repo: activity.repository.name };
  const commits = (activity.commits ?? []).map((commit): Entry => ({
    ...context,
    ...commit,
    id: commit.sha,
    kind: "commit",
  }));
  const requests = (activity.requests ?? []).flatMap((request): Entry[] => {
    const fields = {
      ...context,
      id: String(request.number),
      title: request.title,
      author: request.author,
    };
    const opened: Entry = {
      ...fields,
      date: request.opened_at,
      kind: "opened",
    };
    return request.merged_at
      ? [opened, { ...fields, date: request.merged_at, kind: "merged" }]
      : [opened];
  });
  const entries = [...commits, ...requests].filter(({ date }) => {
    const timestamp = Date.parse(date);
    return timestamp >= start && timestamp < end;
  });
  const totals = summarize(entries);
  const commitsReadable = activity.commits !== null;
  const requestsReadable = activity.requests !== null;
  const status =
    commitsReadable && requestsReadable && totals.count === totals.measured
      ? "complete"
      : commitsReadable || requestsReadable
        ? "partial"
        : "unavailable";
  return {
    ...totals,
    key,
    name: activity.repository.name,
    host: source.host,
    branch: activity.repository.branch,
    entries,
    commitsReadable,
    requestsReadable,
    failure: activity.failure,
    status,
  };
}

export function filterReport(report: Report, days: Days) {
  const end = reportEnd(report);
  const start = end - days * dayMs;
  const repos = report.sources.flatMap((source) =>
    source.repositories.map((repository) =>
      repositoryRow(source, repository, start, end),
    ),
  );
  const entries = repos.flatMap((repo) => repo.entries);
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    const key = `${entry.host}/${entry.author.id}`;
    const previous = groups.get(key);
    if (previous) previous.push(entry);
    else groups.set(key, [entry]);
  }
  const authors = [...groups].map(([key, group]): AuthorRow => ({
    ...summarize(group),
    key,
    author: group[0].author,
    host: group[0].host,
    entries: group,
    repositories: new Set(group.map(({ key }) => key)).size,
  }));
  const readable = repos.some((repo) => repo.commitsReadable);
  const canReadRequests = repos.some((repo) => repo.requestsReadable);
  const totals = summarize(entries);
  return {
    start,
    end,
    repos,
    authors,
    entries,
    totals,
    readable,
    canReadRequests,
  };
}

export type ReportView = ReturnType<typeof filterReport>;
