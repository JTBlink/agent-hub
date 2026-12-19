import { useTranslation } from "react-i18next";
import type { RepoRow } from "./report";

export function ContributionFailure({ failure }: { failure: string | null }) {
  const { t } = useTranslation();
  return t(`contributions.failure.${failure}`, {
    defaultValue: t("contributions.failure.other"),
  });
}

export function ContributionSyncNotes({
  row,
  request,
}: {
  row: RepoRow;
  request: string;
}) {
  const { t } = useTranslation();
  if (row.status === "complete") return null;

  return (
    <ul className="mt-1 space-y-0.5 text-xs text-warning">
      {!row.commitsReadable && <li>{t("contributions.unreadableCommits")}</li>}
      {!row.requestsReadable && (
        <li>{t("contributions.unreadableRequests", { request })}</li>
      )}
      {row.failure && (
        <li>
          <ContributionFailure failure={row.failure} />
        </li>
      )}
      {row.incomplete > 0 && (
        <li>
          {t("contributions.incompleteDiffs", {
            count: row.incomplete,
          })}
        </li>
      )}
    </ul>
  );
}
