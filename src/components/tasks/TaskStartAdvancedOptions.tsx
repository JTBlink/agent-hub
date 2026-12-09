import { useTranslation } from "react-i18next";
import { ThemedSelect } from "../ThemedSelect";

export function TaskStartAdvancedOptions({
  showSession,
  session,
  sessionAvailable,
  sessions,
  newTree,
  branch,
  destination,
  name,
  locked,
  pathLocked,
  onSessionChange,
  onBranchChange,
  onDestinationChange,
  onNameChange,
}: {
  showSession: boolean;
  session: string;
  sessionAvailable: boolean;
  sessions: readonly { name: string; running: boolean }[];
  newTree: boolean;
  branch: string;
  destination: string;
  name: string;
  locked: boolean;
  pathLocked: boolean;
  onSessionChange: (value: string) => void;
  onBranchChange: (value: string) => void;
  onDestinationChange: (value: string) => void;
  onNameChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <details className="border-t border-border-subtle pt-3">
      <summary className="cursor-pointer text-xs text-muted">
        {t("tasks.launch.advanced")}
        {session && (
          <span className="ml-2 break-all text-secondary">{session}</span>
        )}
      </summary>
      <div className="mt-3 space-y-3">
        {showSession && (
          <label className="block space-y-1">
            <span>{t("tasks.launch.execution")}</span>
            <ThemedSelect
              aria-label={t("herdr.session")}
              value={session}
              disabled={locked}
              className="w-full"
              onChange={(event) => onSessionChange(event.target.value)}
            >
              <option value="">{t("tasks.launch.managedSession")}</option>
              {!sessionAvailable && (
                <option value={session} disabled>
                  {session} · {t("tasks.launch.unavailable")}
                </option>
              )}
              {sessions
                .filter((session) => session.running)
                .map((session) => (
                  <option key={session.name} value={session.name}>
                    {session.name}
                  </option>
                ))}
            </ThemedSelect>
          </label>
        )}

        {newTree && (
          <>
            <label className="block space-y-1 text-xs">
              {t("worktree.newBranch")}
              <input
                aria-label={t("worktree.newBranch")}
                className="app-input w-full"
                disabled={pathLocked}
                value={branch}
                onChange={(event) => onBranchChange(event.target.value)}
              />
            </label>
            <label className="block space-y-1 text-xs">
              {t("worktree.destination")}
              <input
                aria-label={t("worktree.destination")}
                className="app-input w-full"
                disabled={pathLocked}
                value={destination}
                onChange={(event) => onDestinationChange(event.target.value)}
              />
            </label>
          </>
        )}
        <label className="block space-y-1 text-xs">
          {t("settings.agentName")}
          <input
            aria-label={t("settings.agentName")}
            className="app-input w-full"
            maxLength={32}
            disabled={locked}
            value={name}
            onChange={(event) => onNameChange(event.target.value)}
          />
        </label>
      </div>
    </details>
  );
}
