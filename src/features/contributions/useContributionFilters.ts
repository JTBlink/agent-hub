import type { Inventories } from "./api";
import { useMemo, useState } from "react";
import {
  authorKey,
  filterReport,
  initialCommitFilter,
  isRepositoryTransfer,
  scopeReport,
  type Period,
  repositoryKey,
  type Report,
  type ReportFilters,
} from "./report";

export const emptyFilters: ReportFilters = { authors: [], repositories: [] };

/** Use the whole snapshot so changing the time range or another filter never hides a selection. */
export function filterOptions(report?: Report, inventories: Inventories = {}) {
  const authors = new Map<string, string>();
  const repositories = new Map<string, string>();
  const targets = new Map<string, { host: string; name: string }>();
  const sources = report?.sources ?? [];
  const isInitial = initialCommitFilter(sources);
  const hosts = new Set([
    ...sources.map((source) => source.host),
    ...Object.keys(inventories),
  ]);
  const suffix = (host: string) => (hosts.size > 1 ? ` · ${host}` : "");
  const addRepository = (host: string, repo: { id: number; name: string }) => {
    const key = repositoryKey(host, repo.id);
    repositories.set(key, repo.name + suffix(host));
    targets.set(key, { host, name: repo.name });
  };
  for (const { host, repositories: activities } of sources) {
    for (const { repository, commits, requests } of activities) {
      addRepository(host, repository);
      for (const items of [commits, requests]) {
        for (const item of items ?? []) {
          const { author, title } = item;
          const key = authorKey(host, author.id);
          if (
            authors.has(key) ||
            ("sha" in item && isInitial(item)) ||
            isRepositoryTransfer(title)
          )
            continue;
          const login = author.login ? ` @${author.login}` : "";
          authors.set(key, author.name + login + suffix(host));
        }
      }
    }
  }
  for (const [host, list] of Object.entries(inventories)) {
    for (const repo of list) addRepository(host, repo);
  }
  const sorted = (values: Map<string, string>) =>
    new Map([...values].sort((a, b) => a[1].localeCompare(b[1])));
  return {
    authors: sorted(authors),
    repositories: sorted(repositories),
    targets,
  };
}

export function useContributionFilters(
  report: Report | undefined,
  range: Period,
  inventories?: Inventories,
) {
  const [selectedFilters, setFilters] = useState(emptyFilters);
  const options = useMemo(
    () => filterOptions(report, inventories),
    [report, inventories],
  );
  const filters = useMemo(
    () => ({
      authors: selectedFilters.authors.filter((key) =>
        options.authors.has(key),
      ),
      repositories: selectedFilters.repositories.filter((key) =>
        options.repositories.has(key),
      ),
    }),
    [selectedFilters, options],
  );
  const period = useMemo(
    () => report && filterReport(report, range),
    [report, range],
  );
  const data = useMemo(
    () => period && scopeReport(period, filters),
    [period, filters],
  );
  return { options, filters, data, setFilters };
}
