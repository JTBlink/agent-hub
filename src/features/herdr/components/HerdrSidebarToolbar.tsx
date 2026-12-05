import { Pencil, RefreshCw, TerminalSquare } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import type { CardMenuAction } from "../../../components/CardActionMenu";
import { cn } from "../../../utils";
import type { useHerdrSnapshot } from "../hooks/useHerdrSnapshot";
import {
  DEFAULT_HERDR_SESSION,
  type HerdrSessionInfo,
} from "../lib/herdrControlApi";
import { HerdrDeleteSession } from "./HerdrDeleteSession";
import { HerdrMaintenance } from "./HerdrMaintenance";
import { HerdrRenameSession } from "./HerdrRenameSession";
import { HerdrSessionPicker } from "./HerdrSessionPicker";
import { HerdrSidebarViewTabs } from "./HerdrSidebarViewTabs";

const button =
  "app-button-ghost shrink-0 rounded p-1 focus-visible:ring-2 focus-visible:ring-accent";

export function HerdrSidebarToolbar({
  source,
  busy,
  canOpen,
  onOpen,
  onSelectSession,
  onRefresh,
  onSettings,
  onSyncLegacy,
  workspaceActions,
  viewTabs,
}: {
  source: Pick<
    ReturnType<typeof useHerdrSnapshot>,
    | "session"
    | "inventory"
    | "loading"
    | "setSession"
    | "refresh"
    | "coreSession"
  >;
  busy: boolean;
  canOpen: boolean;
  onOpen: () => void;
  onSelectSession: (session: string) => void;
  onRefresh: () => void;
  onSettings: () => void;
  onSyncLegacy?: () => void;
  workspaceActions?: CardMenuAction[];
  viewTabs: ComponentProps<typeof HerdrSidebarViewTabs>;
}) {
  const { t } = useTranslation();
  const { session, inventory, loading, setSession, refresh, coreSession } =
    source;
  const selected = inventory?.sessions.find((item) => item.name === session);
  const [renaming, setRenaming] = useState<HerdrSessionInfo>();
  const canOpenSession = session === DEFAULT_HERDR_SESSION || selected?.running;
  const refreshLabel = t("herdr.refreshWorkspaces");
  return (
    <header className="app-sidebar-header flex min-h-9 min-w-0 items-center gap-1 px-2 py-1">
      <HerdrSessionPicker
        session={session}
        inventory={inventory}
        disabled={busy}
        onChange={onSelectSession}
      />
      {inventory?.installed && (
        <HerdrDeleteSession
          session={selected}
          disabled={busy}
          onDeleted={() => {
            setSession(DEFAULT_HERDR_SESSION);
            refresh();
          }}
        />
      )}
      <HerdrSidebarViewTabs {...viewTabs} />
      <button
        type="button"
        className={cn(button, "ml-auto")}
        aria-label={t("herdr.openCurrent")}
        title={t("herdr.openCurrent")}
        disabled={busy || !canOpen || !canOpenSession || !inventory?.installed}
        onClick={onOpen}
      >
        <TerminalSquare size={15} />
      </button>
      <button
        type="button"
        className={button}
        aria-label={refreshLabel}
        title={refreshLabel}
        disabled={busy || loading}
        onClick={onRefresh}
      >
        <RefreshCw size={14} />
      </button>
      {inventory?.installed && (
        <HerdrMaintenance
          session={session}
          disabled={busy}
          core={coreSession}
          onRefresh={refresh}
          onSettings={onSettings}
          onSyncLegacy={onSyncLegacy}
          workspaceActions={[
            ...(workspaceActions ?? []),
            ...(selected?.backend === "core" && !selected.default
              ? [
                  {
                    key: "renameSession",
                    label: t("herdr.renameSession"),
                    icon: <Pencil size={14} />,
                    separatorBefore: true,
                    onSelect: () => setRenaming(selected),
                  },
                ]
              : []),
          ]}
        />
      )}
      {renaming && (
        <HerdrRenameSession
          session={renaming}
          onClose={() => setRenaming(undefined)}
          onSaved={refresh}
        />
      )}
    </header>
  );
}
