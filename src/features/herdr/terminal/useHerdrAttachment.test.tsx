// @vitest-environment jsdom
import { act, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { useHerdrAttachment } from "./useHerdrAttachment";
import {
  type TerminalTab,
  createTerminalTab,
} from "../../../lib/terminalLayout";
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
it.each([false, true])(
  "preserves the existing client when newTab is %s and reports startup warnings",
  async (newTab) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const target = {
      session: "default",
      workspace_id: "w1",
      pane_id: "w1:p1",
      terminal_id: "one",
      revision: 1,
      agent_session: null,
    };
    const initial = {
      ...createTerminalTab("demo", undefined, "/projects/demo"),
      herdrTarget: target,
      title: "My terminal",
    };
    const nextTarget = { ...target, pane_id: "w1:p2", terminal_id: "two" };
    const error = vi.fn();
    function Harness() {
      const [tabs, setTabs] = useState<TerminalTab[]>([initial]);
      const tabRef = useRef(tabs);
      const initialized = useRef(false);
      useLayoutEffect(() => {
        tabRef.current = tabs;
      }, [tabs]);
      useHerdrAttachment({
        ready: true,
        visible: true,
        projectId: "demo",
        path: "/projects/demo",
        tabs: tabRef,
        setTabs,
        setActiveIds: () => {},
        rememberActive: () => {},
        initializedRef: initialized,
        onError: error,
      });
      return (
        <output>
          {tabs.length}:
          {tabs[0].paneAttachments?.[tabs[0].activePane]?.target.pane_id}:
          {tabs[0].title}
        </output>
      );
    }
    const host = document.createElement("div");
    const root = createRoot(host);
    try {
      await act(async () =>
        root.render(
          <MemoryRouter
            initialEntries={[
              {
                pathname: "/project/demo",
                state: {
                  herdrAttachment: {
                    project_id: "demo",
                    path: "/projects/demo",
                    target: nextTarget,
                    newTab,
                    warning: "Inspect startup",
                  },
                },
              },
            ]}
          >
            <Harness />
          </MemoryRouter>,
        ),
      );
      expect(host.textContent).toBe("1:w1:p2:My terminal");
      expect(error).toHaveBeenCalledWith("Inspect startup");
    } finally {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  },
);

it("selects the existing owner pane when its shared Core terminal is opened from the sidebar", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const path = "/projects/demo";
  const tab = createTerminalTab("demo", undefined, path);
  const target = {
    session: "default",
    workspace_id: "hc:space/project",
    pane_id: "hc:t1",
    terminal_id: "hc:one",
    revision: 0,
    agent_session: null,
  };
  const remember = vi.fn();
  function Harness() {
    const [tabs, setTabs] = useState([tab]);
    const tabRef = useRef(tabs);
    const controls = useRef(
      new Map([
        [
          tab.activePane,
          {
            sessionId: "local-session",
            cwd: path,
            focus: vi.fn(),
            inputRevision: () => 0,
            ownsFocus: () => false,
            coreTerminal: {
              session: target.session,
              pane_id: target.pane_id,
              terminal_id: target.terminal_id,
            },
          },
        ],
      ]),
    );
    const initializedRef = useRef(false);
    useLayoutEffect(() => {
      tabRef.current = tabs;
    }, [tabs]);
    useHerdrAttachment({
      ready: true,
      visible: true,
      projectId: "demo",
      path,
      tabs: tabRef,
      controls,
      setTabs,
      setActiveIds: () => {},
      rememberActive: remember,
      initializedRef,
      onError: () => {},
    });
    return <output>{JSON.stringify(tabs)}</output>;
  }
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter
          initialEntries={[
            {
              pathname: "/project/demo",
              state: { herdrAttachment: { project_id: "demo", path, target } },
            },
          ]}
        >
          <Harness />
        </MemoryRouter>,
      ),
    );
    expect(JSON.parse(host.textContent ?? "")).toEqual([tab]);
    expect(remember).toHaveBeenCalledExactlyOnceWith(tab.id);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
