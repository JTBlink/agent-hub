import { RemoteWorkspaceRecovery } from "../remote/RemoteWorkspaceRecovery";
import type { ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import { WorkspaceUnavailable } from "../../../components/worktree/WorkspaceUnavailable";
import type { useHerdrSnapshot } from "../hooks/useHerdrSnapshot";

export function HerdrSidebarStatus({
  source,
  notice,
  unavailable,
  recovery,
}: {
  source: Pick<
    ReturnType<typeof useHerdrSnapshot>,
    "inventory" | "snapshot" | "loading" | "error" | "refresh"
  >;
  notice: string;
  recovery?: Omit<
    ComponentProps<typeof RemoteWorkspaceRecovery>,
    "path" | "children"
  >;
  unavailable?: Omit<ComponentProps<typeof WorkspaceUnavailable>, "compact">;
}) {
  const { t } = useTranslation();
  const { inventory, snapshot, loading, error, refresh } = source;
  return (
    <>
      {(!inventory || (!snapshot && loading)) && !error && (
        <p role="status" className="p-3 text-xs text-muted">
          {t("common.loading")}
        </p>
      )}
      {unavailable && unavailable.missing && recovery ? (
        <RemoteWorkspaceRecovery {...recovery} path={unavailable.path}>
          <WorkspaceUnavailable compact {...unavailable} />
        </RemoteWorkspaceRecovery>
      ) : unavailable ? (
        <WorkspaceUnavailable compact {...unavailable} />
      ) : (
        (notice || error) && (
          <div role="status" className="shrink-0 px-3 py-2 text-xs text-muted">
            {notice || t("herdr.sessionUnavailable")}
            <button className="app-button-ghost ml-1" onClick={refresh}>
              {t("common.retry")}
            </button>
          </div>
        )
      )}
      {inventory?.installed &&
        !inventory.sessions.some((session) => session.running) && (
          <p className="p-3 text-xs text-muted">
            {t("herdr.noRunningSessions")}
          </p>
        )}
    </>
  );
}
