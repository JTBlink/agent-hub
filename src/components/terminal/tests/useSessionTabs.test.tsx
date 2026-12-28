// @vitest-environment jsdom
import { act, useLayoutEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TerminalTab } from "../../../lib/terminalLayout";
import { useSessionTabs } from "../useSessionTabs";
import { useDevelopmentTabs } from "../useDevelopmentTabs";

const path = "/projects/demo";
const tab = (id: string, session?: string, core = true): TerminalTab => ({
  id,
  projectId: "demo",
  worktreePath: path,
  panes: [id],
  activePane: id,
  direction: "horizontal",
  ...(session && {
    paneAttachments: {
      [id]: {
        project_id: "demo",
        path,
        target: {
          session,
          workspace_id: "hc:space/demo",
          pane_id: core ? `hc:${id}` : "w1:p1",
          terminal_id: id,
          revision: 1,
          agent_session: null,
        },
        ...(core ? { tab_id: id } : {}),
      },
    },
  }),
});

let state: {
  ids: string[];
  activeId: string;
  displayed?: string;
  closing: (id: string, closing: boolean) => void;
  session?: string;
  setTabs: (tabs: TerminalTab[]) => void;
  setActiveId: (id: string) => void;
};
function Strip({ initial, scope }: { initial: TerminalTab[]; scope: string }) {
  const [tabs, setTabs] = useState(initial);
  const [activeId, setActiveId] = useState(initial[0].id);
  const strip = useSessionTabs(
    tabs,
    scope ? activeId : "",
    {},
    scope,
    setActiveId,
  );
  const { active, visibleTabs, closing } = useDevelopmentTabs(
    strip,
    activeId,
    setTabs,
    setActiveId,
  );
  useLayoutEffect(() => {
    state = {
      ids: visibleTabs.map(({ id }) => id),
      session: strip.session,
      activeId,
      displayed: active?.id,
      closing: closing.mark,
      setTabs,
      setActiveId,
    };
  }, [visibleTabs, strip.session, activeId, active, closing]);
  return null;
}

let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  root = createRoot(document.createElement("div"));
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
const render = (initial: TerminalTab[], scope = "demo") =>
  act(async () => root.render(<Strip initial={initial} scope={scope} />));

const d1 = tab("d1", "default");
const d2 = tab("d2", "default");
const r1 = tab("r1", "hc:review");

it("keeps the session while a plain Shell is selected and after it closes", async () => {
  const shell = tab("shell");
  await render([d1, shell, r1]);
  await act(async () => state.setActiveId("shell"));
  expect(state.ids).toEqual(["d1", "shell"]);
  await act(async () => state.setTabs([d1, r1]));
  expect(state).toMatchObject({ ids: ["d1"], activeId: "d1" });
});

it("returns to the previous session when a legacy TUI tab closes", async () => {
  const tui = tab("tui", "tui:legacy", false);
  await render([d1, d2, tui, r1]);
  await act(async () => state.setActiveId("tui"));
  expect(state.ids).toEqual(["d1", "d2", "tui", "r1"]);
  expect(state.displayed).toBe("tui");
  await act(async () => state.closing("tui", true));
  expect(state.displayed).toBe("d2");
  expect(state.ids).toEqual(["d1", "d2"]);
  await act(async () => state.setTabs([d1, d2, r1]));
  expect(state).toMatchObject({ ids: ["d1", "d2"], activeId: "d2" });
});

it("keeps another Core tab selected even when a legacy TUI follows it", async () => {
  const tui = tab("tui", "tui:legacy", false);
  await render([d1, d2, tui, r1]);
  await act(async () => state.setTabs([d2, tui, r1]));
  expect(state).toMatchObject({ ids: ["d2", "tui"], activeId: "d2" });
  await act(async () => state.closing("d2", true));
  expect(state.displayed).toBeUndefined();
  await act(async () => state.closing("d2", false));
  expect(state.displayed).toBe("d2");
  await act(async () => state.setTabs([tui, r1]));
  expect(state).toMatchObject({ ids: ["tui"], session: "default" });
  expect(state.displayed).toBeUndefined();
  await act(async () => state.setActiveId("tui"));
  expect(state.displayed).toBe("tui");
});

it("keeps an emptied strip in its session across pages but not checkouts", async () => {
  const initial = [r1, d1];
  await render(initial);
  await act(async () => state.setTabs([d1]));
  expect(state).toMatchObject({ ids: [], session: "hc:review" });
  await render(initial, "");
  await render(initial);
  expect(state).toMatchObject({ ids: [], session: "hc:review" });
  await render(initial, "other");
  expect(state).toMatchObject({ ids: ["d1"], session: undefined });
});

it("switches between Spaces in one session without merging their tabs", async () => {
  const other = tab("other", "default");
  other.paneAttachments!.other.target.workspace_id = "hc:space/second";
  const shell = tab("shell");
  await render([d1, other, d2, shell]);
  expect(state.ids).toEqual(["d1", "d2", "shell"]);
  await act(async () => state.setActiveId("other"));
  expect(state.ids).toEqual(["other", "shell"]);
  await act(async () => state.setActiveId("shell"));
  expect(state.ids).toEqual(["other", "shell"]);
  await act(async () => state.setActiveId("d2"));
  expect(state.ids).toEqual(["d1", "d2", "shell"]);
});

it("keeps the last Space when returning to a checkout on a local shell", async () => {
  const other = tab("other", "default");
  other.paneAttachments!.other.target.workspace_id = "hc:space/second";
  const initial = [d1, other, tab("shell")];
  await render(initial);
  await act(async () => state.setActiveId("other"));
  await act(async () => state.setActiveId("shell"));
  await render(initial, "elsewhere");
  await render(initial);
  expect(state.ids).toEqual(["other", "shell"]);
});

it("takes the session and Space from the same split tab", async () => {
  const mixed = tab("mixed", "hc:review");
  mixed.panes.push("local");
  mixed.activePane = "local";
  await render([d1, mixed, r1]);
  await act(async () => state.setActiveId("mixed"));
  expect(state.ids).toEqual(["mixed", "r1"]);
});
