// @vitest-environment jsdom
import { act, StrictMode, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import type { HerdrTarget } from "../../integrations/herdr/contracts";
import {
  setActiveHerdrTerminal,
  useActiveHerdrTerminal,
  watchActiveHerdrTerminal,
} from "../activeHerdrTerminal";

const target = (pane: string): HerdrTarget => ({
  session: "default",
  workspace_id: "w1",
  pane_id: pane,
  terminal_id: pane,
  revision: 1,
  agent_session: null,
});

let root: Root | undefined;
afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  setActiveHerdrTerminal(undefined);
});

function Workspace({ pane }: { pane: string }) {
  useLayoutEffect(() => setActiveHerdrTerminal(target(pane)), [pane]);
  return <p>tab {pane}</p>;
}

function Sidebar() {
  return <p>sidebar {useActiveHerdrTerminal()?.pane_id ?? "none"}</p>;
}

it("lets a tab switch commit before the sidebar follows the terminal on screen", async () => {
  (
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement("div");
  root = createRoot(host);
  const controls: { show: (pane: string) => void } = { show: () => {} };
  const watched: Array<string | undefined> = [];
  const stop = watchActiveHerdrTerminal((next) => watched.push(next?.pane_id));
  function App() {
    const [pane, setPane] = useState("a");
    useLayoutEffect(() => {
      controls.show = setPane;
    }, []);
    return (
      <>
        <Workspace pane={pane} />
        <Sidebar />
      </>
    );
  }
  await act(async () =>
    root?.render(
      <StrictMode>
        <App />
      </StrictMode>,
    ),
  );
  expect(host.textContent).toBe("tab asidebar a");

  await act(async () => {
    flushSync(() => controls.show("b"));
    // The switch is on screen; the sidebar was not made to re-render with it.
    expect(host.textContent).toBe("tab bsidebar a");
    // Code that acts on the terminal on screen hears of it at once.
    expect(watched.at(-1)).toBe("b");
  });
  expect(host.textContent).toBe("tab bsidebar b");

  await act(async () => setActiveHerdrTerminal(undefined));
  expect(host.textContent).toBe("tab bsidebar none");
  stop();
});
