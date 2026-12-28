import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Monitor } from "lucide-react";
import { worktreeDirectoryName } from "../../../lib/worktreeApi";
import type { Machine } from "./api";
import {
  remoteScope,
  standaloneSpace,
  type RemoteLocation,
} from "./navigation";
import { useRemoteStates } from "./remoteState";
import { remoteSpacePresentation } from "./workspacePresentation";

export function RemoteWorkspaceRecovery({
  path,
  machines,
  session,
  onOpen,
  children,
}: {
  path: string;
  machines: readonly Machine[];
  session: string;
  onOpen: (target: RemoteLocation) => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const read = useRemoteStates();
  const name = worktreeDirectoryName(path);
  const matches = machines.flatMap((machine) => {
    if (!name || machine.state !== "connected") return [];
    const target = { machine, session };
    const { value, error } = read(remoteScope(target));
    if (!value || error) return [];
    return value.spaces.flatMap((space) => {
      if (space.id === standaloneSpace) return [];
      const { directory, label, repository } = remoteSpacePresentation(space, {
        standalone: t("herdr.remote.standalone"),
        unnamed: t("herdr.remote.unnamedSpace"),
      });
      // A matching folder name is a suggestion, never proof of project identity.
      const folder = repository?.checkout || directory;
      if (!folder || worktreeDirectoryName(folder) !== name) return [];
      return [
        <button
          type="button"
          key={JSON.stringify([machine.id, space.id])}
          className="app-button-secondary w-full min-w-0 justify-start text-xs"
          title={folder}
          onClick={() => onOpen({ ...target, space: space.id })}
        >
          <Monitor size={14} aria-hidden />
          <span className="truncate">
            {label} · {machine.name}
          </span>
        </button>,
      ];
    });
  });
  return matches.length ? (
    <div className="max-h-40 shrink-0 space-y-2 overflow-auto px-3 py-2 text-xs text-muted">
      <p>{t("herdr.openRemoteMatch")}</p>
      {matches}
    </div>
  ) : (
    children
  );
}
