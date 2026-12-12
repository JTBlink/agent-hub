import {
  ArrowDown,
  ArrowDownUp,
  ArrowLeft,
  ArrowUp,
  Search,
} from "lucide-react";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { SingleChoiceGroup } from "../../components/SingleChoiceGroup";
import {
  timeZone,
  type AuthorRow,
  type RepoRow,
  type ReportView,
  type Totals,
  type View,
} from "./report";

export type Selection = { type: "author" | "repo"; key: string };
type MetricKey = Exclude<keyof Totals, "measured">;
const views: View[] = ["overview", "repositories", "issues"];
const columns: MetricKey[] = [
  "count",
  "additions",
  "deletions",
  "changed",
  "opened",
  "merged",
];
const labels: Record<MetricKey, string> = {
  count: "commits",
  additions: "additions",
  deletions: "deletions",
  changed: "changed",
  opened: "opened",
  merged: "merged",
};

function metricValue(
  row: AuthorRow | RepoRow,
  key: MetricKey,
  format: (value: number) => string,
) {
  if (
    "commitsReadable" in row &&
    (key === "opened" || key === "merged"
      ? !row.requestsReadable
      : !row.commitsReadable)
  )
    return "—";
  if (key === "additions" || key === "deletions" || key === "changed") {
    if (row.count > 0 && !row.measured) return "—";
    if (key === "additions") return `+${format(row[key])}`;
    if (key === "deletions") return `−${format(row[key])}`;
  }
  return format(row[key]);
}

export function ContributionRows({
  data,
  view,
  onView,
  request,
  format,
  select,
}: {
  data: ReportView;
  view: View;
  onView: (view: View) => void;
  request: string;
  format: (value: number) => string;
  select: (selection: Selection, trigger: HTMLButtonElement) => void;
}) {
  const { t } = useTranslation();
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: MetricKey; descending: boolean }>({
    key: "count",
    descending: true,
  });
  const people = view === "overview";
  const search = query.trim().toLowerCase();
  const rows = (
    people
      ? data.authors
      : data.repos.filter(
          (row) => view !== "issues" || row.status !== "complete",
        )
  )
    .filter((row) =>
      (
        ("author" in row
          ? `${row.author.name} ${row.author.login ?? ""}`
          : row.name) + ` ${row.host}`
      )
        .toLowerCase()
        .includes(search),
    )
    .sort(
      (left, right) =>
        (sort.descending ? -1 : 1) * (left[sort.key] - right[sort.key]),
    );
  const names = {
    overview: t("contributions.byAuthor"),
    repositories: t("contributions.byRepository"),
    issues: t("contributions.issues"),
  };
  return (
    <section className="app-panel" aria-labelledby="contribution-rows-heading">
      <header className="flex flex-wrap items-center justify-between gap-2 p-3">
        <div className="flex items-center gap-2">
          <h2
            id="contribution-rows-heading"
            tabIndex={-1}
            className="text-sm font-semibold"
          >
            {t("contributions.details")}
          </h2>
          <span className="text-xs text-muted">{format(rows.length)}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SingleChoiceGroup
            label={t("contributions.details")}
            value={view}
            onChange={(next) => {
              setQuery("");
              onView(next);
            }}
            options={views.map((value) => ({ value, label: names[value] }))}
          />
          <label className="app-input flex items-center gap-1.5 px-2 text-xs">
            <Search size={14} aria-hidden="true" />
            <input
              type="search"
              className="min-w-0 bg-transparent outline-none"
              aria-label={t("contributions.search")}
              placeholder={t("contributions.search")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </label>
        </div>
      </header>
      {rows.length ? (
        <div
          className="contribution-table-scroll"
          tabIndex={0}
          aria-label={t("contributions.details")}
        >
          <table className="contribution-table">
            <thead>
              <tr>
                <th scope="col">
                  {t(
                    people
                      ? "contributions.author"
                      : "contributions.repository",
                  )}
                </th>
                {columns.map((key) => {
                  const active = sort.key === key;
                  const Icon = !active
                    ? ArrowDownUp
                    : sort.descending
                      ? ArrowDown
                      : ArrowUp;
                  return (
                    <th
                      key={key}
                      className="numeric"
                      scope="col"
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
                        className="inline-flex items-center gap-1 rounded-sm px-1"
                        onClick={() =>
                          setSort({
                            key,
                            descending: !active || !sort.descending,
                          })
                        }
                      >
                        {t(`contributions.${labels[key]}`, { request })}
                        <Icon size={11} aria-hidden="true" />
                      </button>
                    </th>
                  );
                })}
                <th scope="col">
                  {t(
                    people
                      ? "contributions.repositories"
                      : "contributions.syncStatus",
                  )}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const author = "author" in row ? row.author : undefined;
                return (
                  <tr key={row.key}>
                    <td>
                      <button
                        type="button"
                        className="text-left font-medium hover:text-accent-light hover:underline"
                        onClick={(event) =>
                          select(
                            { type: author ? "author" : "repo", key: row.key },
                            event.currentTarget,
                          )
                        }
                      >
                        {"author" in row ? row.author.name : row.name}
                        <small className="block text-xs font-normal text-muted">
                          {"author" in row
                            ? row.author.login
                              ? `@${row.author.login} · ${row.host}`
                              : row.host
                            : `${row.host}${row.branch ? ` / ${row.branch}` : ""}`}
                        </small>
                      </button>
                    </td>
                    {columns.map((key) => (
                      <td
                        key={key}
                        className={`numeric ${key === "additions" ? "text-success" : key === "deletions" ? "text-danger" : ""}`}
                      >
                        {metricValue(row, key, format)}
                      </td>
                    ))}
                    <td>
                      {"author" in row ? (
                        format(row.repositories)
                      ) : (
                        <span
                          className={
                            row.status === "complete"
                              ? "text-success"
                              : "text-warning"
                          }
                        >
                          {t(`contributions.status.${row.status}`)}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="border-t border-border-subtle p-5 text-center text-xs text-muted">
          {t("contributions.emptyRows")}
        </p>
      )}
    </section>
  );
}

export function ContributionDetail({
  row,
  request,
  close,
  format,
}: {
  row: RepoRow | AuthorRow;
  request: string;
  close: () => void;
  format: (value: number) => string;
}) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    month: "short",
    day: "numeric",
    timeZone,
  });
  const entries = [...row.entries].sort((left, right) =>
    right.date.localeCompare(left.date),
  );
  const commits = entries.filter(({ kind }) => kind === "commit").slice(0, 10);
  const reviews = entries.filter(({ kind }) => kind !== "commit").slice(0, 10);
  const [kind, setKind] = useState<"commits" | "requests">("commits");
  return (
    <aside
      className="app-panel contribution-detail"
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
        }
      }}
    >
      <header className="flex items-center gap-1 border-b border-border-subtle p-2">
        <button
          type="button"
          autoFocus
          className="app-button-ghost"
          aria-label={t("common.back")}
          onClick={close}
        >
          <ArrowLeft size={15} />
        </button>
        <h2 className="truncate text-sm font-semibold" id={titleId}>
          {"author" in row ? row.author.name : row.name}
        </h2>
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-3">
        <p className="mb-3 text-xs text-muted">{row.host}</p>
        <dl className="mb-3 grid grid-cols-3 gap-2">
          {columns.map((key) => (
            <div key={key}>
              <dt className="text-xs text-muted">
                {t(`contributions.${labels[key]}`, { request })}
              </dt>
              <dd className="text-sm font-semibold tabular-nums">
                {metricValue(row, key, format)}
              </dd>
            </div>
          ))}
        </dl>
        <SingleChoiceGroup
          label={t("contributions.details")}
          value={kind}
          onChange={setKind}
          options={[
            { value: "commits", label: t("contributions.commits") },
            { value: "requests", label: request },
          ]}
        />
        {(kind === "commits" ? commits : reviews).length ? (
          <ul className="mt-2 divide-y divide-border-subtle">
            {(kind === "commits" ? commits : reviews).map((entry) => (
              <li
                key={`${entry.key}/${entry.kind}/${entry.id}`}
                className="flex items-start gap-2 py-2 text-xs"
              >
                <code className="shrink-0 text-accent-light">
                  {entry.kind === "commit"
                    ? entry.id.slice(0, 7)
                    : `${request === "PR" ? "#" : "!"}${entry.id}`}
                </code>
                <div className="min-w-0 flex-1">
                  <strong className="break-words font-medium">
                    {entry.title}
                  </strong>
                  <div className="truncate text-muted">
                    {entry.kind === "commit"
                      ? entry.repo
                      : t(`contributions.${entry.kind}`, { request }) +
                        ` · ${entry.repo}`}
                  </div>
                </div>
                <time
                  dateTime={entry.date}
                  className="whitespace-nowrap text-muted"
                >
                  {dateFormat.format(Date.parse(entry.date))}
                </time>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-xs text-muted">
            {t("contributions.emptyRows")}
          </p>
        )}
      </div>
    </aside>
  );
}
