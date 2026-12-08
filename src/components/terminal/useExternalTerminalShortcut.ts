import { invoke } from "@tauri-apps/api/core";
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { getErrorMessage } from "../../lib/error";
import type { TerminalQuickLaunch } from "../../lib/terminalApi";
import {
  terminalLaunchFor,
  type ToolbarEntry,
} from "../../lib/terminalToolbar";
import {
  listenWorkspaceEvent,
  workspaceWindowLabel,
} from "../../lib/workspaceWindow";
import { projectWorkspaceRoute, worktreeUrl } from "../../lib/worktreeApi";

interface Request {
  id: string;
  project_id: string;
  path: string;
  entry: ToolbarEntry;
}

export function useExternalTerminalShortcut(
  ready: boolean,
  path: string | undefined,
  launch: (entry: ToolbarEntry, request: TerminalQuickLaunch) => Promise<void>,
  onError: (message: string) => void,
) {
  const [request, setRequest] = useState<Request | null>(null);
  const pending = useRef(false);
  const navigate = useNavigate();
  const location = useLocation();
  const handled = useRef<string | undefined>(undefined);
  const routed = useRef<{ requestId: string; from: string } | undefined>(
    undefined,
  );
  const claimed = useRef(false);
  const callbacks = useRef({ launch, onError });
  useEffect(() => {
    callbacks.current = { launch, onError };
  }, [launch, onError]);

  useEffect(() => {
    if (
      !("__TAURI_INTERNALS__" in window) ||
      workspaceWindowLabel() !== "main" ||
      request
    )
      return;
    let disposed = false;
    let again = false;
    const drain = async () => {
      if (claimed.current) return;
      if (pending.current) {
        again = true;
        return;
      }
      pending.current = true;
      try {
        do {
          again = false;
          const next = await invoke<Request | null>("take_terminal_shortcut");
          if (next) {
            claimed.current = true;
            setRequest(next);
            return;
          }
        } while (again && !disposed);
      } catch (error) {
        if (!disposed)
          callbacks.current.onError(
            getErrorMessage(error, "Cannot read terminal shortcuts"),
          );
      } finally {
        pending.current = false;
      }
    };
    const subscription = listenWorkspaceEvent(
      "terminal-shortcut-pending",
      () => {
        if (!disposed) void drain();
      },
    );
    void subscription
      .then(() => {
        if (!disposed) return drain();
      })
      .catch(() => {});
    return () => {
      disposed = true;
      void subscription.then((stop) => stop()).catch(() => {});
    };
  }, [request]);

  useEffect(() => {
    if (!request || handled.current === request.id) return;
    const finish = () => {
      claimed.current = false;
      setRequest(null);
    };
    const workspace = projectWorkspaceRoute(location.pathname, location.search);
    if (workspace?.projectId !== request.project_id || path !== request.path) {
      const route = routed.current;
      if (route?.requestId === request.id) {
        if (location.key !== route.from) finish();
        return;
      }
      routed.current = { requestId: request.id, from: location.key };
      navigate(worktreeUrl(request.project_id, request.path), {
        state: { preserveSidebar: true },
      });
      return;
    }
    if (!ready) return;
    handled.current = request.id;
    const intent = terminalLaunchFor(request.entry);
    if (!intent) {
      callbacks.current.onError("Invalid terminal shortcut");
      finish();
      return;
    }
    void callbacks.current
      .launch(request.entry, intent)
      .catch((error) =>
        callbacks.current.onError(
          getErrorMessage(error, "Cannot launch terminal shortcut"),
        ),
      )
      .finally(finish);
  }, [
    request,
    ready,
    path,
    location.key,
    location.pathname,
    location.search,
    navigate,
  ]);
}
