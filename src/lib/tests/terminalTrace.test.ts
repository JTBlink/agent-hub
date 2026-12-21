// @vitest-environment jsdom
import { expect, it } from "vitest";
import {
  createTerminalPane,
  createTerminalTab,
  readTerminalLayout,
  writeTerminalLayout,
} from "../terminalLayout";
import { removeTerminalPane, splitTerminalPane } from "../terminalPaneLayout";

it("keeps the actual split parent and never replays a shortcut origin on restore", () => {
  const tab = createTerminalTab("project", undefined, undefined, {
    source: "external",
    shortcut: "codex",
  });
  const second = createTerminalPane();
  const third = createTerminalPane();
  const split = splitTerminalPane(
    splitTerminalPane(tab, second, "horizontal"),
    third,
    "vertical",
  );
  expect(split.origins).toEqual({
    [tab.activePane]: { source: "external", shortcut: "codex" },
    [second]: { source: "split", parent: tab.activePane },
    [third]: { source: "split", parent: second },
  });
  const remaining = removeTerminalPane(split, third);
  expect(remaining.origins?.[third]).toBeUndefined();
  writeTerminalLayout({
    tabs: [remaining],
    activeIds: {},
    lastActiveId: tab.id,
  });
  expect(readTerminalLayout().tabs[0].origins).toBeUndefined();
});
