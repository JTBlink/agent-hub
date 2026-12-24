// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useDeferredPaneMount } from "../useDeferredPaneMount";

function Tab({ name, urgent }: { name: string; urgent: boolean }) {
  return useDeferredPaneMount(urgent) ? <i data-tab={name} /> : null;
}

const mounted = (host: HTMLElement) =>
  [...host.querySelectorAll("[data-tab]")].map((node) =>
    node.getAttribute("data-tab"),
  );

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});
afterEach(() => vi.useRealTimers());

it("mounts the urgent tab first and the others one at a time", async () => {
  const host = document.createElement("div");
  const root = createRoot(host);
  const render = (shown: string, names = ["a", "b", "c"]) =>
    act(async () =>
      root.render(
        names.map((name) => (
          <Tab key={name} name={name} urgent={name === shown} />
        )),
      ),
    );
  await render("b");
  expect(mounted(host)).toEqual(["b"]);
  await act(async () => vi.advanceTimersToNextTimer());
  expect(mounted(host)).toEqual(["a", "b"]);
  await act(async () => vi.advanceTimersToNextTimer());
  expect(mounted(host)).toEqual(["a", "b", "c"]);

  // A mounted tab keeps its terminal when another tab is shown.
  await render("a");
  expect(mounted(host)).toEqual(["a", "b", "c"]);

  // Selecting a waiting tab does not wait for its turn; closing one frees it.
  await render("a", ["a", "b", "c", "d", "e", "f"]);
  await render("f", ["a", "b", "c", "e", "f"]);
  expect(mounted(host)).toEqual(["a", "b", "c", "f"]);
  await act(async () => vi.runAllTimers());
  expect(mounted(host)).toEqual(["a", "b", "c", "e", "f"]);
  await act(async () => root.unmount());
});
