import { Pencil, TerminalSquare } from "lucide-react";
import { useState, type ComponentProps } from "react";
import { useTranslation } from "react-i18next";
import type { CardMenuAction } from "../../../components/CardActionMenu";
import type { useHerdrSnapshot } from "../hooks/useHerdrSnapshot";
import {
  DEFAULT_HERDR_SESSION,
  type HerdrSessionInfo,
} from "../lib/herdrControlApi";
import { HerdrDeleteSession } from "./HerdrDeleteSession";
import { HerdrMaintenance } from "./HerdrMaintenance";
import { HerdrRenameSession } from "./HerdrRenameSession";
import { HerdrSessionPicker } from "./HerdrSessionPicker";
import type { HerdrSidebarViewTabs } from "./HerdrSidebarViewTabs";
import { HerdrSidebarHeader } from "./HerdrSidebarHeader";

export function HerdrSidebarToolbar({
  summaries,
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
  summaries: ComponentProps<typeof HerdrSessionPicker>["summaries"];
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
  return (
    <HerdrSidebarHeader
      viewTabs={viewTabs}
      onRefresh={onRefresh}
      refreshDisabled={busy || loading}
      picker={
        <>
          <HerdrSessionPicker
            summaries={summaries}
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
        </>
      }
    >
      {inventory?.installed && (
        <HerdrMaintenance
          session={session}
          disabled={busy}
          core={coreSession}
          onRefresh={refresh}
          onSettings={onSettings}
          onSyncLegacy={onSyncLegacy}
          workspaceActions={[
            {
              key: "openCurrent",
              label: t("herdr.openCurrent"),
              icon: <TerminalSquare size={14} />,
              disabled: busy || !canOpen || !canOpenSession,
              onSelect: onOpen,
            },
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
    </HerdrSidebarHeader>
  );
}
