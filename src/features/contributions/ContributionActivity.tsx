import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SingleChoiceGroup } from "../../components/SingleChoiceGroup";
import {
  commitChange,
  isCode,
  timeZone,
  vendorChange,
  type AuthorRow,
  type Entry,
  type RepoRow,
} from "./report";

type ActivityKind = "commits" | "largest" | "vendor" | "requests";
const pageSize = 10;
const largeInitialLines = 10_000;

function activityEntries(entries: Entry[], kind: ActivityKind) {
  switch (kind) {
    case "requests":
      return entries.filter((entry) => entry.kind !== "commit");
    case "commits":
      return entries.filter(isCode);
    case "vendor":
    case "largest": {
      const change = kind === "vendor" ? vendorChange : commitChange;
      return entries
        .filter((entry) => (change(entry) ?? 0) > 0)
        .sort((a, b) => change(b)! - change(a)!);
    }
  }
}

export function ContributionActivity({
  row,
  request,
  format,
}: {
  row: RepoRow | AuthorRow;
  request: string;
  format: (value: number) => string;
}) {
  const { t, i18n } = useTranslation();
  const dateFormat = new Intl.DateTimeFormat(i18n.language, {
    month: "short",
    day: "numeric",
    timeZone,
  });
  const [kind, setKind] = useState<ActivityKind>(
    row.changed || row.tests
      ? "commits"
      : row.vendor
        ? "vendor"
        : row.merged
          ? "requests"
          : "commits",
  );
  const entries = [...row.entries].sort((left, right) =>
    right.date.localeCompare(left.date),
  );
  const [limit, setLimit] = useState(pageSize);
  const matches = activityEntries(entries, kind);
  const visible = matches.slice(0, limit);
  return (
    <>
      <div className="overflow-x-auto">
        <SingleChoiceGroup
          label={t("contributions.details")}
          value={kind}
          onChange={(next) => {
            setKind(next);
            setLimit(pageSize);
          }}
          options={[
            { value: "commits", label: t("contributions.commits") },
            { value: "largest", label: t("contributions.largest") },
            { value: "vendor", label: t("contributions.vendor") },
            { value: "requests", label: request },
          ]}
        />
      </div>
      {visible.length ? (
        <ul className="mt-2 divide-y divide-border-subtle">
          {visible.map((entry) => (
            <ActivityItem
              key={`${entry.key}/${entry.kind}/${entry.id}`}
              entry={entry}
              vendor={kind === "vendor"}
              request={request}
              format={format}
              dateFormat={dateFormat}
            />
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-xs text-muted">
          {t("contributions.emptyRows")}
        </p>
      )}
      {kind === "vendor" && matches.length > limit && (
        <button
          type="button"
          className="app-button-ghost mt-2 text-xs text-accent-light"
          onClick={() => setLimit(limit + pageSize)}
        >
          {t("contributions.moreCommits", {
            count: Math.min(pageSize, matches.length - limit),
          })}
        </button>
      )}
    </>
  );
}

function ActivityItem({
  entry,
  vendor,
  request,
  format,
  dateFormat,
}: {
  entry: Entry;
  vendor: boolean;
  request: string;
  format: (value: number) => string;
  dateFormat: Intl.DateTimeFormat;
}) {
  const { t } = useTranslation();
  const lines = vendor ? entry.vendor : entry.code;
  const incomplete = !entry.code || entry.code.partial;
  return (
    <li className="flex items-start gap-2 py-2 text-xs">
      <code className="shrink-0 text-accent-light">
        {entry.kind === "commit"
          ? entry.id.slice(0, 7)
          : `${request === "PR" ? "#" : "!"}${entry.id}`}
      </code>
      <div className="min-w-0 flex-1">
        {entry.kind === "commit" && lines && (
          <div className="text-secondary tabular-nums">
            {t(vendor ? "contributions.vendor" : "contributions.changed")}{" "}
            {vendor && incomplete && "≈"}
            {format(lines.additions + lines.deletions)} · +
            {format(lines.additions)} / −{format(lines.deletions)}
            {!vendor && !!entry.code?.tests && (
              <>
                {" "}
                · {t("contributions.testLines")} {format(entry.code.tests)}
              </>
            )}
            {!vendor &&
              entry.is_root &&
              (commitChange(entry) ?? 0) >= largeInitialLines && (
                <span className="ml-2 text-accent-light">
                  {t("contributions.largeInitialCommit")}
                </span>
              )}
            {incomplete && (
              <> · {t("contributions.incompleteDiffs", { value: format(1) })}</>
            )}
          </div>
        )}
        {entry.repositoryOnly && (
          <span className="me-2 text-secondary">
            {t("contributions.repositoryOnly")}
          </span>
        )}
        <strong className="break-words font-medium">{entry.title}</strong>
        <div className="truncate text-muted" title={entry.repo}>
          {entry.kind === "commit"
            ? entry.repo
            : t(`contributions.${entry.kind}`, { request }) +
              ` · ${entry.repo}`}
        </div>
      </div>
      <time dateTime={entry.date} className="whitespace-nowrap text-muted">
        {dateFormat.format(Date.parse(entry.date))}
      </time>
    </li>
  );
}
