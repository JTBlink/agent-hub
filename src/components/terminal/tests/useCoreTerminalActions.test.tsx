// @vitest-environment jsdom
import { act, createRef, useImperativeHandle } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { createTerminalTab } from "../../../lib/terminalLayout";
import { splitTerminalPane } from "../../../lib/terminalPaneLayout";
import {
  openCorePane,
  useCoreTerminalActions,
} from "../useCoreTerminalActions";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: class {} }));

it.each(["horizontal", "vertical"] as const)(
  "maps a %s split to a distinct Herdr Core terminal",
  (direction) => {
    const tab = createTerminalTab("project", undefined, "/workspace");
    const first = {
      session: "default",
      workspace_id: "hc:workspace",
      pane_id: "hc:t1",
      terminal_id: "hc:identity-one",
      revision: 0,
      agent_session: null,
    };
    tab.paneAttachments = {
      [tab.activePane]: {
        project_id: "project",
        path: "/workspace",
        target: first,
      },
    };
    const second = {
      ...first,
      pane_id: "hc:t2",
      terminal_id: "hc:identity-two",
    };
    const result = openCorePane(tab, "new-pane", second, direction);
    expect(result.activePane).toBe("new-pane");
    expect(result.layout).toEqual({
      direction,
      children: [{ pane: tab.activePane }, { pane: "new-pane" }],
    });
    expect(result.paneAttachments?.[tab.activePane]?.target).toEqual(first);
    expect(result.paneAttachments?.["new-pane"]?.target).toEqual(second);
  },
);

it("reports a closing tab only when the close ends the whole tab", async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const single = createTerminalTab("project", undefined, "/workspace");
  const split = splitTerminalPane(
    createTerminalTab("project", undefined, "/workspace"),
    "second",
    "horizontal",
  );
  const onClosing = vi.fn();
  const setTabs = vi.fn();
  const close = createRef<ReturnType<typeof useCoreTerminalActions>["close"]>();
  function Actions() {
    const actions = useCoreTerminalActions(
      setTabs,
      vi.fn(),
      vi.fn(),
      single.id,
      { current: new Map() },
      [single, split],
      vi.fn(),
      onClosing,
    );
    useImperativeHandle(close, () => actions.close);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  await act(async () => root.render(<Actions />));
  expect(await close.current!(split, "second")).toBe(true);
  expect(onClosing).not.toHaveBeenCalled();
  expect(await close.current!(single, single.activePane)).toBe(true);
  expect(onClosing.mock.calls).toEqual([
    [single.id, true],
    [single.id, false],
  ]);
  expect(setTabs).toHaveBeenCalledTimes(2);
  await act(async () => root.unmount());
});
