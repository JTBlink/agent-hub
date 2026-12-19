import { useId } from "react";
import { useTranslation } from "react-i18next";
import { labels, metricValue, tones, type MetricKey } from "./metrics";
import { RepositoryLink } from "./RepositoryLink";
import { byRepository, type Entry } from "./report";

const shown: MetricKey[] = [
  "changed",
  "additions",
  "deletions",
  "tests",
  "vendor",
];

/** One person's contribution split by repository, so a large total can be traced to its source. */
export function AuthorRepositories({
  entries,
  request,
  format,
}: {
  entries: Entry[];
  request: string;
  format: (value: number) => string;
}) {
  const { t, i18n } = useTranslation();
  const headingId = useId();
  const exact = new Intl.NumberFormat(i18n.language).format;
  const shares = byRepository(entries);
  if (!shares.length) return null;
  return (
    <section className="mb-3" aria-labelledby={headingId}>
      <h3 id={headingId} className="mb-1 text-xs font-medium text-secondary">
        {t("contributions.byRepository")}
      </h3>
      <div className="contribution-table-scroll" tabIndex={0}>
        <table className="contribution-table">
          <thead>
            <tr>
              <th scope="col">{t("contributions.repository")}</th>
              {shown.map((key) => (
                <th key={key} scope="col" className="numeric">
                  {t(`contributions.${labels[key]}`, { request })}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shares.map((share) => (
              <tr key={share.key}>
                <td>
                  <div className="flex max-w-40 items-center gap-1">
                    <span className="truncate" title={share.name}>
                      {share.name}
                    </span>
                    <RepositoryLink host={share.host} name={share.name} />
                  </div>
                </td>
                {shown.map((key) => (
                  <td
                    key={key}
                    className={`numeric ${tones[key] ?? ""}`}
                    title={metricValue(share, key, exact) ?? undefined}
                  >
                    {metricValue(share, key, format) ?? "—"}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
