import { UserRound } from "lucide-react";
import { useTranslation } from "react-i18next";
import { taskPlatforms } from "@app/platforms";
import type { TaskProvider } from "../../lib/tauri";
import { RepositoryPlatformIcon } from "../RepositoryPlatformIcon";
import { usePlatformAccounts } from "./usePlatformAccounts";
import { cn } from "../../utils";

export type PlatformIdentity = {
  provider: TaskProvider;
  host: string;
  username: string;
};

const identityKey = ({ provider, host, username }: PlatformIdentity) =>
  JSON.stringify([provider, host, username]);

/** Reusable account-management entry with current CLI identities. */
export function PlatformAccountButton({
  provider,
  refreshKey,
  taskIdentities = [],
  compact,
  onClick,
}: {
  provider: TaskProvider | "all";
  refreshKey: number;
  taskIdentities?: PlatformIdentity[];
  compact?: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  const { accounts: detected } = usePlatformAccounts(refreshKey);
  const accounts = [
    ...new Map(
      [...detected, ...taskIdentities].map((account) => [
        identityKey(account),
        account,
      ]),
    ).values(),
  ].filter((account) => provider === "all" || account.provider === provider);
  const description = accounts
    .map(
      (account) =>
        `${taskPlatforms.find((platform) => platform.id === account.provider)?.label ?? account.provider} · ${account.host} · @${account.username}`,
    )
    .join("\n");
  return (
    <button
      type="button"
      className={cn(
        "app-button-ghost h-7 min-w-0 gap-1.5",
        compact
          ? "max-w-[clamp(5.5rem,18cqw,15rem)] px-1"
          : "max-w-[20vw] px-2",
      )}
      title={
        description
          ? `${t("tasks.accounts")}\n${description}`
          : t("tasks.accounts")
      }
      aria-label={t("tasks.accounts")}
      aria-description={description || undefined}
      aria-haspopup="dialog"
      onClick={onClick}
    >
      {accounts.length ? (
        <>
          {accounts.slice(0, 2).map((account) => (
            <span
              key={identityKey(account)}
              className="inline-flex min-w-0 items-center gap-1.5"
            >
              <RepositoryPlatformIcon
                providers={[account.provider]}
                fallbackLabel={t("tasks.provider")}
              />
              <span className="truncate">@{account.username}</span>
            </span>
          ))}
          {accounts.length > 2 && (
            <span className="shrink-0 tabular-nums">
              +{accounts.length - 2}
            </span>
          )}
        </>
      ) : (
        <>
          <UserRound size={15} className="shrink-0" aria-hidden="true" />
          {!compact && <span className="truncate">{t("tasks.accounts")}</span>}
        </>
      )}
    </button>
  );
}
