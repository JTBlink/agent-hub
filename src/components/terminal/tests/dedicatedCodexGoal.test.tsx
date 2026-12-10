// @vitest-environment jsdom
import { act, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { getHerdrSnapshot, runHerdrAction } from "@app/herdr";
import type { HerdrPane } from "../../../integrations/herdr/contracts";
import type { TerminalTab } from "../../../lib/terminalLayout";
import {
  terminalLaunchFor,
  type ToolbarEntry,
} from "../../../lib/terminalToolbar";
import { useTerminalTabCreation } from "../useTerminalTabCreation";

vi.mock("@app/herdr", async (original) => ({
  ...(await original<typeof import("@app/herdr")>()),
  getHerdrSnapshot: vi.fn(),
  openHerdrWorkspace: vi.fn(),
  runHerdrAction: vi.fn(),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("runs a multiline Codex goal in the same dedicated tab on repeated clicks", async () => {
  const path = "/projects/demo";
  const entry: ToolbarEntry = {
    id: "finish-worktree",
    action: "agent",
    agent: "codex",
    target: "herdr",
    label: "Finish worktree",
    prompt: "/goal Finish the worktree\n1. Verify\n2. Commit",
    icon: "merge",
    visible: true,
    new_tab: true,
    dedicated_tab: true,
  };
  const launch = terminalLaunchFor(entry)!;
  const pane: HerdrPane = {
    workspace_id: "hc:demo",
    pane_id: "hc:finish",
    terminal_id: "hc:identity",
    tab_id: "finish-tab",
    cwd: path,
    focused: true,
    agent: "codex",
    agent_status: "idle",
    agent_session: { app: "codex", identity: "agent-1" },
    name: null,
    desktop_owned: true,
    desktop_shortcut_id: entry.id,
    revision: 0,
  };
  let published = false;
  vi.mocked(getHerdrSnapshot).mockImplementation(async () => ({
    version: "herdr-core",
    workspaces: [],
    tabs: [],
    panes: published ? [{ ...pane }] : [],
    agents: [],
  }));
  const send = vi.mocked(runHerdrAction);
  const onError = vi.fn();
  function Workspace() {
    const [tabs, setTabs] = useState<TerminalTab[]>([]);
    const tabRef = useRef(tabs);
    useLayoutEffect(() => {
      tabRef.current = tabs;
    }, [tabs]);
    const { quickLaunch } = useTerminalTabCreation({
      target: "demo",
      path,
      canAdd: tabs.length < 1,
      ready: true,
      activeTarget: useRef(null),
      tabs: tabRef,
      controls: useRef(new Map()),
      initialized: useRef(false),
      openHerdrTerminal: vi.fn(),
      setTabs,
      setActiveId: vi.fn(),
      onError,
    });
    return (
      <>
        <button onClick={() => void quickLaunch(entry, launch)}>Run</button>
        {tabs.map(({ id, quickLaunch }) => (
          <div role="tab" key={id}>
            {quickLaunch?.kind === "agent" && quickLaunch.shortcut_id}
          </div>
        ))}
      </>
    );
  }
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <Workspace />
        </MemoryRouter>,
      ),
    );
    const click = () => host.querySelector("button")!.click();
    const tick = () => act(async () => vi.advanceTimersByTimeAsync(1000));
    await act(async () => {
      click();
      click();
    });
    const tabs = () => [...host.querySelectorAll('[role="tab"]')];
    expect(tabs().map((tab) => tab.textContent)).toEqual([entry.id]);
    const [dedicatedTab] = tabs();
    published = true;
    await tick();
    expect(send).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ pane_id: pane.pane_id, revision: 0 }),
      "dedicated_prompt",
      entry.prompt,
    );

    await act(async () => click());
    for (const status of ["working", "blocked"]) {
      pane.agent_status = status;
      await tick();
      await act(async () => click());
    }
    expect(send).toHaveBeenCalledTimes(1);

    pane.agent_status = "done";
    pane.revision = 1;
    await tick();
    await act(async () => {
      click();
      click();
    });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({ pane_id: pane.pane_id, revision: 1 }),
      "fresh_codex_prompt",
      entry.prompt,
    );
    expect(tabs()).toEqual([dedicatedTab]);
    expect(onError.mock.calls.every(([message]) => !message)).toBe(true);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
