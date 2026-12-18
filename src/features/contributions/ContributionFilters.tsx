import { FolderGit2, UsersRound, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ThemedSelect } from "../../components/ThemedSelect";
import type { ReportFilters } from "./report";
import { emptyFilters, type filterOptions } from "./useContributionFilters";

export function ContributionFilters({
  options,
  filters,
  onChange,
}: {
  options: ReturnType<typeof filterOptions>;
  filters: ReportFilters;
  onChange: (next: ReportFilters) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
      {(["authors", "repositories"] as const).map((key) => {
        const people = key === "authors";
        const Icon = people ? UsersRound : FolderGit2;
        const values = filters[key];
        const label = t(
          people ? "contributions.allAuthors" : "contributions.allRepositories",
        );
        return (
          <div key={key} className="min-w-0 w-60 max-w-full">
            <ThemedSelect
              multiple
              className="h-8 w-full px-2 text-xs"
              aria-label={label}
              value={values}
              leadingIcon={<Icon size={14} aria-hidden="true" />}
              valueBadge={
                values.length > 1 ? (
                  <span className="text-accent tabular-nums">
                    {values.length}
                  </span>
                ) : undefined
              }
              search={{
                placeholder: t(
                  people
                    ? "contributions.searchAuthors"
                    : "contributions.searchRepositories",
                ),
                clear: t("contributions.clearSearch"),
                noResults: t("contributions.emptyRows"),
              }}
              onChange={(next) => onChange({ ...filters, [key]: next })}
            >
              {[...options[key]].map(([value, name]) => (
                <option key={value} value={value}>
                  {name}
                </option>
              ))}
            </ThemedSelect>
          </div>
        );
      })}
      {(filters.authors.length > 0 || filters.repositories.length > 0) && (
        <button
          type="button"
          className="app-button-ghost h-8"
          onClick={() => onChange(emptyFilters)}
        >
          <X size={14} aria-hidden="true" />
          {t("contributions.clearFilters")}
        </button>
      )}
    </div>
  );
}
