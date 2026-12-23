// @vitest-environment jsdom
import { act, useRef } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { useHerdrAttachment } from "../useHerdrAttachment";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("leaves a newer navigation in place when the previous attachment is still on screen", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const path = "/projects/demo";
  const setTabs = vi.fn();
  function Harness({ ready }: { ready: boolean }) {
    useHerdrAttachment({
      ready,
      visible: true,
      projectId: "demo",
      path,
      tabs: useRef([]),
      setTabs,
      setActiveIds: () => {},
      rememberActive: () => {},
      initializedRef: useRef(false),
      onError: () => {},
    });
    return <output>{useLocation().pathname}</output>;
  }
  window.history.replaceState(
    {
      key: "previous",
      idx: 0,
      usr: {
        herdrAttachment: {
          project_id: "demo",
          path,
          target: {
            session: "default",
            workspace_id: "hc:space/demo",
            pane_id: "hc:t1",
            terminal_id: "hc:one",
            revision: 0,
            agent_session: null,
          },
        },
      },
    },
    "",
    "/project/demo",
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  const render = (ready: boolean) =>
    act(async () =>
      root.render(
        <BrowserRouter>
          <Harness ready={ready} />
        </BrowserRouter>,
      ),
    );
  try {
    await render(false);
    // The router has pushed the next destination but React has not rendered it.
    window.history.pushState(
      { key: "next", idx: 1, usr: null },
      "",
      "/project/next",
    );
    await render(true);
    expect(host.textContent).toBe("/project/demo");
    expect(window.location.pathname).toBe("/project/next");
    expect(setTabs).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    window.history.replaceState(null, "", "/");
    vi.unstubAllGlobals();
  }
});
