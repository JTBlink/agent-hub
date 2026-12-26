// @vitest-environment jsdom
import { getHerdrSnapshot } from "@app/herdr";
import { act, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { HerdrSnapshot } from "../../../integrations/herdr/contracts";
import { createTerminalTab } from "../../../lib/terminalLayout";
import { terminalTabName } from "../../../lib/terminalTabName";
import type { PaneControl } from "../TerminalPane";
import { TerminalTabPanes } from "../TerminalTabPanes";
import { terminalPaneProps } from "../terminalPaneProps";
import { useCoreTerminalSync, useOwnedCorePanes } from "../useCoreTerminalSync";

vi.mock("@app/herdr", async (original) => ({
  ...(await original<typeof import("@app/herdr")>()),
  getHerdrSnapshot: vi.fn(),
}));
vi.mock("../TerminalPane", () => ({ TerminalPane: () => null }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("shows live and explicitly named Core panes under the shared tab name", async () => {
  const target = {
    session: "default",
    pane_id: "hc:t1",
    terminal_id: "hc:identity",
    workspace_id: "hc:space/demo",
    revision: 0,
    agent_session: null,
  };
  const initial = createTerminalTab("demo", undefined, "/workspace");
  const snapshot = (title?: string, paneTitle?: string): HerdrSnapshot => ({
    version: "herdr-core",
    workspaces: [],
    agents: [],
    tabs: [
      {
        workspace_id: target.workspace_id,
        tab_id: "tab",
        label: "Review shortcut",
      },
    ],
    panes: [
      {
        ...target,
        tab_id: "tab",
        cwd: "/workspace",
        focused: true,
        agent_status: "idle",
        agent: "codex",
        name: null,
        title,
        pane_title: paneTitle,
      },
    ],
  });
  function Workspace() {
    const [tabs, setTabs] = useState([initial]);
    const { owned, onCoreReady } = useOwnedCorePanes();
    useCoreTerminalSync(true, tabs, setTabs, owned);
    useLayoutEffect(
      () => onCoreReady(initial.activePane, target),
      [onCoreReady],
    );
    const controls = useRef(new Map<string, PaneControl>());
    const activeTarget = useRef<PaneControl>(null);
    const tab = tabs[0];
    return (
      <>
        <h2>{terminalTabName(tab)}</h2>
        <TerminalTabPanes
          tab={tab}
          zoomedPane=""
          visible
          controls={controls}
          activeTarget={activeTarget}
          setTabs={setTabs}
          close={() => {}}
          split={() => {}}
          canSplit={() => true}
          toggleZoom={() => {}}
          paneProps={terminalPaneProps}
          onHerdrActivity={() => {}}
        />
      </>
    );
  }

  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(getHerdrSnapshot).mockResolvedValue(
    snapshot("Initial conversation"),
  );
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const refresh = async (title?: string, paneTitle?: string) => {
    vi.mocked(getHerdrSnapshot).mockResolvedValue(snapshot(title, paneTitle));
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
  };
  const paneTitle = () =>
    host.querySelector("[data-terminal-pane-title]")?.textContent;
  try {
    await act(async () => root.render(<Workspace />));
    expect(paneTitle()).toBe("Initial conversation");
    await refresh("Updated conversation", "Pinned pane name");
    expect(paneTitle()).toBe("Pinned pane name");
    await refresh("Updated conversation");
    expect(paneTitle()).toBe("Updated conversation");
    expect(host.querySelector("h2")?.textContent).toBe("Review shortcut");
    await refresh();
    expect(paneTitle()).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
