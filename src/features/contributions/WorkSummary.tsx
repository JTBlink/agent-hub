import { RepositoryLink } from "./RepositoryLink";
import { useTranslation } from "react-i18next";
import {
  commitChange,
  type AuthorRow,
  type RepoRow,
  type Entry,
} from "./report";

/** Show the biggest change and how much the two largest commits explain. */
export function WorkSummary({
  row,
  format,
}: {
  row: AuthorRow | RepoRow;
  format: (value: number) => string;
}) {
  const { t, i18n } = useTranslation();
  let largest: Entry | undefined;
  let first = 0,
    second = 0;
  for (const entry of row.entries) {
    const size = commitChange(entry) ?? 0;
    if (size > first) {
      second = first;
      first = size;
      largest = entry;
    } else if (size > second) second = size;
  }
  if (!largest) return <>—</>;
  return (
    <div className="w-64">
      <div className="truncate" title={largest.title}>
        {largest.title}
      </div>
      <div className="flex items-center gap-1 text-muted">
        <span className="truncate" title={largest.repo}>
          {largest.repo.split("/").pop()} · {largest.id.slice(0, 7)} ·{" "}
          {format(first)}
        </span>
        {"author" in row && (
          <RepositoryLink host={largest.host} name={largest.repo} />
        )}
      </div>
      {row.count > 2 && !row.incomplete && (
        <div className="text-muted">
          {t("contributions.topTwo", {
            share: ((first + second) / row.changed).toLocaleString(
              i18n.language,
              { style: "percent", maximumFractionDigits: 1 },
            ),
          })}
        </div>
      )}
    </div>
  );
}
