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
import { ContributionActivity } from "./ContributionActivity";
import { AuthorRepositories } from "./ContributionAuthorRepos";
import { ContributionSyncNotes } from "./ContributionSyncNotes";
import {
  columns,
  labels,
  mergedRequestValue,
  metricValue,
  tones,
  type MetricKey,
} from "./metrics";
import {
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
                {people && (
                  <th scope="col" className="numeric">
                    {t("contributions.requestReference", { request })}
                  </th>
                )}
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
                          {author && row.incomplete > 0 && (
                            <small className="block text-warning">
                              {t("contributions.incompleteDiffs", {
                                count: row.incomplete,
                              })}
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
                        <div
                          className={
                            row.status === "complete"
                              ? "text-success"
                              : "text-warning"
                          }
                        >
                          {t(`contributions.status.${row.status}`)}
                          <ContributionSyncNotes row={row} request={request} />
                        </div>
                      )}
                    </td>
                    {people && (
                      <td className="numeric text-secondary">
                        {mergedRequestValue(
                          row,
                          data.requestCoverage.hosts.has(row.host),
                          exact,
                        )}
                      </td>
                    )}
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
  requestsReadable,
  close,
  format,
}: {
  row: RepoRow | AuthorRow;
  request: string;
  requestsReadable: boolean;
  close: () => void;
  format: (value: number) => string;
}) {
  const { t, i18n } = useTranslation();
  const exact = new Intl.NumberFormat(i18n.language).format;
  const titleId = useId();
  const repository = "name" in row ? row : undefined;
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
          {!repository && row.incomplete > 0 && (
            <small className="block text-warning">
              {t("contributions.incompleteDiffs", {
                count: row.incomplete,
              })}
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
        {repository && (
          <ContributionSyncNotes row={repository} request={request} />
        )}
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
        <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1 text-xs text-secondary">
          <span className="text-muted">
            {t("contributions.requestReference", { request })}
          </span>
          <strong className="font-medium tabular-nums">
            {mergedRequestValue(row, requestsReadable, exact)}
          </strong>
        </div>
        {"author" in row && (
          <AuthorRepositories
            entries={row.entries}
            request={request}
            format={format}
          />
        )}
        <ContributionActivity row={row} request={request} format={format} />
      </div>
    </aside>
  );
}
