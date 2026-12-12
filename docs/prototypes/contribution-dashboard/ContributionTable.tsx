import {
  ArrowDown,
  ArrowDownUp,
  ArrowUp,
  ChevronRight,
  FolderGit2,
  Search,
  UsersRound,
  X,
} from "lucide-react";
import { useState } from "react";
import { PlatformIcon } from "./DashboardPanels";
import {
  coverageLabels,
  dateLabel,
  number,
  rankAuthors,
  requestLabel,
  summarize,
  type Author,
  type Commit,
  type Repository,
  type Platform,
  type RequestEvent,
  type Totals,
} from "./demo";

export type View = "authors" | "repositories";
export type Detail = { author: Author } | { repo: Repository };
type SortKey =
  | "count"
  | "additions"
  | "deletions"
  | "changed"
  | "opened"
  | "merged"
  | "repositories";
const sortableFields: { key: SortKey; label: string }[] = [
  { key: "count", label: "提交数" },
  { key: "additions", label: "新增行" },
  { key: "deletions", label: "删除行" },
  { key: "changed", label: "变动行" },
  { key: "opened", label: "发起" },
  { key: "merged", label: "合并" },
  { key: "repositories", label: "涉及仓库" },
];

export function AuthorAvatar({ author }: { author: Author }) {
  return (
    <span
      className="author-avatar"
      data-color={author.color}
      aria-hidden="true"
    >
      {author.name.slice(0, 1)}
    </span>
  );
}

export function LineValues({
  totals,
  showChanged = false,
}: {
  totals: Totals;
  showChanged?: boolean;
}) {
  return (
    <>
      <td
        className="line-additions numeric"
        title={
          totals.measured < totals.count
            ? `已覆盖 ${totals.measured} / ${totals.count} 条提交`
            : undefined
        }
      >
        {totals.measured ? `+${number(totals.additions)}` : "—"}
      </td>
      <td
        className="line-deletions numeric"
        title={
          totals.measured < totals.count
            ? `已覆盖 ${totals.measured} / ${totals.count} 条提交`
            : undefined
        }
      >
        {totals.measured ? `−${number(totals.deletions)}` : "—"}
      </td>
      {showChanged && (
        <td
          className="numeric"
          title={
            totals.measured < totals.count
              ? `已覆盖 ${totals.measured} / ${totals.count} 条提交`
              : undefined
          }
        >
          {totals.measured ? number(totals.changed) : "—"}
        </td>
      )}
    </>
  );
}

function AuthorRows({
  rows,
  openDetail,
  highest,
}: {
  rows: ReturnType<typeof rankAuthors>;
  openDetail: (detail: Detail, trigger: HTMLButtonElement) => void;
  highest: number;
}) {
  return rows.map((row) => (
    <tr key={row.author.account}>
      <td>
        <button
          className="row-name"
          type="button"
          onClick={(event) =>
            openDetail({ author: row.author }, event.currentTarget)
          }
        >
          <AuthorAvatar author={row.author} />
          <span>
            <strong>{row.author.name}</strong>
            <small>@{row.author.account}</small>
          </span>
        </button>
      </td>
      <td className="numeric">
        <div className="count-cell">
          <span className="count-meter" aria-hidden="true">
            <i style={{ width: `${(row.count / highest) * 100}%` }} />
          </span>
          <strong>{number(row.count)}</strong>
        </div>
      </td>
      <LineValues totals={row} showChanged />
      <td className="numeric">{number(row.opened)}</td>
      <td className="numeric">{number(row.merged)}</td>
      <td className="numeric">
        <FolderGit2 className="repo-cell-icon" size={14} />
        {row.repositories}
      </td>
      <td className="last-activity">
        {row.records.length ? dateLabel(row.records[0].day) : "—"}
      </td>
    </tr>
  ));
}

function RepositoryRows({
  repos,
  records,
  requests,
  openDetail,
}: {
  repos: Repository[];
  records: Commit[];
  requests: RequestEvent[];
  openDetail: (detail: Detail, trigger: HTMLButtonElement) => void;
}) {
  return repos.map((repo) => {
    const totals = summarize(
      records.filter((commit) => commit.repo === repo),
      requests.filter((event) => event.repo === repo),
    );
    const readable = repo.coverage !== "denied";
    return (
      <tr key={repo.name}>
        <td>
          <button
            className="row-name"
            type="button"
            onClick={(event) => openDetail({ repo }, event.currentTarget)}
          >
            <span className="repo-icon">
              <PlatformIcon platform={repo.platform} />
            </span>
            <span>
              <strong>{repo.name}</strong>
              <small>
                {repo.platform} / {repo.branch}
              </small>
            </span>
          </button>
        </td>
        <td className="numeric">
          {repo.coverage === "denied" ? "—" : number(totals.count)}
        </td>
        <LineValues totals={totals} showChanged />
        <td className="numeric">{readable ? number(totals.opened) : "—"}</td>
        <td className="numeric">{readable ? number(totals.merged) : "—"}</td>
        <td>
          <span className={`repo-status ${repo.coverage}`}>
            <i />
            {coverageLabels[repo.coverage]}
          </span>
        </td>
      </tr>
    );
  });
}

export function ContributionTable({
  platform,
  view,
  issuesOnly,
  records,
  requests,
  repos,
  onView,
  openDetail,
}: {
  platform: Platform;
  view: View;
  issuesOnly: boolean;
  records: Commit[];
  requests: RequestEvent[];
  repos: Repository[];
  onView: (view: View) => void;
  openDetail: (detail: Detail, trigger: HTMLButtonElement) => void;
}) {
  const [queries, setQueries] = useState<Record<string, string>>({});
  const queryKey = issuesOnly ? "issues" : view;
  const query = queries[queryKey] ?? "";
  const setQuery = (value: string) =>
    setQueries((current) => ({ ...current, [queryKey]: value }));
  const [sort, setSort] = useState<{ field: SortKey; descending: boolean }>({
    field: "count",
    descending: true,
  });
  const search = query.trim().toLowerCase();
  const people = rankAuthors(records, requests);
  const highest = Math.max(1, ...people.map((row) => row.count));
  const rows = people
    .filter(({ author }) => `${author.name} ${author.account}`.includes(search))
    .sort(
      (left, right) =>
        (sort.descending ? -1 : 1) * (left[sort.field] - right[sort.field]),
    );
  const shownRepos = repos.filter(
    (repo) =>
      (!issuesOnly || repo.coverage !== "complete") &&
      repo.name.includes(search),
  );
  const fields = sortableFields.map(({ key, label }) => ({
    key,
    label:
      key === "opened" || key === "merged"
        ? `${label} ${requestLabel(platform)}`
        : label,
  }));
  const authorView = view === "authors";
  const visible = authorView ? rows.length : shownRepos.length;
  const unit = authorView ? "位作者" : "个仓库";
  return (
    <section
      className="panel contributions"
      id="contribution-list"
      aria-labelledby="contributions-heading"
    >
      <div className="panel-head contribution-head">
        <div className="contribution-title">
          <h2 id="contributions-heading" tabIndex={-1}>
            贡献明细
          </h2>
          <span>
            {visible} {unit}
          </span>
        </div>
        <div className="table-tools">
          <div className="segmented" role="group" aria-label="汇总维度">
            <button
              type="button"
              aria-pressed={authorView}
              onClick={() => onView("authors")}
            >
              <UsersRound size={14} />
              按作者
            </button>
            <button
              type="button"
              aria-pressed={!authorView}
              onClick={() => onView("repositories")}
            >
              <FolderGit2 size={14} />
              按仓库
            </button>
          </div>
          <label className="search">
            <Search size={15} />
            <input
              type="search"
              aria-label={authorView ? "搜索作者" : "搜索仓库"}
              placeholder={authorView ? "搜索作者" : "搜索仓库"}
              value={query}
              onChange={(event) => setQuery(event.currentTarget.value)}
            />
          </label>
        </div>
      </div>
      {issuesOnly && (
        <div className="issue-filter">
          <button
            type="button"
            onClick={() => onView("repositories")}
            aria-label="清除同步问题筛选"
          >
            有同步问题 <X size={13} />
          </button>
        </div>
      )}
      {visible ? (
        <div className="table-scroll" tabIndex={0} aria-label="贡献明细表">
          <table>
            <thead>
              <tr>
                <th scope="col">{authorView ? "作者" : "仓库"}</th>
                {authorView
                  ? fields.map(({ key, label }) => {
                      const active = sort.field === key;
                      const SortIcon = active
                        ? sort.descending
                          ? ArrowDown
                          : ArrowUp
                        : ArrowDownUp;
                      return (
                        <th
                          scope="col"
                          key={key}
                          className="numeric"
                          aria-sort={
                            active
                              ? sort.descending
                                ? "descending"
                                : "ascending"
                              : undefined
                          }
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setSort({
                                field: key,
                                descending: !active || !sort.descending,
                              })
                            }
                          >
                            {label}
                            <SortIcon size={12} />
                          </button>
                        </th>
                      );
                    })
                  : fields
                      .filter(({ key }) => key !== "repositories")
                      .map(({ key, label }) => (
                        <th key={key} scope="col" className="numeric">
                          {label}
                        </th>
                      ))}
                <th scope="col">{authorView ? "最近提交" : "同步状态"}</th>
              </tr>
            </thead>
            <tbody>
              {authorView ? (
                <AuthorRows
                  rows={rows}
                  openDetail={openDetail}
                  highest={highest}
                />
              ) : (
                <RepositoryRows
                  repos={shownRepos}
                  records={records}
                  requests={requests}
                  openDetail={openDetail}
                />
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="empty">
          {search ? "没有符合搜索条件的结果" : "当前范围暂无记录"}
          {search && (
            <button
              type="button"
              className="panel-link"
              onClick={() => setQuery("")}
            >
              清除搜索
              <ChevronRight size={14} />
            </button>
          )}
        </div>
      )}
    </section>
  );
}
