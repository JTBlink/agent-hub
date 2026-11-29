import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react";
import {
  coreWorkspaceTabs,
  DEFAULT_HERDR_SESSION,
  getHerdrSnapshot,
} from "@app/herdr";
import {
  isHerdrCoreTarget,
  sameHerdrPane,
} from "../../integrations/herdr/contracts";
import {
  TERMINAL_PANE_LIMIT,
  type TerminalTab,
} from "../../lib/terminalLayout";
import { removeTerminalPane } from "../../lib/terminalPaneLayout";
import { herdrPaneForTarget } from "../../lib/terminalTabName";
import type { PaneControl } from "./TerminalPane";

type OwnedPanes = Record<string, NonNullable<PaneControl["coreTerminal"]>>;

function paneIdentity(target: { pane_id: string; terminal_id: string }) {
  return JSON.stringify([target.pane_id, target.terminal_id]);
}

function corePaneTarget(tab: TerminalTab, pane: string, owned: OwnedPanes) {
  const attachment = tab.paneAttachments?.[pane]?.target;
  if (attachment && isHerdrCoreTarget(attachment)) return attachment;
  const owner = owned[pane];
  const shared = tab.herdrTab?.target;
  return owner &&
    shared?.session === owner.session &&
    sameHerdrPane(owner, shared)
    ? shared
    : owner;
}

/** Keep the current checkout's shared tabs in sync with Herdr Core snapshots. */
export function useCoreTerminalSync(
  visible: boolean,
  tabs: TerminalTab[],
  setTabs: Dispatch<SetStateAction<TerminalTab[]>>,
  scope?: { projectId: string; path: string },
) {
  const projectId = scope?.projectId;
  const path = scope?.path;
  const [owned, setOwned] = useState<OwnedPanes>({});
  const latestTabs = useRef(tabs);
  useLayoutEffect(() => {
    latestTabs.current = tabs;
  }, [tabs]);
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
  const sessions = JSON.stringify(
    [
      ...new Set([
        ...(projectId ? [DEFAULT_HERDR_SESSION] : []),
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
      // Panes mounted or retargeted while the request is in flight need a fresh snapshot.
      const observed = new Map(
        latestTabs.current.flatMap((tab) =>
          tab.panes.map(
            (pane) => [pane, corePaneTarget(tab, pane, owned)] as const,
          ),
        ),
      );
      const updates = await Promise.all(
        currentSessions.map(
          async (session) =>
            [
              session,
              await getHerdrSnapshot(session).catch(() => undefined),
            ] as const,
        ),
      );
      pending = false;
      if (disposed || !updates.some(([, snapshot]) => snapshot?.tabs)) return;
      const snapshots = new Map(updates);
      const ownedIdentities = new Set(
        Object.values(owned).map((target) =>
          JSON.stringify([target.session, paneIdentity(target)]),
        ),
      );
      setTabs((previous) => {
        let changed = false;
        const next = previous.flatMap((tab) => {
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
              agent: livePane.agent ?? undefined,
              program: livePane.program ?? undefined,
              status: livePane.agent
                ? (livePane.display_status ??
                  livePane.agent_status ??
                  "unknown")
                : undefined,
            };
            const prior = result.corePaneAppearance?.[pane];
            if (
              prior?.agent !== appearance.agent ||
              prior?.program !== appearance.program ||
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
            const known = new Set(
              [
                ...observed.values(),
                ...next.flatMap((tab) =>
                  tab.panes.map((pane) => corePaneTarget(tab, pane, owned)),
                ),
              ].flatMap((target) =>
                target?.session === session ? [paneIdentity(target)] : [],
              ),
            );
            const tabKey = (tab: { workspace_id: string; tab_id: string }) =>
              JSON.stringify([tab.workspace_id, tab.tab_id]);
            const openTabs = new Set(
              snapshot.panes
                .filter((pane) => known.has(paneIdentity(pane)))
                .map(tabKey),
            );
            const panes = snapshot.panes.filter(
              (pane) => !openTabs.has(tabKey(pane)),
            );
            if (!panes.length) continue;
            let count = next.reduce((sum, tab) => sum + tab.panes.length, 0);
            for (const workspace of new Set(
              panes.map((pane) => pane.workspace_id),
            )) {
              if (count >= TERMINAL_PANE_LIMIT) break;
              const projected = coreWorkspaceTabs(
                {
                  ...snapshot,
                  panes: panes.filter(
                    (pane) => pane.workspace_id === workspace,
                  ),
                },
                session,
                projectId,
                path,
                undefined,
                TERMINAL_PANE_LIMIT - count,
              );
              if (!projected?.tabs.length) continue;
              next.push(...projected.tabs);
              count += projected.tabs.reduce(
                (sum, tab) => sum + tab.panes.length,
                0,
              );
              changed = true;
            }
          }
        }
        return changed ? next : previous;
      });
    };
    const onFocus = () => void refresh();
    void refresh();
    const timer = window.setInterval(onFocus, 5000);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [visible, sessions, owned, setTabs, projectId, path]);
  return onCoreReady;
}
