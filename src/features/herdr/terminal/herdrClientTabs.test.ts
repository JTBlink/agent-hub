import { expect, it } from "vitest";
import { attachHerdrClient, attachHerdrWorkspaceTabs } from "./herdrClientTabs";
import { terminalTabName } from "../../../lib/terminalTabName";
import {
  createTerminalTab,
  TERMINAL_PANE_LIMIT,
} from "../../../lib/terminalLayout";

const opened = {
  project_id: "demo",
  path: "/projects/demo",
  target: {
    session: "default",
    workspace_id: "w1",
    pane_id: "w1:p1",
    terminal_id: "one",
    revision: 1,
    agent_session: null,
  },
};
it("reuses a toolbar client across workspaces and removes a duplicate menu client without touching other sessions or shells", () => {
  const toolbar = createTerminalTab("demo", undefined, opened.path);
  toolbar.title = "My terminal";
  toolbar.paneAttachments = { [toolbar.activePane]: opened };
  const duplicate = createTerminalTab("demo", undefined, opened.path);
  duplicate.herdrTarget = opened.target;
  const shell = createTerminalTab("demo", undefined, opened.path);
  const other = createTerminalTab("demo", undefined, opened.path);
  other.herdrTarget = { ...opened.target, session: "review" };
  const next = {
    ...opened,
    target: { ...opened.target, workspace_id: "w2", pane_id: "w2:p2" },
  };
  const result = attachHerdrClient([toolbar, duplicate, shell, other], next);
  expect(result.tabId).toBe(toolbar.id);
  expect(result.tabs.map((tab) => tab.id)).toEqual([
    toolbar.id,
    shell.id,
    other.id,
  ]);
  expect(result.tabs[0].title).toBe("My terminal");
  expect(result.tabs[0].paneAttachments?.[toolbar.activePane]).toEqual(next);
  expect(result.tabs[1]).toBe(shell);
  expect(result.tabs[2]).toBe(other);
});
it("removes only a redundant Herdr pane from a split and retains its local shell", () => {
  const retained = { ...createTerminalTab("demo"), herdrTarget: opened.target };
  const split = createTerminalTab("demo");
  split.panes.push("client");
  split.paneAttachments = { client: opened };
  const result = attachHerdrClient([retained, split], opened);
  expect(result.tabs[1].panes).toEqual([split.activePane]);
  expect(result.tabs[1].paneAttachments).toEqual({});
});
it("converts the preferred shell only when the session has no client", () => {
  const shell = createTerminalTab("demo");
  const result = attachHerdrClient([shell], opened, {
    tab: shell,
    pane: shell.activePane,
  });
  expect(result.tabs).toHaveLength(1);
  expect(result.tabId).toBe(shell.id);
  expect(result.tabs[0].paneAttachments?.[shell.activePane]).toEqual(opened);
});

it("opens a new client when the preferred pane is attached to another session", () => {
  const previous = {
    ...createTerminalTab("demo"),
    herdrTarget: { ...opened.target, session: "review" },
  };
  const result = attachHerdrClient([previous], opened, {
    tab: previous,
    pane: previous.activePane,
  });
  expect(result.tabs).toHaveLength(2);
  expect(result.tabs[0]).toBe(previous);
  expect(result.tabId).not.toBe(previous.id);
});

it("keeps different Core terminals attached even when they belong to the same session", () => {
  const first = {
    ...opened,
    target: { ...opened.target, pane_id: "hc:t1", terminal_id: "hc:one" },
  };
  const second = {
    ...opened,
    target: { ...opened.target, pane_id: "hc:t2", terminal_id: "hc:two" },
  };
  const initial = attachHerdrClient([], first);
  const both = attachHerdrClient(initial.tabs, second);
  const reselected = attachHerdrClient(both.tabs, first);
  expect(both.tabs).toHaveLength(2);
  expect(reselected.tabs).toHaveLength(2);
  expect(reselected.tabId).toBe(initial.tabId);
});

it("opens named Core tabs in document order and keeps the requested tab selected", () => {
  const first = {
    ...opened,
    title: "Build",
    target: { ...opened.target, pane_id: "hc:t1", terminal_id: "hc:one" },
  };
  const second = {
    ...opened,
    title: "Review",
    target: { ...opened.target, pane_id: "hc:t2", terminal_id: "hc:two" },
  };
  const result = attachHerdrWorkspaceTabs(
    [],
    second,
    [first, second],
    () => undefined,
  );
  expect(result.tabs.map(terminalTabName)).toEqual(["Build", "Review"]);
  expect(result.tabId).toBe(result.tabs[1].id);

  const renamed = { ...first, title: "Build and test" };
  const reopened = attachHerdrWorkspaceTabs(
    result.tabs,
    renamed,
    [renamed, second],
    () => undefined,
  );
  expect(reopened.tabs.map((tab) => tab.id)).toEqual(
    result.tabs.map((tab) => tab.id),
  );
  expect(reopened.tabs.map(terminalTabName)).toEqual([
    "Build and test",
    "Review",
  ]);
  expect(reopened.tabId).toBe(result.tabs[0].id);
});

it("reserves the last pane for the selected Core tab", () => {
  const first = {
    ...opened,
    target: { ...opened.target, pane_id: "hc:t1", terminal_id: "hc:one" },
  };
  const second = {
    ...opened,
    target: { ...opened.target, pane_id: "hc:t2", terminal_id: "hc:two" },
  };
  const existing = Array.from({ length: TERMINAL_PANE_LIMIT - 1 }, () =>
    createTerminalTab(opened.project_id),
  );
  const result = attachHerdrWorkspaceTabs(
    existing,
    second,
    [first, second],
    () => undefined,
  );
  expect(result.tabs.slice(0, -1)).toEqual(existing);
  const selected = result.tabs.at(-1)!;
  expect(selected.paneAttachments?.[selected.activePane]?.target).toEqual(
    second.target,
  );
  expect(result.tabId).toBe(selected.id);
});

it("opens two panes of a Core tab in a single top tab and reselects either pane", () => {
  const first = {
    ...opened,
    tab_id: "shared-build",
    title: "Build",
    target: { ...opened.target, pane_id: "hc:t1", terminal_id: "hc:one" },
  };
  const second = {
    ...first,
    target: { ...first.target, pane_id: "hc:t2" },
  };
  const result = attachHerdrWorkspaceTabs(
    [],
    second,
    [first, second],
    () => undefined,
  );
  expect(result.tabs.map(terminalTabName)).toEqual(["Build"]);
  const [tab] = result.tabs;
  expect(tab.panes.map((pane) => tab.paneAttachments?.[pane]?.target)).toEqual([
    first.target,
    second.target,
  ]);
  expect(tab.activePane).toBe(tab.panes[1]);
  const reopened = attachHerdrWorkspaceTabs(
    result.tabs,
    first,
    [first, second],
    () => undefined,
  );
  expect(reopened.tabId).toBe(tab.id);
  expect(reopened.tabs[0].activePane).toBe(tab.panes[0]);
  expect(reopened.tabs[0].panes).toEqual(tab.panes);
});
