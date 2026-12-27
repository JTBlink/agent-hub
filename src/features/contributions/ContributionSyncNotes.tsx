import { useTranslation } from "react-i18next";
import { contributionNumber, type RepoRow } from "./report";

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
  const { t, i18n } = useTranslation();
  if (row.status === "complete") return null;

  const format = contributionNumber(i18n.language);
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
            value: format(row.incomplete),
          })}
        </li>
      )}
    </ul>
  );
}

export function ReportNotes({
  previousResult,
  diffCoverage,
}: {
  previousResult?: string;
  diffCoverage?: string | null;
}) {
  const { t } = useTranslation();
  return (
    <>
      <p className="text-xs text-muted">{t("contributions.codeScope")}</p>
      {previousResult && (
        <p className="text-xs text-warning">{previousResult}</p>
      )}
      {diffCoverage && <p className="text-xs text-warning">{diffCoverage}</p>}
    </>
  );
}
