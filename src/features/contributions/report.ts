import type { TaskProvider } from "../../lib/taskBrowserApi";

export type Schedule = "six_hours" | "daily" | "paused";
export interface SyncSettings {
  schedule: Schedule;
  concurrency: number;
  /** Directory names whose changes count as third-party code. */
  vendor_directories: string[];
}
/** Names separated by lines or commas, without blanks or repeats. */
export function directoryNames(text: string) {
  return [
    ...new Set(
      text
        .split(/[\n,，]/)
        .map((name) => name.trim().replace(/^\/+|\/+$/g, ""))
        .filter(Boolean),
    ),
  ];
}

export type CustomPeriod = { from: string; to: string };
export const periodPresets = [7, 30, 90] as const;
export const contributionHistoryDays = 180;
export type Period = (typeof periodPresets)[number] | CustomPeriod;
export type Metric = "commits" | "lines";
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
  is_root?: boolean;
  title: string;
  date: string;
  author: Author;
  lines: Lines | null;
  /** The part of `lines` inside third-party directories, once measured. */
  vendor?: Lines | null;
  code?: (Lines & { tests: number; partial: boolean }) | null;
}
interface Request {
  number: number;
  title: string;
  author: Author;
  opened_at: string;
  merged_at: string | null;
}
interface Repository {
  description?: string | null;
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
export type RepositoryScope = "member" | { selected: string[] };

export function sameScope(a: RepositoryScope, b: RepositoryScope) {
  if (a === "member" || b === "member") return a === b;
  return (
    a.selected.length === b.selected.length &&
    a.selected.every((key, index) => key === b.selected[index])
  );
}

export interface Report {
  scope?: RepositoryScope;
  provider: TaskProvider;
  anchor: string;
  window_start?: string;
  sources: Source[];
}

/** Source, test and third-party changes are counted independently. */
export interface Totals {
  count: number;
  additions: number;
  deletions: number;
  effective: number;
  allFiles: number;
  filesMeasured: number;
  changed: number;
  tests: number;
  vendor: number;
  vendorMeasured: number;
  incomplete: number;
  scanned: number;
  opened: number;
  merged: number;
}

type Readability = { commitsReadable: boolean; requestsReadable: boolean };
export interface Entry {
  readability?: Readability;
  id: string;
  key: string;
  title: string;
  repo: string;
  host: string;
  author: Author;
  date: string;
  kind: "commit" | "opened" | "merged";
  repositoryOnly?: boolean;
  lines?: Lines | null;
  vendor?: Lines | null;
  code?: (Lines & { tests: number; partial: boolean }) | null;
}

export interface RepoRow extends Totals {
  description?: string | null;
  key: string;
  name: string;
  host: string;
  branch: string | null;
  entries: Entry[];
  /** Visible in repository history only, never in contribution aggregates. */
  excludedInitials: ReadonlySet<Entry>;
  commitsReadable: boolean;
  requestsReadable: boolean;
  failure: string | null;
  status: "complete" | "partial" | "unavailable";
}

export interface AuthorRow extends Totals {
  key: string;
  author: Author;
  host: string;
  commitsReadable: boolean;
  entries: Entry[];
  repositories: number;
}

export const dayMs = 86_400_000;
export const timeZone = "Asia/Shanghai";
const midnight = (date: string) => Date.parse(`${date}T00:00:00+08:00`);
export function daysEndingOn(anchor: string, days: number): CustomPeriod {
  const first = Date.parse(anchor) - (days - 1) * dayMs;
  return { from: new Date(first).toISOString().slice(0, 10), to: anchor };
}
export function reportPeriod({ anchor, window_start }: Report): CustomPeriod {
  return {
    from: window_start ?? daysEndingOn(anchor, 90).from,
    to: anchor,
  };
}

export function containsPeriod(bounds: CustomPeriod, period: CustomPeriod) {
  return (
    period.from.length === 10 &&
    period.to.length === 10 &&
    bounds.from <= period.from &&
    period.from <= period.to &&
    period.to <= bounds.to
  );
}
export const requestType = (provider: TaskProvider) =>
  provider === "github" ? "PR" : "MR";

const emptyTotals: Totals = {
  count: 0,
  additions: 0,
  deletions: 0,
  effective: 0,
  allFiles: 0,
  filesMeasured: 0,
  changed: 0,
  tests: 0,
  vendor: 0,
  vendorMeasured: 0,
  incomplete: 0,
  scanned: 0,
  opened: 0,
  merged: 0,
};

export function commitChange(entry: Pick<Commit, "code">) {
  return entry.code ? entry.code.additions + entry.code.deletions : null;
}

const largeInitialLines = 10_000;
const fullSha = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i;

/** A mirror can supply the source measurement missing from a confirmed root, or vice versa. */
export function initialCommitFilter(sources: Source[]) {
  const roots = new Set<string | Commit>();
  const large = new Set<string | Commit>();
  const key = (commit: Commit) =>
    fullSha.test(commit.sha) ? commit.sha.toLowerCase() : commit;
  for (const source of sources) {
    for (const repo of source.repositories) {
      for (const commit of repo.commits ?? []) {
        if (commit.is_root) roots.add(key(commit));
        if ((commitChange(commit) ?? 0) >= largeInitialLines) {
          large.add(key(commit));
        }
      }
    }
  }
  return (commit: Commit) => {
    const id = key(commit);
    return roots.has(id) && large.has(id);
  };
}

export function vendorChange(entry: Entry) {
  return entry.vendor ? entry.vendor.additions + entry.vendor.deletions : null;
}

export function summarize(entries: Entry[]) {
  const total = { ...emptyTotals };
  for (const entry of entries) {
    if (entry.kind === "opened") total.opened++;
    if (entry.kind === "merged") total.merged++;
    if (entry.kind !== "commit") continue;
    total.scanned++;
    if (entry.lines) {
      total.allFiles += entry.lines.additions + entry.lines.deletions;
      total.filesMeasured++;
    }
    const vendor = vendorChange(entry);
    if (vendor !== null) {
      total.vendor += vendor;
      total.vendorMeasured++;
    }
    if (!entry.code || entry.code.partial) total.incomplete++;
    if (!entry.code) continue;
    const { additions, deletions, tests } = entry.code;
    if (additions + deletions > 0) total.count++;
    total.additions += additions;
    total.deletions += deletions;
    total.tests += tests;
  }
  total.changed = total.additions + total.deletions;
  total.effective = total.changed + total.tests;
  return total;
}

// Squashed branch transfers can have just one parent. Require an explicit
// transfer in the title, never a line threshold or "merge" prefix alone.
export function isRepositoryTransfer(title: string) {
  const subject = title
    .trim()
    .replace(
      /^(?:merge|sync|chore|migrate|import)(?:\([^)]*\))?!?[:：]\s*/i,
      "",
    );
  const branch =
    /^(?:main|master|dev|develop|release|stable|stabilize|staging|hotfix|feature)(?:[-_./][\w./-]+)?$/i;
  const pair = subject.match(
    /^(?:同步|合并|合併|sync|merge)\s*(?:branch\s+)?['"]?([\w./-]+)['"]?(?:\s*分支)?(?:\s*[到至入]\s*|\s+(?:into|to)\s+)['"]?([\w./-]+|[\u4e00-\u9fff]{0,10}分支)/i,
  );
  if (pair) {
    return (
      (branch.test(pair[1]) && branch.test(pair[2])) ||
      /分支\s*[到至入]/.test(subject) ||
      pair[2].endsWith("分支") ||
      /^(?:merge|sync)\s+branch\s/i.test(subject)
    );
  }

  const chineseTransfer =
    /^(?:同步分支|分支同步|(?:整体|整库|全量)?(?:迁移|导入)(?:旧|历史|原有)?(?:代码仓库|仓库代码|代码库|仓库历史|历史代码|仓库)|(?:仓库|代码库)(?:整体|全量)?迁移)(?:$|[\s:：，,]|到|至|自)/;
  const englishTransfer =
    /^(?:(?:import|migrate) (?:the )?(?:legacy |existing |entire )?(?:repository|repo|codebase|git history)|branch sync|repository migration)(?:$|[:,]| (?:from|to|into) )/i;
  return chineseTransfer.test(subject) || englishTransfer.test(subject);
}

function repositoryRow(
  source: Source,
  activity: RepositoryActivity,
  start: number,
  end: number,
  isInitial: (commit: Commit) => boolean,
): RepoRow {
  const key = repositoryKey(source.host, activity.repository.id);
  const readability = {
    commitsReadable: activity.commits !== null,
    requestsReadable: activity.requests !== null,
  };
  const context = {
    key,
    host: source.host,
    repo: activity.repository.name,
    readability,
  };
  const inPeriod = (date: string) => {
    const timestamp = Date.parse(date);
    return timestamp >= start && timestamp < end;
  };
  const entries: Entry[] = [];
  const excludedInitials = new Set<Entry>();
  for (const commit of activity.commits ?? []) {
    if (!inPeriod(commit.date)) continue;
    const entry: Entry = {
      ...context,
      ...commit,
      id: commit.sha,
      kind: "commit",
    };
    if (isInitial(commit)) {
      excludedInitials.add(entry);
    } else {
      entry.repositoryOnly = isRepositoryTransfer(commit.title);
      entries.push(entry);
    }
  }
  for (const request of activity.requests ?? []) {
    const fields = {
      ...context,
      id: String(request.number),
      repositoryOnly: isRepositoryTransfer(request.title),
      title: request.title,
      author: request.author,
    };
    if (inPeriod(request.opened_at)) {
      entries.push({ ...fields, date: request.opened_at, kind: "opened" });
    }
    if (request.merged_at && inPeriod(request.merged_at)) {
      entries.push({ ...fields, date: request.merged_at, kind: "merged" });
    }
  }
  const { commitsReadable, requestsReadable } = readability;
  return {
    ...repositoryTotals(entries, commitsReadable, requestsReadable),
    key,
    name: activity.repository.name,
    host: source.host,
    description: activity.repository.description?.trim(),
    branch: activity.repository.branch,
    entries,
    excludedInitials,
    commitsReadable,
    requestsReadable,
    failure: activity.failure,
  };
}

export function isCode(entry: Entry) {
  return (
    !!entry.code &&
    entry.code.additions + entry.code.deletions + entry.code.tests > 0
  );
}

function hasChanges(row: Totals) {
  return row.effective > 0 || row.vendor > 0 || row.allFiles > 0;
}

function repositoryTotals(
  entries: Entry[],
  commitsReadable: boolean,
  requestsReadable: boolean,
) {
  const totals = summarize(entries);
  const status: RepoRow["status"] =
    commitsReadable && requestsReadable && !totals.incomplete
      ? "complete"
      : commitsReadable || requestsReadable
        ? "partial"
        : "unavailable";
  return { ...totals, status };
}

export type ReportFilters = { authors: string[]; repositories: string[] };
export const authorKey = (host: string, id: string) => `${host}/${id}`;
export const repositoryKey = (host: string, id: number) => `${host}/${id}`;

/** Reuse the dated entries across filter changes, including opened and merged requests. */
export function scopeReport(
  base: ReportView,
  filters: ReportFilters,
): ReportView {
  if (!filters.authors.length && !filters.repositories.length) return base;
  const authors = new Set(filters.authors);
  const repositories = new Set(filters.repositories);
  const authorHosts = new Set(
    filters.authors.map((key) => key.split("/", 1)[0]),
  );
  const selected = base.repos.filter(
    (repo) =>
      (!repositories.size || repositories.has(repo.key)) &&
      (!authorHosts.size || authorHosts.has(repo.host)),
  );
  const repos: RepoRow[] = [];
  for (const repo of selected) {
    if (!authors.size) {
      repos.push(repo);
      continue;
    }
    const entries = repo.entries.filter(
      (entry) =>
        !entry.repositoryOnly &&
        authors.has(authorKey(entry.host, entry.author.id)),
    );
    if (!entries.length) continue;
    repos.push({
      ...repo,
      entries,
      excludedInitials: new Set(),
      ...repositoryTotals(entries, repo.commitsReadable, repo.requestsReadable),
    });
  }
  return reportView(base.start, base.end, repos, true, selected);
}

/** The Agent summary follows the open detail within the current filters. */
export function contributionContext(
  data: ReportView | undefined,
  filters: ReportFilters,
  detail?: AuthorRow | RepoRow,
) {
  if (!data || !detail) return { data, filters };
  const scope =
    "author" in detail
      ? { authors: [detail.key], repositories: [] }
      : { authors: [], repositories: [detail.key] };
  return {
    data: scopeReport(data, scope),
    filters: {
      authors: scope.authors.length ? scope.authors : filters.authors,
      repositories: scope.repositories.length
        ? scope.repositories
        : filters.repositories,
    },
  };
}

export function filterReport(report: Report, period: Period) {
  const { from, to } =
    typeof period === "number" ? daysEndingOn(report.anchor, period) : period;
  const start = midnight(from);
  const end = midnight(to) + dayMs;
  const isInitial = initialCommitFilter(report.sources);
  const repos = report.sources.flatMap((source) =>
    source.repositories.map((repository) =>
      repositoryRow(source, repository, start, end, isInitial),
    ),
  );
  return reportView(start, end, repos);
}

export function byAuthor(
  entries: Entry[],
  unreadableRepos?: ReadonlySet<string>,
): AuthorRow[] {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    if (entry.repositoryOnly) continue;
    const key = authorKey(entry.host, entry.author.id);
    const previous = groups.get(key);
    if (previous) previous.push(entry);
    else groups.set(key, [entry]);
  }
  return [...groups]
    .map(([key, group]): AuthorRow => ({
      ...summarize(group),
      key,
      author: group[0].author,
      host: group[0].host,
      entries: group,
      commitsReadable: group.some((entry) => !unreadableRepos?.has(entry.key)),
      repositories: new Set(
        group
          .filter(
            (entry) =>
              entry.kind === "merged" ||
              isCode(entry) ||
              (entry.lines &&
                entry.lines.additions + entry.lines.deletions > 0) ||
              (vendorChange(entry) ?? 0) > 0,
          )
          .map(({ key }) => key),
      ).size,
    }))
    .filter((row) => hasChanges(row) || row.merged > 0);
}

// Only full Git object IDs identify a change across repositories. Request
// numbers are local, and a filter can leave any mirror as the sole copy.
function overviewEntries(repos: RepoRow[]) {
  if (repos.length === 1) return repos[0].entries;
  const entries: Entry[] = [];
  const positions = new Map<string, number>();
  for (const repo of repos) {
    for (const entry of repo.entries) {
      if (entry.kind === "commit" && fullSha.test(entry.id)) {
        const sha = entry.id.toLowerCase();
        const index = positions.get(sha);
        if (index !== undefined) {
          if (measurementQuality(entry) > measurementQuality(entries[index]))
            entries[index] = entry;
          continue;
        }
        positions.set(sha, entries.length);
      }
      entries.push(entry);
    }
  }
  return entries;
}

function measurementQuality(entry: Entry) {
  const code = !entry.code ? 0 : entry.code.partial ? 1 : 2;
  return code * 2 + Number(!!entry.vendor);
}

function reportView(
  start: number,
  end: number,
  repos: RepoRow[],
  filtered = false,
  requestScope = repos,
) {
  const entries = overviewEntries(repos);
  const unreadableRepos = new Set(
    repos.filter((repo) => !repo.commitsReadable).map((repo) => repo.key),
  );
  const authors = byAuthor(entries, unreadableRepos);
  const readable = repos.some((repo) => repo.commitsReadable);
  // A repository with unreadable requests can have activity by the selected author.
  const readableRequests = requestScope.filter((repo) => repo.requestsReadable);
  const requestCoverage = {
    readable: readableRequests.length,
    total: requestScope.length,
    hosts: new Set(readableRequests.map((repo) => repo.host)),
  };
  const totals = summarize(entries);
  return {
    start,
    end,
    filtered,
    repos,
    authors,
    entries,
    totals,
    readable,
    requestCoverage,
  };
}

export type ReportView = ReturnType<typeof filterReport>;

export interface RepositoryShare extends Totals, Partial<Readability> {
  host: string;
  key: string;
  name: string;
}

/** One person's entries per repository, largest own change first. */
export function byRepository(entries: Entry[]): RepositoryShare[] {
  const groups = new Map<string, Entry[]>();
  for (const entry of entries) {
    if (entry.kind === "opened") continue;
    const group = groups.get(entry.key);
    if (group) group.push(entry);
    else groups.set(entry.key, [entry]);
  }
  return [...groups]
    .map(([key, group]) => ({
      ...summarize(group),
      key,
      ...group[0].readability,
      name: group[0].repo,
      host: group[0].host,
    }))
    .filter((row) => hasChanges(row) || row.merged > 0)
    .sort(
      (left, right) =>
        right.changed - left.changed ||
        right.count - left.count ||
        left.name.localeCompare(right.name),
    );
}

/** Whole numbers below ten thousand, compact above (12.3K, 1.2万), so wide columns stay legible. */
export function contributionNumber(language: string) {
  const exact = new Intl.NumberFormat(language, { maximumFractionDigits: 0 });
  const compact = new Intl.NumberFormat(language, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  return (value: number) =>
    Math.abs(value) >= 10_000 ? compact.format(value) : exact.format(value);
}
