import { useContext, useLayoutEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { resolveRemoteMachineUrl } from "@app/herdr";
import { useApp } from "../../context/AppContext";
import { useActiveWorkspace } from "../../hooks/useActiveWorkspace";
import { useWorktreePreviews } from "../../hooks/worktreePreviewsContext";
import { WorkspaceFilesContext } from "../../hooks/useWorkspaceFiles";
import { worktreeUrl } from "../../lib/worktreeApi";
import type { FleetMachine } from "./api";

export function useFleetTerminal(source: string) {
  const navigate = useNavigate();
  const workspace = useContext(WorkspaceFilesContext);
  const previews = useWorktreePreviews();
  const { project, path } = useActiveWorkspace(useApp().projects);
  const location = useLocation();
  const request = useRef<symbol | null>(null);
  const [status, setStatus] = useState<{
    location: typeof location;
    opening?: string;
    failed?: string;
  }>();
  const current = status?.location === location ? status : undefined;

  useLayoutEffect(
    () => () => {
      request.current = null;
    },
    [location, source],
  );

  async function open(machine: FleetMachine) {
    if (machine.connection !== "online" || current?.opening === machine.id)
      return;
    const token = Symbol();
    request.current = token;
    if (machine.local) {
      if (!project || !path) {
        setStatus({ location, failed: machine.id });
        return;
      }
      const scope = JSON.stringify([project.id, path]);
      previews?.select(null);
      workspace?.setFiles((files) =>
        files[scope]?.shown
          ? { ...files, [scope]: { ...files[scope], shown: false } }
          : files,
      );
      void navigate(worktreeUrl(project.id, path));
      return;
    }
    setStatus({ location, opening: machine.id });
    const url = await resolveRemoteMachineUrl(source, machine.id).catch(
      () => undefined,
    );
    if (token !== request.current) return;
    if (url) void navigate(url);
    else setStatus({ location, failed: machine.id });
  }

  return { open, opening: current?.opening, failed: current?.failed };
}
