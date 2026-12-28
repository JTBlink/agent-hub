import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import {
  syncCoreWorkspaceTabs,
  DEFAULT_HERDR_SESSION,
  getHerdrSnapshot,
} from "@app/herdr";
import {
  herdrTarget,
  isHerdrCoreTarget,
  sameHerdrPane,
  type HerdrSnapshot,
} from "../../integrations/herdr/contracts";
import type { TerminalTab } from "../../lib/terminalLayout";
import { removeTerminalPane } from "../../lib/terminalPaneLayout";
import { herdrPaneForTarget } from "../../lib/terminalTabName";
import type { PaneControl } from "./TerminalPane";
import { ownedSharedTarget } from "./terminalPaneProps";

type OwnedPanes = Record<string, NonNullable<PaneControl["coreTerminal"]>>;

export const CORE_SNAPSHOT_INTERVAL_MS = 5000;

export interface CoreSnapshot {
  value: HerdrSnapshot;
  requestedAt: number;
}

function paneIdentity(target: { pane_id: string; terminal_id: string }) {
  return JSON.stringify([target.pane_id, target.terminal_id]);
}

function corePaneTarget(tab: TerminalTab, pane: string, owned: OwnedPanes) {
  const attachment = tab.paneAttachments?.[pane]?.target;
  if (attachment && isHerdrCoreTarget(attachment)) return attachment;
  const owner = owned[pane];
  return ownedSharedTarget(tab, owner) ?? owner;
}

export function useOwnedCorePanes() {
  const [owned, setOwned] = useState<OwnedPanes>({});
  const onCoreReady = useCallback(
    (pane: string, identity?: PaneControl["coreTerminal"]) => {
      setOwned((old) => {
        if (!identity && !old[pane]) return old;
        if (
          identity &&
          old[pane]?.session === identity.session &&
          sameHerdrPane(old[pane], identity)
        )
          return old;
        const next = { ...old };
        if (identity) next[pane] = identity;
        else delete next[pane];
        return next;
      });
    },
    [],
  );
  return { owned, onCoreReady };
}

/** Keep the current checkout's shared tabs in sync with Herdr Core snapshots. */
export function useCoreTerminalSync(
  visible: boolean,
  tabs: TerminalTab[],
  setTabs: Dispatch<SetStateAction<TerminalTab[]>>,
  owned: OwnedPanes,
  scope?: {
    projectId: string;
    path: string;
    session?: string;
    workspaceId?: string;
  },
  coreSnapshot?: RefObject<CoreSnapshot | null>,
) {
  const projectId = scope?.projectId;
  const path = scope?.path;
  const selectedSession = scope?.session;
  const workspaceId = scope?.workspaceId;
  const [snapshotRevision, refreshCoreTabs] = useReducer(
    (revision: number) => revision + 1,
    0,
  );
  const requestedRevision = useRef(snapshotRevision);
  const latestTabs = useRef(tabs);
  useLayoutEffect(() => {
    latestTabs.current = tabs;
  }, [tabs]);
  const sessions = JSON.stringify(
    [
      ...new Set([
        ...(projectId ? [DEFAULT_HERDR_SESSION] : []),
        // The selected session can gain a shared tab after its last pane closes.
        ...(scope?.session ? [scope.session] : []),
        ...tabs.flatMap((tab) =>
          tab.panes.flatMap((pane) => {
            const session = corePaneTarget(tab, pane, owned)?.session;
            return session ? [session] : [];
          }),
        ),
      ]),
    ].sort(),
  );
  useEffect(() => {
    const currentSessions: string[] = JSON.parse(sessions);
    if (!visible || !currentSessions.length) return;
    let disposed = false;
    let pending = false;
    const refresh = async () => {
      if (pending || document.visibilityState === "hidden") return;
      pending = true;
      const requestedAt = performance.now();
      // Panes mounted or retargeted while the request is in flight need a fresh snapshot.
      const observed = new Map(
        latestTabs.current.flatMap((tab) =>
          tab.panes.map(
            (pane) => [pane, corePaneTarget(tab, pane, owned)] as const,
          ),
        ),
      );
      // An older read cannot reconcile pane identities observed after it began.
      const sharePending =
        requestedRevision.current === snapshotRevision &&
        ![...observed.values()].some(Boolean);
      requestedRevision.current = snapshotRevision;
      const updates = await Promise.all(
        currentSessions.map(
          async (session) =>
            [
              session,
              await getHerdrSnapshot(session, { sharePending }).catch(
                () => undefined,
              ),
            ] as const,
        ),
      );
      pending = false;
      if (disposed) return;
      if (coreSnapshot && currentSessions.includes(DEFAULT_HERDR_SESSION)) {
        const value = updates.find(
          ([session]) => session === DEFAULT_HERDR_SESSION,
        )?.[1];
        coreSnapshot.current =
          value?.version === "herdr-core" ? { value, requestedAt } : null;
      }
      if (!updates.some(([, snapshot]) => snapshot?.tabs)) return;
      const snapshots = new Map(updates);
      const ownedIdentities = new Set(
        Object.values(owned).map((target) =>
          JSON.stringify([target.session, paneIdentity(target)]),
        ),
      );
      setTabs((previous) => {
        let changed = false;
        let next = previous.flatMap((tab) => {
          let result = tab;
          for (const pane of tab.panes) {
            const item = tab.paneAttachments?.[pane];
            const target = corePaneTarget(tab, pane, owned);
            const requested = observed.get(pane);
            const snapshot = target && snapshots.get(target.session);
            if (
              !target ||
              !requested ||
              target.session !== requested.session ||
              !sameHerdrPane(target, requested) ||
              !snapshot?.tabs ||
              !snapshot.panes
            )
              continue;
            const livePane = herdrPaneForTarget(snapshot, target);
            const live =
              livePane &&
              snapshot.tabs.find(
                (value) =>
                  value.tab_id === livePane.tab_id &&
                  value.workspace_id === livePane.workspace_id,
              );
            // Core can publish a locally started terminal before its PTY
            // creation returns. Keep the original viewer when it reports in.
            const duplicate =
              item &&
              !owned[pane] &&
              ownedIdentities.has(
                JSON.stringify([target.session, paneIdentity(target)]),
              );
            if (!livePane || !live || duplicate) {
              if (snapshot.version !== "herdr-core") continue;
              result = removeTerminalPane(result, pane);
              if (item) {
                const paneAttachments = { ...result.paneAttachments };
                delete paneAttachments[pane];
                result = { ...result, paneAttachments };
              }
              if (result.corePaneAppearance?.[pane]) {
                const corePaneAppearance = { ...result.corePaneAppearance };
                delete corePaneAppearance[pane];
                result = { ...result, corePaneAppearance };
              }
              if (
                result.herdrTab?.session === target.session &&
                sameHerdrPane(result.herdrTab.target, target)
              ) {
                result = {
                  ...result,
                  herdrTab: undefined,
                  herdrTitle: undefined,
                };
              }
              continue;
            }
            const appearance = {
              target:
                livePane.agent_session && livePane.agent
                  ? herdrTarget(target.session, livePane)
                  : undefined,
              agent: livePane.agent ?? undefined,
              program: livePane.program ?? undefined,
              title:
                livePane.pane_title?.trim() ||
                livePane.title?.trim() ||
                undefined,
              status: livePane.agent
                ? (livePane.display_status ??
                  livePane.agent_status ??
                  "unknown")
                : undefined,
            };
            const prior = result.corePaneAppearance?.[pane];
            if (
              prior?.target?.revision !== appearance.target?.revision ||
              prior?.target?.pane_id !== appearance.target?.pane_id ||
              prior?.target?.workspace_id !== appearance.target?.workspace_id ||
              prior?.target?.terminal_id !== appearance.target?.terminal_id ||
              prior?.target?.session !== appearance.target?.session ||
              prior?.agent !== appearance.agent ||
              prior?.program !== appearance.program ||
              prior?.title !== appearance.title ||
              prior?.status !== appearance.status ||
              !prior
            ) {
              result = {
                ...result,
                corePaneAppearance: {
                  ...result.corePaneAppearance,
                  [pane]: appearance,
                },
              };
            }
            const title = live.label;
            if (item && (item.title !== title || item.tab_id !== live.tab_id)) {
              result = {
                ...result,
                paneAttachments: {
                  ...result.paneAttachments,
                  [pane]: { ...item, tab_id: live.tab_id, title },
                },
              };
            } else if (
              !item &&
              result.activePane === pane &&
              (tab.herdrTitle !== title ||
                tab.herdrTab?.tab_id !== live.tab_id ||
                !sameHerdrPane(target, tab.herdrTab.target))
            ) {
              result = {
                ...result,
                herdrTitle: title,
                herdrTab: {
                  session: target.session,
                  workspace_id: live.workspace_id,
                  tab_id: live.tab_id,
                  target: {
                    session: target.session,
                    workspace_id: live.workspace_id,
                    pane_id: livePane.pane_id,
                    terminal_id: livePane.terminal_id,
                    revision: livePane.revision,
                    agent_session: livePane.agent_session,
                  },
                },
              };
            }
          }
          changed ||= result !== tab;
          return result.panes.length ? [result] : [];
        });
        if (projectId && path) {
          for (const [session, snapshot] of updates) {
            if (snapshot?.version !== "herdr-core") continue;
            const current = new Map(
              next.flatMap((tab) =>
                tab.panes.map(
                  (pane) => [pane, corePaneTarget(tab, pane, owned)] as const,
                ),
              ),
            );
            const closed = [...observed].flatMap(([pane, target]) => {
              const live = current.get(pane);
              return target?.session === session &&
                (!live ||
                  live.session !== session ||
                  !sameHerdrPane(live, target))
                ? [target]
                : [];
            });
            const tabKey = (tab: { workspace_id: string; tab_id: string }) =>
              JSON.stringify([tab.workspace_id, tab.tab_id]);
            const staleTabs = new Set(
              snapshot.panes
                .filter((pane) =>
                  closed.some((target) => sameHerdrPane(pane, target)),
                )
                .map(tabKey),
            );
            const synced = syncCoreWorkspaceTabs(
              next,
              staleTabs.size
                ? {
                    ...snapshot,
                    panes: snapshot.panes.filter(
                      (pane) => !staleTabs.has(tabKey(pane)),
                    ),
                    tabs: snapshot.tabs.filter(
                      (tab) => !staleTabs.has(tabKey(tab)),
                    ),
                  }
                : snapshot,
              session,
              {
                projectId,
                path,
                workspaceId:
                  session === selectedSession ? workspaceId : undefined,
              },
              owned,
            );
            changed ||= synced !== next;
            next = synced;
          }
        }
        return changed ? next : previous;
      });
    };
    const onFocus = () => void refresh();
    void refresh();
    const timer = window.setInterval(onFocus, CORE_SNAPSHOT_INTERVAL_MS);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [
    visible,
    sessions,
    selectedSession,
    workspaceId,
    owned,
    setTabs,
    projectId,
    path,
    coreSnapshot,
    snapshotRevision,
  ]);
  return refreshCoreTabs;
}
