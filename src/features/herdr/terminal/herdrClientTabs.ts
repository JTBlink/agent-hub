import {
  isHerdrCoreTarget,
  isHerdrTuiTarget,
  sameHerdrPane,
} from "../../../integrations/herdr/contracts";
import type { HerdrOpenedWorkspace, HerdrTarget } from "../lib/herdrControlApi";
import {
  createTerminalTab,
  createTerminalPane,
  TERMINAL_PANE_LIMIT,
  terminalHerdrSession,
  type TerminalTab,
} from "../../../lib/terminalLayout";
import {
  readPaneLayout,
  removeTerminalPane,
  splitTerminalPane,
  type TerminalPaneLayout,
} from "../../../lib/terminalPaneLayout";

function matches(
  tab: TerminalTab,
  pane: string,
  session: string,
  target?: HerdrTarget,
) {
  const current = tab.paneAttachments?.[pane]?.target ?? tab.herdrTarget;
  if (target && isHerdrCoreTarget(target))
    return current?.session === session && sameHerdrPane(current, target);
  return (
    !isHerdrCoreTarget(current) && terminalHerdrSession(tab, pane) === session
  );
}

type Client = { tab: TerminalTab; pane: string };

function mapSharedLayout(
  value: unknown,
  panes: Map<string, string>,
  depth = 0,
): unknown {
  if (!value || typeof value !== "object" || depth >= TERMINAL_PANE_LIMIT)
    return;
  if ("pane" in value && typeof value.pane === "string") {
    const pane = panes.get(value.pane);
    return pane ? { pane } : undefined;
  }
  if (
    !("children" in value) ||
    !Array.isArray(value.children) ||
    !("direction" in value)
  )
    return;
  const children: unknown[] = value.children
    .map((child: unknown) => mapSharedLayout(child, panes, depth + 1))
    .filter((child) => child !== undefined);
  if (children.length <= 1) return children[0];
  return { direction: value.direction, children };
}

function sharedTab(tabs: TerminalTab[], opened: HerdrOpenedWorkspace) {
  const matchesTab = (id?: string, session?: string, workspace?: string) =>
    id === opened.tab_id &&
    session === opened.target.session &&
    workspace === opened.target.workspace_id;
  if (!opened.tab_id) return;
  return tabs.find(
    (tab) =>
      tab.projectId === opened.project_id &&
      tab.worktreePath === opened.path &&
      (matchesTab(
        tab.herdrTab?.tab_id,
        tab.herdrTab?.session,
        tab.herdrTab?.workspace_id,
      ) ||
        tab.panes.some((pane) => {
          const current = tab.paneAttachments?.[pane];
          return matchesTab(
            current?.tab_id,
            current?.target.session,
            current?.target.workspace_id,
          );
        })),
  );
}

/** Replace the shared subtree while retaining any ordinary local Shell siblings. */
function sharedPaneLayout(
  tab: TerminalTab,
  value: unknown,
  panes: Map<string, string>,
) {
  const shared = readPaneLayout(mapSharedLayout(value, panes), [
    ...panes.values(),
  ]);
  if (!shared || panes.size === tab.panes.length) return shared;
  const sharedPanes = new Set(panes.values());
  const local = readPaneLayout(tab.layout, tab.panes) ?? {
    direction: tab.direction,
    children: tab.panes.map((pane) => ({ pane })),
  };
  let inserted = false;
  const merge = (node: TerminalPaneLayout): TerminalPaneLayout | undefined => {
    if ("pane" in node) {
      if (!sharedPanes.has(node.pane)) return node;
      if (inserted) return;
      inserted = true;
      return shared;
    }
    const children = node.children.flatMap((child) => {
      const result = merge(child);
      return result ? [result] : [];
    });
    return children.length === 1
      ? children[0]
      : children.length
        ? { ...node, children }
        : undefined;
  };
  return merge(local);
}

/** Open the selected live terminal and as many sibling tabs as the pane limit permits. */
export function attachHerdrWorkspaceTabs(
  tabs: TerminalTab[],
  opened: HerdrOpenedWorkspace,
  workspaceTabs: HerdrOpenedWorkspace[] | undefined,
  owner: (
    tabs: TerminalTab[],
    opened: HerdrOpenedWorkspace,
  ) => Client | undefined,
  preferred?: Client,
  reserved = new Map<string, Client>(),
  paneLimit = TERMINAL_PANE_LIMIT,
) {
  const { target } = opened;
  const related = new Map<string, HerdrOpenedWorkspace>();
  if (isHerdrCoreTarget(target)) {
    for (const item of workspaceTabs ?? []) {
      if (
        item.project_id === opened.project_id &&
        item.path === opened.path &&
        item.target.session === target.session &&
        item.target.workspace_id === target.workspace_id &&
        isHerdrCoreTarget(item.target)
      )
        related.set(item.target.pane_id, item);
    }
  }
  related.set(target.pane_id, opened);
  let next = tabs;
  let tabId: string | undefined;
  const needsPane =
    !preferred &&
    !owner(tabs, opened) &&
    !findHerdrClient(tabs, target.session, target);
  const count = () => next.reduce((sum, tab) => sum + tab.panes.length, 0);
  for (const [id, item] of related) {
    const selected = id === target.pane_id;
    const owned = owner(next, item);
    if (owned) {
      if (selected) tabId = owned.tab.id;
      if (selected || item.title || item.tab_id)
        next = next.map((tab) =>
          tab.id === owned.tab.id
            ? {
                ...tab,
                ...(selected ? { activePane: owned.pane } : {}),
                ...(tab.paneAttachments?.[owned.pane]
                  ? {
                      paneAttachments: {
                        ...tab.paneAttachments,
                        [owned.pane]: item,
                      },
                    }
                  : {}),
                ...(item.tab_id
                  ? {
                      herdrTab: {
                        session: item.target.session,
                        workspace_id: item.target.workspace_id,
                        tab_id: item.tab_id,
                        target: item.target,
                      },
                    }
                  : {}),
                ...(item.title && (selected || tab.activePane === owned.pane)
                  ? { herdrTitle: item.title }
                  : {}),
              }
            : tab,
        );
      continue;
    }
    const existing = findHerdrClient(next, item.target.session, item.target);
    const reusable = selected ? preferred : undefined;
    const available = paneLimit - (!selected && !tabId && needsPane ? 1 : 0);
    if (!existing && !reusable && count() >= available) continue;
    const group = sharedTab(next, item);
    if (existing && !selected && (!group || existing.tab.id === group.id)) {
      if (item.title || item.tab_id)
        next = next.map((tab) =>
          tab.id === existing.tab.id && tab.paneAttachments?.[existing.pane]
            ? {
                ...tab,
                paneAttachments: {
                  ...tab.paneAttachments,
                  [existing.pane]: item,
                },
              }
            : tab,
        );
      continue;
    }
    const result = attachHerdrClient(next, item, reusable ?? reserved.get(id));
    reserved.set(id, result.client);
    next = result.tabs;
    if (selected) tabId = result.tabId;
  }
  const documentOrder = new Set<string>();
  for (const item of related.values()) {
    if (!item.tab_id) continue;
    const tab = sharedTab(next, item);
    if (!tab || documentOrder.has(tab.id)) continue;
    documentOrder.add(tab.id);
    if (!item.pane_layout) continue;
    const panes = new Map<string, string>();
    for (const [id, attachment] of Object.entries(tab.paneAttachments ?? {})) {
      if (
        attachment.tab_id === item.tab_id &&
        attachment.target.session === item.target.session &&
        attachment.target.workspace_id === item.target.workspace_id
      )
        panes.set(attachment.target.pane_id, id);
    }
    for (const sibling of related.values()) {
      if (sibling.tab_id !== item.tab_id) continue;
      const owned = owner(next, sibling);
      if (owned?.tab.id === tab.id)
        panes.set(sibling.target.pane_id, owned.pane);
    }
    const layout = sharedPaneLayout(tab, item.pane_layout, panes);
    if (layout)
      next = next.map((candidate) =>
        candidate.id === tab.id ? { ...candidate, layout } : candidate,
      );
  }
  if (documentOrder.size > 1) {
    const ordered = [...documentOrder].map((id) =>
      next.find((tab) => tab.id === id)!,
    );
    let index = 0;
    next = next.map((tab) =>
      documentOrder.has(tab.id) ? ordered[index++] : tab,
    );
  }
  const selected =
    tabId &&
    (owner(next, opened) ?? findHerdrClient(next, target.session, target));
  if (selected)
    next = next.map((tab) =>
      tab.id === selected.tab.id && tab.activePane !== selected.pane
        ? { ...tab, activePane: selected.pane }
        : tab,
    );
  return { tabs: next, tabId };
}

/** A Core viewer is keyed by terminal identity. Legacy TUI viewers are keyed by session. */
export function findHerdrClient(
  tabs: TerminalTab[],
  session: string,
  target?: HerdrTarget,
) {
  for (const tab of tabs) {
    const pane = [
      tab.activePane,
      ...tab.panes.filter((id) => id !== tab.activePane),
    ].find((id) => matches(tab, id, session, target));
    if (pane) return { tab, pane };
  }
}

/** Retain one client PTY; remove only duplicate clients, preserving unrelated shell panes. */
export function attachHerdrClient(
  tabs: TerminalTab[],
  opened: HerdrOpenedWorkspace,
  preferred?: { tab: TerminalTab; pane: string },
) {
  const session = opened.target.session;
  const group = sharedTab(tabs, opened);
  const existing = findHerdrClient(tabs, session, opened.target);
  const groupedPane =
    group && existing?.tab.id !== group.id
      ? {
          tab: group,
          pane:
            existing?.pane ??
            (preferred?.tab.id === group.id
              ? preferred.pane
              : createTerminalPane()),
        }
      : undefined;
  const reusable =
    preferred &&
    !terminalHerdrSession(
      tabs.find((tab) => tab.id === preferred.tab.id) ?? preferred.tab,
      preferred.pane,
    )
      ? preferred
      : undefined;
  const client =
    groupedPane ??
    existing ??
    reusable ??
    (() => {
      const tab = createTerminalTab(opened.project_id, undefined, opened.path, {
        source: "herdr",
      });
      return { tab, pane: tab.activePane };
    })();
  const next = tabs.flatMap((tab) => {
    let value = tab;
    for (const pane of tab.panes) {
      if (
        !matches(tab, pane, session, opened.target) ||
        (tab.id === client.tab.id && pane === client.pane)
      )
        continue;
      value = removeTerminalPane(value, pane);
      const attachments = { ...value.paneAttachments };
      delete attachments[pane];
      value = { ...value, paneAttachments: attachments };
    }
    if (!value.panes.length) return [];
    if (value.id === client.tab.id) {
      if (!value.panes.includes(client.pane))
        value = splitTerminalPane(value, client.pane, value.direction, "herdr");
      value = {
        ...value,
        ...(isHerdrTuiTarget(opened.target)
          ? { projectId: opened.project_id, worktreePath: opened.path }
          : {}),
        activePane: client.pane,
        paneAttachments: { ...value.paneAttachments, [client.pane]: opened },
      };
    }
    return [value];
  });
  if (!tabs.some((tab) => tab.id === client.tab.id)) {
    next.push({
      ...client.tab,
      paneAttachments: { [client.pane]: opened },
    });
  }
  return { tabs: next, tabId: client.tab.id, client };
}
