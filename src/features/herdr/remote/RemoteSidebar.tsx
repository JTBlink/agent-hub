import { useId, useState, type ReactNode } from "react";
import { Bot, Folder } from "lucide-react";
import { useTranslation } from "react-i18next";
import { HerdrSidebarViewTabs } from "../components/HerdrSidebarViewTabs";
import { cn } from "../../../utils";
import type { RemoteSpace } from "./api";
import {
  remoteScope,
  standaloneSpace,
  type RemoteLocation,
} from "./navigation";
import { useRemoteState } from "./remoteState";

export function RemoteSidebar({
  target,
  picker,
  onOpen,
}: {
  target: RemoteLocation;
  picker: ReactNode;
  onOpen: (space: string, tab?: string, pane?: string) => void;
}) {
  const { t } = useTranslation();
  const { value, error } = useRemoteState(remoteScope(target));
  const id = useId();
  const [view, setView] = useState<"workspaces" | "agents">("workspaces");
  const spaces = value?.spaces ?? [];
  const agents = spaces.flatMap((space) =>
    space.tabs.flatMap((tab) =>
      tab.panes
        .filter((pane) => pane.app)
        .map((pane) => ({ space, tab, pane })),
    ),
  );
  const selected = target.space ?? spaces[0]?.id;
  function label(space: RemoteSpace) {
    return space.id === standaloneSpace
      ? t("herdr.remote.standalone")
      : space.name || space.folder || space.id;
  }
  return (
    <>
      <header className="app-sidebar-header flex min-h-9 shrink-0 items-center gap-1 px-2 py-1">
        {picker}
        <HerdrSidebarViewTabs
          id={id}
          value={view}
          pendingCount={
            agents.filter(({ pane }) => pane.status === "blocked").length
          }
          onChange={setView}
        />
      </header>
      <div
        role="tabpanel"
        id={`${id}-panel-${view}`}
        aria-labelledby={`${id}-tab-${view}`}
        className="min-h-0 grow overflow-y-auto p-2"
      >
        {error && (
          <p role="status" className="mb-2 text-xs text-warning">
            {t("herdr.remote.offlineLayout")}
          </p>
        )}
        {!value && !error && (
          <p role="status" className="p-2 text-xs text-muted">
            {t("common.loading")}
          </p>
        )}
        {view === "workspaces" ? (
          <>
            {value && !spaces.length && (
              <p className="p-2 text-xs text-muted">
                {t("herdr.remote.noSpaces")}
              </p>
            )}
            {spaces.map((space) => (
              <button
                key={space.id}
                type="button"
                aria-current={selected === space.id ? "page" : undefined}
                title={space.folder || label(space)}
                className={cn(
                  "app-button-ghost flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs",
                  selected === space.id && "bg-surface-active",
                )}
                onClick={() => onOpen(space.id)}
              >
                <Folder size={14} className="shrink-0 text-muted" />
                <span className="truncate">{label(space)}</span>
              </button>
            ))}
          </>
        ) : (
          <>
            {value && !agents.length && (
              <p className="p-2 text-xs text-muted">
                {t("herdr.remote.noAgents")}
              </p>
            )}
            {agents.map(({ space, tab, pane }) => (
              <button
                key={pane.identity}
                type="button"
                title={pane.cwd || label(space)}
                className={cn(
                  "app-button-ghost flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs",
                  selected === space.id &&
                    target.pane === pane.address &&
                    "bg-surface-active",
                )}
                onClick={() => onOpen(space.id, tab.id, pane.address)}
              >
                <Bot size={14} className="shrink-0 text-muted" />
                <span className="min-w-0 flex-1 truncate">{pane.name}</span>
                {pane.status &&
                  ["working", "idle", "blocked", "done"].includes(
                    pane.status,
                  ) && (
                    <span className="shrink-0 text-muted">
                      {t(`herdr.states.${pane.status}`)}
                    </span>
                  )}
              </button>
            ))}
          </>
        )}
      </div>
    </>
  );
}
