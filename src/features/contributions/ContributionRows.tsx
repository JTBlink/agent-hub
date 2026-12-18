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
import { RepositoryLink } from "./RepositoryLink";
import { WorkSummary } from "./WorkSummary";
import { AuthorRepositories } from "./ContributionAuthorRepos";
import { columns, labels, metricValue, tones, type MetricKey } from "./metrics";
import {
  commitChange,
  isCode,
  timeZone,
  type AuthorRow,
  type RepoRow,
  type ReportView,
  type View,
} from "./report";

export type Selection = { type: "author" | "repo"; key: string };
const views: View[] = ["overview", "repositories", "issues"];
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
  const { t, i18n } = useTranslation();
  const exact = new Intl.NumberFormat(i18n.language).format;
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<{ key: MetricKey; descending: boolean }>({
    key: "changed",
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
          : row.name + " " + (row.description ?? "")) + ` ${row.host}`
      )
        .toLowerCase()
        .includes(search),
    )
    .sort(
      (left, right) =>
        (sort.descending ? -1 : 1) * (left[sort.key] - right[sort.key]) ||
        right.additions - left.additions ||
        left.key.localeCompare(right.key),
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
                {view !== "issues" && (
                  <th scope="col">{t("contributions.sample")}</th>
                )}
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
                      <div className="flex items-start gap-1">
                        <button
                          type="button"
                          className="text-left font-medium hover:text-accent-light hover:underline"
                          onClick={(event) =>
                            select(
                              {
                                type: author ? "author" : "repo",
                                key: row.key,
                              },
                              event.currentTarget,
                            )
                          }
                        >
                          {"author" in row ? (
                            row.author.name
                          ) : (
                            <span
                              className="block max-w-64 truncate"
                              title={row.name}
                            >
                              {row.name}
                            </span>
                          )}
                          {"name" in row && row.description && (
                            <span
                              className="block max-w-64 truncate font-normal text-secondary"
                              title={row.description}
                            >
                              {row.description}
                            </span>
                          )}
                          {row.incomplete > 0 && (
                            <small className="block text-warning">
                              {t("contributions.status.partial")}
                            </small>
                          )}
                          <small className="block text-xs font-normal text-muted">
                            {"author" in row
                              ? row.author.login
                                ? `@${row.author.login} · ${row.host}`
                                : row.host
                              : `${row.host}${row.branch ? ` / ${row.branch}` : ""}`}
                          </small>
                        </button>
                        {"name" in row && (
                          <RepositoryLink host={row.host} name={row.name} />
                        )}
                      </div>
                    </td>
                    {view !== "issues" && (
                      <td>
                        <WorkSummary row={row} />
                      </td>
                    )}
                    {columns.map((key) => (
                      <td
                        key={key}
                        className={`numeric ${tones[key] ?? ""}`}
                        title={metricValue(row, key, exact) ?? undefined}
                      >
                        {metricValue(row, key, format) ?? "—"}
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
  const exact = new Intl.NumberFormat(i18n.language).format;
  const titleId = useId();
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    month: "short",
    day: "numeric",
    timeZone,
  });
  const entries = [...row.entries].sort((left, right) =>
    right.date.localeCompare(left.date),
  );
  const [kind, setKind] = useState<"commits" | "largest" | "requests">(
    "commits",
  );
  const commits = entries.filter(isCode);
  const largest =
    kind === "largest"
      ? commits
          .filter((entry) => (commitChange(entry) ?? 0) > 0)
          .sort((a, b) => commitChange(b)! - commitChange(a)!)
      : [];

  const reviews = entries.filter(({ kind }) => kind !== "commit");
  const visible = (
    kind === "requests" ? reviews : kind === "largest" ? largest : commits
  ).slice(0, 10);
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
        <h2
          className="truncate text-sm font-semibold"
          id={titleId}
          title={"author" in row ? undefined : row.name}
        >
          {"author" in row ? row.author.name : row.name}
          {row.incomplete > 0 && (
            <small className="block text-warning">
              {t("contributions.status.partial")}
            </small>
          )}
        </h2>
        {"name" in row && <RepositoryLink host={row.host} name={row.name} />}
      </header>
      <div className="min-h-0 flex-1 overflow-auto p-3">
        {"name" in row && row.description && (
          <p className="mb-1 break-words text-xs text-secondary">
            {row.description}
          </p>
        )}
        <p className="mb-3 text-xs text-muted">{row.host}</p>
        <p className="mb-2 text-xs text-muted">
          {t("contributions.opened", { request })} {format(row.opened)} ·{" "}
          {t("contributions.merged", { request })} {format(row.merged)}
        </p>
        <dl className="mb-3 grid grid-cols-3 gap-2">
          {columns.map((key) => (
            <div key={key}>
              <dt className="text-xs text-muted">
                {t(`contributions.${labels[key]}`, { request })}
              </dt>
              <dd
                className="text-sm font-semibold tabular-nums"
                title={metricValue(row, key, exact) ?? undefined}
              >
                {metricValue(row, key, format) ?? "—"}
              </dd>
            </div>
          ))}
        </dl>
        {"author" in row && (
          <AuthorRepositories
            entries={row.entries}
            request={request}
            format={format}
          />
        )}
        <SingleChoiceGroup
          label={t("contributions.details")}
          value={kind}
          onChange={setKind}
          options={[
            { value: "commits", label: t("contributions.commits") },
            { value: "largest", label: t("contributions.largest") },
            { value: "requests", label: request },
          ]}
        />
        {visible.length ? (
          <ul className="mt-2 divide-y divide-border-subtle">
            {visible.map((entry) => (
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
                  {entry.kind === "commit" && (
                    <div className="text-secondary tabular-nums">
                      {t("contributions.changed")}{" "}
                      {exact(commitChange(entry) ?? 0)} · +
                      {exact(entry.code?.additions ?? 0)} / −
                      {exact(entry.code?.deletions ?? 0)}
                      {!!entry.code?.tests && (
                        <>
                          {" "}
                          · {t("contributions.testLines")}{" "}
                          {exact(entry.code.tests)}
                        </>
                      )}
                      {entry.code?.partial && (
                        <> · {t("contributions.status.partial")}</>
                      )}
                    </div>
                  )}
                  <strong className="break-words font-medium">
                    {entry.title}
                  </strong>
                  <div className="truncate text-muted" title={entry.repo}>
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
