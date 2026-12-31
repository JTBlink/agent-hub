import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  labels,
  metricValue,
  mergedRequestValue,
  tones,
  type MetricKey,
} from "./metrics";
import { SingleChoiceGroup } from "../../components/SingleChoiceGroup";
import {
  RepositoryDistribution,
  type DistributionMetric,
} from "./RepositoryDistribution";
import { RepositoryLink } from "./RepositoryLink";
import { byRepository, type Entry, type RepositoryShare } from "./report";

const shown: MetricKey[] = [
  "effective",
  "allFiles",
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
  const { t } = useTranslation();
  const headingId = useId();
  const [preferred, setPreferred] = useState<DistributionMetric>("effective");
  const shares = byRepository(entries);
  if (!shares.length) return null;
  const metrics: DistributionMetric[] = [
    "effective",
    "allFiles",
    "changed",
    "count",
    "merged",
    "tests",
    "vendor",
  ];
  const options = metrics
    .filter((metric) => shares.some((row) => row[metric] > 0))
    .map((value) => ({
      value,
      label:
        value === "merged"
          ? t("contributions.merged", { request })
          : t(`contributions.${labels[value]}`),
    }));
  const selected =
    options.find((option) => option.value === preferred) ?? options[0];
  const metric = selected.value;
  const ranked = shares.sort((a, b) => b[metric] - a[metric]);
  return (
    <section className="mb-3" aria-labelledby={headingId}>
      <div className="flex flex-wrap items-center justify-between gap-1 border-t border-border-subtle pt-2">
        <h3 id={headingId} className="text-xs font-semibold">
          {t("contributions.repositoryDistribution")}
        </h3>
        {options.length > 1 ? (
          <div className="min-w-0 overflow-x-auto">
            <SingleChoiceGroup
              label={t("contributions.repositoryDistribution")}
              options={options}
              value={metric}
              onChange={setPreferred}
            />
          </div>
        ) : (
          <span className="text-xs text-muted">{selected.label}</span>
        )}
      </div>
      <RepositoryDistribution
        key={metric}
        ranked={ranked}
        metric={metric}
        format={format}
        label={selected.label}
      />
      <RepositoryTable
        ranked={ranked}
        metric={metric}
        label={selected.label}
        request={request}
        format={format}
      />
    </section>
  );
}

function RepositoryTable({
  ranked,
  metric,
  label,
  request,
  format,
}: {
  ranked: RepositoryShare[];
  metric: DistributionMetric;
  label: string;
  request: string;
  format: (value: number) => string;
}) {
  const { t, i18n } = useTranslation();
  const exact = new Intl.NumberFormat(i18n.language).format;
  return (
    <div className="contribution-table-scroll" tabIndex={0}>
      <table className="contribution-table">
        <thead>
          <tr>
            <th scope="col">{t("contributions.repository")}</th>
            {(metric === "merged" || metric === "count") && (
              <th scope="col" className="numeric">
                {label}
              </th>
            )}
            {shown.map((key) => (
              <th key={key} scope="col" className="numeric">
                {t(`contributions.${labels[key]}`, { request })}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ranked.map((share) => (
            <tr key={share.key}>
              <td>
                <div className="flex max-w-40 items-center gap-1">
                  <span className="truncate" title={share.name}>
                    {share.name}
                  </span>
                  <RepositoryLink host={share.host} name={share.name} />
                </div>
              </td>
              {(metric === "merged" || metric === "count") && (
                <td className="numeric">
                  {metric === "merged"
                    ? mergedRequestValue(
                        share,
                        share.requestsReadable !== false,
                        exact,
                      )
                    : (metricValue(share, "count", exact) ?? "—")}
                </td>
              )}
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
  );
}
