// @vitest-environment jsdom
import { act, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { getHerdrSnapshot, moveHerdrCoreTab, runHerdrAction } from "@app/herdr";
import type {
  HerdrSnapshot,
  HerdrTarget,
} from "../../../integrations/herdr/contracts";
import {
  createTerminalTab,
  TERMINAL_PANE_LIMIT,
  type TerminalTab,
} from "../../../lib/terminalLayout";
import { terminalTabName } from "../../../lib/terminalTabName";
import { splitTerminalPane } from "../../../lib/terminalPaneLayout";
import { useCoreTerminalSync, useOwnedCorePanes } from "../useCoreTerminalSync";
import { useCoreTerminalActions } from "../useCoreTerminalActions";

vi.mock("@app/herdr", async (original) => ({
  ...(await original<typeof import("@app/herdr")>()),
  getHerdrSnapshot: vi.fn(),
  moveHerdrCoreTab: vi.fn(),
  runHerdrAction: vi.fn(),
}));
const workspace = "hc:space/demo";
const target = (id: string): HerdrTarget => ({
  session: "default",
  workspace_id: workspace,
  pane_id: `hc:${id}`,
  terminal_id: `hc:identity-${id}`,
  revision: 0,
  agent_session: null,
});
function snapshot(groups: string[][]): HerdrSnapshot {
  const panes = groups.flatMap((group) =>
    group.map((id) => ({
      ...target(id),
      tab_id: `tab-${group[0]}`,
      cwd: "/workspace",
      focused: false,
      agent_status: "idle",
      agent: null,
      name: null,
    })),
  );
  return {
    version: "herdr-core",
    workspaces: [],
    agents: [],
    panes,
    tabs: groups.map((group) => ({
      workspace_id: workspace,
      tab_id: `tab-${group[0]}`,
      label: group[0],
      pane_layout:
        group.length === 1
          ? { pane: `hc:${group[0]}` }
          : {
              direction: "horizontal",
              children: group.map((id) => ({ pane: `hc:${id}` })),
            },
    })),
  };
}
function local(id: string) {
  const tab = createTerminalTab("demo", undefined, "/workspace");
  tab.paneAttachments = {
    [tab.activePane]: {
      project_id: "demo",
      path: "/workspace",
      target: target(id),
      tab_id: `tab-${id}`,
      title: id,
    },
  };
  return tab;
}
const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
async function mount(initial: TerminalTab[], sync = true) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let current = initial;
  let actions: ReturnType<typeof useCoreTerminalActions>;
  let report: ReturnType<typeof useOwnedCorePanes>["onCoreReady"];
  let replace: (update: (tabs: TerminalTab[]) => TerminalTab[]) => void;
  const selected = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  function Harness({ path = "/workspace" }: { path?: string }) {
    const [tabs, setTabs] = useState(initial);
    const { owned, onCoreReady: onReady } = useOwnedCorePanes();
    const refreshCoreTabs = useCoreTerminalSync(sync, tabs, setTabs, owned, {
      projectId: "demo",
      path,
    });
    const coreActions = useCoreTerminalActions(
      setTabs,
      selected,
      () => {},
      tabs[0]?.id,
      useRef(new Map()),
      tabs,
      refreshCoreTabs,
    );
    useLayoutEffect(() => {
      replace = setTabs;
      current = tabs;
      report = onReady;
      actions = coreActions;
    }, [tabs, onReady, coreActions]);
    return null;
  }
  await act(async () => root.render(<Harness />));
  cleanups.push(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  return {
    tabs: () => current,
    reorder: (source: TerminalTab, anchor: TerminalTab, before: boolean) =>
      act(async () => actions.tabOrder.onMove(source, anchor, before)),
    run: (direction?: TerminalTab["direction"]) =>
      actions.run(current[0], direction),
    remove: (id: string) =>
      act(async () => replace((tabs) => tabs.filter((tab) => tab.id !== id))),
    refresh: () => act(async () => window.dispatchEvent(new Event("focus"))),
    navigate: (path: string) =>
      act(async () => root.render(<Harness path={path} />)),
    own: (pane: string, id: string) =>
      act(async () => report(pane, { ...target(id) })),
    selected,
  };
}

it("keeps one tab when Core publishes a Codex goal before the launch responds", async () => {
  const tab = createTerminalTab("demo", undefined, "/workspace");
  tab.title = "Finish worktree";
  tab.quickLaunch = {
    kind: "agent",
    agent: "codex",
    prompt: "/goal Finish the worktree",
    core_session: "default",
    shortcut_id: tab.id,
  };
  const published = snapshot([["codex"], ["another"]]);
  published.panes[0].desktop_owned = true;
  published.panes[0].desktop_shortcut_id = tab.id;
  published.tabs[0].label = tab.title;
  vi.mocked(getHerdrSnapshot).mockResolvedValue(published);

  const h = await mount([tab]);
  expect(h.tabs().map(terminalTabName)).toEqual(["Finish worktree", "another"]);
  expect(h.tabs()[0].id).toBe(tab.id);
  expect(h.tabs()[0].herdrTab?.target).toEqual(target("codex"));

  await h.own(tab.activePane, "codex");
  expect(h.tabs().map(terminalTabName)).toEqual(["Finish worktree", "another"]);
});

it("inserts a newly created shared tab after its source without waiting for polling", async () => {
  vi.mocked(runHerdrAction).mockResolvedValue({
    target: target("new"),
    output: null,
  });
  vi.mocked(getHerdrSnapshot).mockResolvedValue(
    snapshot([["a"], ["new"], ["b"]]),
  );
  const h = await mount([local("a"), local("b")], false);
  await act(async () => h.run());
  expect(h.tabs().map(terminalTabName)).toEqual(["a", "new", "b"]);
});

it("adds a shared split to an attached tab while preserving its viewer and focused pane", async () => {
  vi.mocked(getHerdrSnapshot).mockResolvedValue(snapshot([["a", "split"]]));
  const first = local("a");
  const h = await mount([first]);
  expect(h.tabs()).toHaveLength(1);
  expect(h.tabs()[0].id).toBe(first.id);
  expect(h.tabs()[0].activePane).toBe(first.activePane);
  expect(h.tabs()[0].panes).toHaveLength(2);
  expect(h.tabs()[0].layout).toEqual({
    direction: "horizontal",
    children: h.tabs()[0].panes.map((pane) => ({ pane })),
  });
  expect(h.selected).not.toHaveBeenCalled();
  await h.refresh();
  const attached = h.tabs()[0];
  await h.refresh();
  expect(h.tabs()[0]).toBe(attached);
});

it("writes a shared tab move to Core and keeps a local move in the desktop layout", async () => {
  const first = local("first");
  const second = local("second");
  const shell = createTerminalTab("demo", undefined, "/workspace");
  const state = await mount([first, second, shell], false);
  await state.reorder(first, second, false);
  expect(moveHerdrCoreTab).toHaveBeenCalledExactlyOnceWith(
    "default",
    workspace,
    "tab-first",
    "tab-second",
    false,
  );
  expect(state.tabs()).toEqual([second, first, shell]);
  await state.reorder(shell, second, true);
  expect(state.tabs()).toEqual([shell, second, first]);
  expect(moveHerdrCoreTab).toHaveBeenCalledOnce();
});

it("follows shared tab insertion and reorder while keeping unrelated local tabs", async () => {
  vi.mocked(getHerdrSnapshot).mockResolvedValue(
    snapshot([["b"], ["new"], ["a"]]),
  );
  const first = local("a"),
    last = local("b");
  const shell = createTerminalTab("demo", undefined, "/workspace");
  shell.title = "Local";
  const h = await mount([first, shell, last]);
  expect(h.tabs().map(terminalTabName)).toEqual(["b", "Local", "new", "a"]);
  expect(h.tabs().find((tab) => tab.id === shell.id)).toBe(shell);
});

it("updates an existing split direction and removes closed viewers", async () => {
  vi.mocked(getHerdrSnapshot).mockResolvedValue(snapshot([["a", "split"]]));
  const h = await mount([local("a")]);
  const panes = h.tabs()[0].panes;
  const changed = snapshot([["a", "split"]]);
  changed.tabs[0].pane_layout = {
    direction: "vertical",
    children: [{ pane: "hc:split" }, { pane: "hc:a" }],
  };
  vi.mocked(getHerdrSnapshot).mockResolvedValue(changed);
  await h.refresh();
  expect(h.tabs()[0].layout).toEqual({
    direction: "vertical",
    children: [{ pane: panes[1] }, { pane: panes[0] }],
  });
  vi.mocked(getHerdrSnapshot).mockResolvedValue(snapshot([["a"]]));
  await h.refresh();
  expect(h.tabs()[0].panes).toEqual([panes[0]]);
});

it("keeps desktop-owned terminals when adding a shared split at the pane limit", async () => {
  vi.mocked(getHerdrSnapshot).mockResolvedValue(snapshot([["a"]]));
  const owned = createTerminalTab("demo", undefined, "/workspace");
  const shells = Array.from({ length: TERMINAL_PANE_LIMIT - 2 }, () =>
    createTerminalTab("other", undefined, "/other"),
  );
  const active = await mount([owned, ...shells]);
  await active.own(owned.activePane, "a");
  vi.mocked(getHerdrSnapshot).mockResolvedValue(
    snapshot([["a", "split", "overflow"]]),
  );
  await active.refresh();
  expect(active.tabs().flatMap((tab) => tab.panes)).toHaveLength(
    TERMINAL_PANE_LIMIT,
  );
  const tab = active.tabs().find((item) => item.id === owned.id)!;
  expect(tab.panes).toContain(owned.activePane);
  expect(tab.panes).toHaveLength(2);
  expect(tab.paneAttachments?.[owned.activePane]).toBeUndefined();
});

it("ignores a previous checkout's delayed snapshot and keeps tabs when reading fails", async () => {
  let release: (value: HerdrSnapshot) => void = () => {};
  vi.mocked(getHerdrSnapshot).mockReturnValueOnce(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  const first = local("a");
  const h = await mount([first]);
  vi.mocked(getHerdrSnapshot).mockRejectedValue(new Error("unavailable"));
  await h.navigate("/other");
  await act(async () => release(snapshot([["old"]])));
  expect(h.tabs()).toEqual([first]);
});

it("keeps equal terminal addresses in different Core sessions independent", async () => {
  const first = local("a");
  const review = local("a");
  review.paneAttachments![review.activePane].target.session = "hc:review";
  vi.mocked(getHerdrSnapshot).mockImplementation(async (session) =>
    session === "default" ? snapshot([["a", "split"]]) : snapshot([["a"]]),
  );
  const h = await mount([first, review]);
  expect(h.tabs().find((tab) => tab.id === first.id)?.panes).toHaveLength(2);
  expect(h.tabs().find((tab) => tab.id === review.id)?.panes).toEqual(
    review.panes,
  );
  expect(
    h.tabs().find((tab) => tab.id === review.id)?.paneAttachments?.[
      review.activePane
    ]?.target.session,
  ).toBe("hc:review");
});

it.each([undefined, "horizontal"] as const)(
  "reuses a terminal published before the %s action returns",
  async (direction) => {
    vi.mocked(getHerdrSnapshot).mockResolvedValue(snapshot([["a"]]));
    let finish: (value: {
      target: HerdrTarget;
      output: null;
    }) => void = () => {};
    vi.mocked(runHerdrAction).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const h = await mount([local("a")]);
    let pending: Promise<void> = Promise.resolve();
    await act(async () => {
      pending = h.run(direction);
    });
    vi.mocked(getHerdrSnapshot).mockResolvedValue(
      snapshot(direction ? [["a", "new"]] : [["a"], ["new"]]),
    );
    await h.refresh();
    const attached = h.tabs().map((tab) => ({ id: tab.id, panes: tab.panes }));
    await act(async () => {
      finish({ target: target("new"), output: null });
      await pending;
    });
    expect(h.tabs().map((tab) => ({ id: tab.id, panes: tab.panes }))).toEqual(
      attached,
    );
    if (!direction) expect(h.selected).toHaveBeenLastCalledWith(attached[1].id);
  },
);

it("does not reopen a tab closed while its snapshot is in flight", async () => {
  vi.mocked(getHerdrSnapshot).mockResolvedValue(snapshot([["a"]]));
  const first = local("a");
  const h = await mount([first]);
  let release: (value: HerdrSnapshot) => void = () => {};
  vi.mocked(getHerdrSnapshot).mockReturnValue(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  await h.refresh();
  await h.remove(first.id);
  await act(async () => release(snapshot([["a", "split"]])));
  expect(h.tabs()).toEqual([]);
});

it("updates shared topology inside a mixed tab while retaining its local shell", async () => {
  const first = local("a");
  const mixed = splitTerminalPane(first, "local-shell", "horizontal");
  const shared = snapshot([["a", "new"]]);
  shared.tabs[0].pane_layout = {
    direction: "vertical",
    children: [{ pane: "hc:new" }, { pane: "hc:a" }],
  };
  vi.mocked(getHerdrSnapshot).mockResolvedValue(shared);
  const h = await mount([mixed]);
  const tab = h.tabs()[0];
  const added = tab.panes.find(
    (pane) => tab.paneAttachments?.[pane]?.target.pane_id === "hc:new",
  )!;
  expect(tab.layout).toEqual({
    direction: "horizontal",
    children: [
      {
        direction: "vertical",
        children: [{ pane: added }, { pane: first.activePane }],
      },
      { pane: "local-shell" },
    ],
  });
  expect(tab.activePane).toBe("local-shell");
});

it("selects the committed tab when polling and creation finish in the same batch", async () => {
  vi.mocked(getHerdrSnapshot).mockResolvedValue(snapshot([["a"]]));
  let finish: (value: { target: HerdrTarget; output: null }) => void = () => {};
  vi.mocked(runHerdrAction).mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const h = await mount([local("a")]);
  let pending = Promise.resolve();
  await act(async () => {
    pending = h.run();
  });
  let release: (value: HerdrSnapshot) => void = () => {};
  vi.mocked(getHerdrSnapshot).mockReturnValueOnce(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    release(snapshot([["a"], ["new"]]));
    finish({ target: target("new"), output: null });
    await pending;
  });
  expect(h.tabs()).toHaveLength(2);
  expect(h.selected).toHaveBeenLastCalledWith(h.tabs()[1].id);
});

it("polls only the restored Space when two Spaces share a checkout", async () => {
  const live = snapshot([["a"], ["b"], ["c"], ["d"], ["e"], ["other"]]);
  const other = local("other");
  const second = "hc:space/second";
  live.panes[5].workspace_id = second;
  live.tabs[5].workspace_id = second;
  other.paneAttachments![other.activePane].target.workspace_id = second;
  vi.mocked(getHerdrSnapshot).mockResolvedValue(live);
  const first = await mount([local("a")]);
  const last = await mount([other]);
  await first.refresh();
  expect(first.tabs().map(terminalTabName)).toEqual(["a", "b", "c", "d", "e"]);
  expect(last.tabs().map(terminalTabName)).toEqual(["other"]);
});
