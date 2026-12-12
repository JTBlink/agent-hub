export const platforms = ["GitHub", "GitLab"] as const;
export type Platform = (typeof platforms)[number];
export const requestLabel = (platform: Platform) =>
  platform === "GitHub" ? "PR" : "MR";
export type Coverage = "complete" | "partial" | "denied";

export interface Repository {
  name: string;
  platform: Platform;
  branch: string;
  coverage: Coverage;
}

export const repositories: Repository[] = [
  {
    name: "atlas/workbench",
    platform: "GitHub",
    branch: "main",
    coverage: "complete",
  },
  {
    name: "atlas/component-kit",
    platform: "GitHub",
    branch: "main",
    coverage: "complete",
  },
  {
    name: "atlas/docs",
    platform: "GitHub",
    branch: "main",
    coverage: "complete",
  },
  {
    name: "atlas/cli",
    platform: "GitHub",
    branch: "main",
    coverage: "complete",
  },
  {
    name: "atlas/release-tools",
    platform: "GitHub",
    branch: "main",
    coverage: "denied",
  },
  {
    name: "orbit/gateway",
    platform: "GitLab",
    branch: "main",
    coverage: "complete",
  },
  {
    name: "orbit/sync-engine",
    platform: "GitLab",
    branch: "main",
    coverage: "complete",
  },
  {
    name: "orbit/data-service",
    platform: "GitLab",
    branch: "main",
    coverage: "complete",
  },
  {
    name: "orbit/desktop-shell",
    platform: "GitLab",
    branch: "main",
    coverage: "complete",
  },
  {
    name: "orbit/observability",
    platform: "GitLab",
    branch: "main",
    coverage: "complete",
  },
  {
    name: "orbit/automation",
    platform: "GitLab",
    branch: "master",
    coverage: "complete",
  },
  {
    name: "orbit/legacy-adapter",
    platform: "GitLab",
    branch: "master",
    coverage: "partial",
  },
];

export const discoveredRepo: Repository = {
  name: "atlas/metrics-api",
  platform: "GitHub",
  branch: "main",
  coverage: "complete",
};

export const authors = [
  { name: "林舟", account: "linzhou", color: "blue" },
  { name: "陈晓", account: "chenxiao", color: "teal" },
  { name: "周宁", account: "zhouning", color: "violet" },
  { name: "许言", account: "xuyan", color: "orange" },
  { name: "何清", account: "heqing", color: "pink" },
  { name: "唐悦", account: "tangyue", color: "cyan" },
  { name: "宋澄", account: "songcheng", color: "green" },
  { name: "陆遥", account: "luyao", color: "neutral" },
];
export type Author = (typeof authors)[number];

export interface Commit {
  sha: string;
  title: string;
  day: number;
  author: Author;
  repo: Repository;
  lines: { additions: number; deletions: number } | null;
}

export interface RequestEvent {
  id: number;
  title: string;
  day: number;
  author: Author;
  repo: Repository;
  kind: "opened" | "merged";
}

const titles = [
  "修复列表刷新时的焦点丢失",
  "完善同步失败后的重试逻辑",
  "更新筛选交互说明",
  "减少重复的历史查询",
  "统一空状态的展示",
  "补充边界日期的验证",
  "整理分页响应处理",
];
const dailyCounts = [
  18, 9, 5, 26, 33, 24, 29, 21, 6, 10, 31, 38, 24, 42, 27, 8, 5, 29, 35, 46, 34,
  31, 9, 7, 25, 37, 32, 39, 28, 13,
];
const readableRepos = repositories.filter((repo) => repo.coverage !== "denied");

function sample(key: number) {
  return ((Math.imul(key ^ (key >>> 16), 0x45d9f3b) >>> 0) % 1000) / 1000;
}

export const commits: Commit[] = Array.from({ length: 90 }, (_, offset) => {
  const day = 89 - offset;
  return Array.from(
    { length: dailyCounts[day % dailyCounts.length] },
    (_, index): Commit => {
      const key = day * 101 + index + 1;
      const repo =
        readableRepos[Math.floor(sample(key * 47) * readableRepos.length)];
      return {
        sha: Math.imul(key, 0x9e3779b1).toString(16).slice(-7).padStart(7, "0"),
        title: titles[(day + index) % titles.length],
        day,
        author: authors[Math.floor(sample(key * 83) ** 1.65 * authors.length)],
        repo,
        lines:
          repo.coverage === "partial" && index % 3 !== 0
            ? null
            : {
                additions: 3 + Math.floor(sample(key * 113) ** 1.7 * 140),
                deletions: 1 + Math.floor(sample(key * 147) ** 1.8 * 55),
              },
      };
    },
  ).reverse();
}).flat();

export const discoveredCommits = commits
  .filter(
    (commit) => commit.day >= 83 && commit.repo.name === "atlas/workbench",
  )
  .map((commit, index): Commit => ({
    ...commit,
    repo: discoveredRepo,
    sha: (0xf100000 + index).toString(16),
  }));

export const requestEvents: RequestEvent[] = commits
  .filter((_, index) => index % 6 === 0)
  .flatMap((commit, index) => {
    const request = {
      id: 30 + index,
      title: commit.title,
      repo: commit.repo,
      author: commit.author,
    };
    const opened: RequestEvent = {
      ...request,
      day: commit.day - 3,
      kind: "opened",
    };
    return index % 4 === 0
      ? [opened]
      : [opened, { ...request, day: commit.day, kind: "merged" }];
  });

export const discoveredRequestEvents = discoveredCommits
  .slice(0, 3)
  .flatMap((commit, index): RequestEvent[] => {
    const request = {
      id: 40 + index,
      title: commit.title,
      repo: commit.repo,
      author: commit.author,
    };
    return [
      { ...request, day: commit.day - 1, kind: "opened" },
      { ...request, day: commit.day, kind: "merged" },
    ];
  });

const endDate = Date.UTC(2026, 11, 12);
const dayMs = 86_400_000;
const monthDay = new Intl.DateTimeFormat("zh-CN", {
  month: "numeric",
  day: "numeric",
  timeZone: "UTC",
});
export const dateLabel = (day: number) =>
  monthDay.format(endDate + (day - 89) * dayMs);
export const number = (value: number) => value.toLocaleString("zh-CN");

export function summarize(records: Commit[], requests: RequestEvent[] = []) {
  return records.reduce(
    (total, commit) => {
      total.count++;
      total.additions += commit.lines?.additions ?? 0;
      total.deletions += commit.lines?.deletions ?? 0;
      total.changed +=
        (commit.lines?.additions ?? 0) + (commit.lines?.deletions ?? 0);
      total.measured += Number(commit.lines !== null);
      return total;
    },
    {
      count: 0,
      additions: 0,
      deletions: 0,
      changed: 0,
      measured: 0,
      opened: requests.filter((event) => event.kind === "opened").length,
      merged: requests.filter((event) => event.kind === "merged").length,
    },
  );
}
export type Totals = ReturnType<typeof summarize>;

export function rankAuthors(records: Commit[], requests: RequestEvent[]) {
  return authors.flatMap((author) => {
    const entries = records.filter((commit) => commit.author === author);
    const events = requests.filter((event) => event.author === author);
    return entries.length || events.length
      ? [
          {
            author,
            records: entries,
            ...summarize(entries, events),
            repositories: new Set(
              [...entries, ...events].map((entry) => entry.repo),
            ).size,
          },
        ]
      : [];
  });
}

export const coverageLabels: Record<Coverage, string> = {
  complete: "已同步",
  partial: "缺少行数",
  denied: "读取受限",
};
