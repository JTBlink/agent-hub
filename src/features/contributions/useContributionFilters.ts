import { useMemo, useState } from "react";
import {
  authorKey,
  filterReport,
  scopeReport,
  type Days,
  repositoryKey,
  type Report,
  type ReportFilters,
} from "./report";

export const emptyFilters: ReportFilters = { authors: [], repositories: [] };

/** Use the whole snapshot so changing the time range or another filter never hides a selection. */
export function filterOptions(report: Report) {
  const authors = new Map<string, string>();
  const repositories = new Map<string, string>();
  const targets = new Map<string, { host: string; name: string }>();
  for (const source of report.sources) {
    const { host } = source;
    const suffix = report.sources.length > 1 ? ` · ${host}` : "";
    for (const { repository, commits, requests } of source.repositories) {
      const key = repositoryKey(host, repository.id);
      repositories.set(key, repository.name + suffix);
      targets.set(key, { host, name: repository.name });
      for (const items of [commits, requests]) {
        for (const { author } of items ?? []) {
          const key = authorKey(host, author.id);
          if (authors.has(key)) continue;
          const login = author.login ? ` @${author.login}` : "";
          authors.set(key, author.name + login + suffix);
        }
      }
    }
  }
  const sorted = (values: Map<string, string>) =>
    new Map([...values].sort((a, b) => a[1].localeCompare(b[1])));
  return {
    authors: sorted(authors),
    repositories: sorted(repositories),
    targets,
  };
}

export function useContributionFilters(report: Report | undefined, days: Days) {
  const [selectedFilters, setFilters] = useState(emptyFilters);
  const options = useMemo(() => report && filterOptions(report), [report]);
  const filters = useMemo(
    () => ({
      authors: selectedFilters.authors.filter((key) =>
        options?.authors.has(key),
      ),
      repositories: selectedFilters.repositories.filter((key) =>
        options?.repositories.has(key),
      ),
    }),
    [selectedFilters, options],
  );
  const period = useMemo(
    () => report && filterReport(report, days),
    [report, days],
  );
  const data = useMemo(
    () => period && scopeReport(period, filters),
    [period, filters],
  );
  return { options, filters, data, setFilters };
}
