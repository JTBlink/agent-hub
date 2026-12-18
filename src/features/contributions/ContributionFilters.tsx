import { FolderGit2, UsersRound, X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { SingleChoiceGroup } from "../../components/SingleChoiceGroup";
import { ThemedSelect } from "../../components/ThemedSelect";
import { useRepositoryAction } from "./useRepositoryAction";
import type { ReportFilters, RepositoryScope } from "./report";
import { emptyFilters, type filterOptions } from "./useContributionFilters";

export function ContributionFilters({
  scope,
  onScopeChange,
  options,
  filters,
  onChange,
}: {
  scope?: RepositoryScope;
  onScopeChange: (scope: RepositoryScope) => void;
  options: ReturnType<typeof filterOptions>;
  filters: ReportFilters;
  onChange: (next: ReportFilters) => void;
}) {
  const { t } = useTranslation();
  const repositoryAction = useRepositoryAction();
  const actionFor = (key: string) => {
    const target = options.targets.get(key);
    return target && repositoryAction(target.host, target.name);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-secondary">
      {scope && (
        <SingleChoiceGroup<RepositoryScope>
          label={t("contributions.repositoryScope")}
          value={scope}
          onChange={onScopeChange}
          options={[
            { value: "member", label: t("contributions.memberOption") },
            { value: "accessible", label: t("contributions.accessibleOption") },
          ]}
        />
      )}
      {(["authors", "repositories"] as const).map((key) => {
        const people = key === "authors";
        const Icon = people ? UsersRound : FolderGit2;
        const values = filters[key];
        const label = t(
          people ? "contributions.allAuthors" : "contributions.allRepositories",
        );
        return (
          <div key={key} className="min-w-0 max-w-60 flex-[1_1_9rem]">
            <ThemedSelect
              multiple
              optionAction={people ? undefined : actionFor}
              singleLineOptions={!people}
              fitContent={!people}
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
