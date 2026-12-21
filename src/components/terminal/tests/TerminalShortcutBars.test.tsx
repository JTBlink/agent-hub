// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { TerminalShortcutBars } from "../TerminalShortcutBars";
import { groupShortcuts } from "../../../lib/terminalToolbar";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("folds only the suffix that does not fit and keeps custom order after activation and resize", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const run = vi.fn();
  let width = 260;
  let measure = () => {};
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(callback: () => void) {
        measure = callback;
      }
      observe() {}
      disconnect() {}
    },
  );
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return new DOMRect(
        0,
        0,
        this.getAttribute("role") === "group" ? width : 60,
        32,
      );
    },
  );
  const entries = ["Build", "Test", "Busy", "Missing", "Review"].map(
    (label) => ({
      id: label,
      label,
      icon: "terminal",
      visible: true,
      action: "command",
      command: "build",
    }),
  );
  const grouped = groupShortcuts(
    entries,
    new Set(["Test", "Review"]),
    new Set(["Review"]),
  );
  const render = (key: string) =>
    act(async () =>
      root.render(
        <TerminalShortcutBars
          {...grouped}
          projectKey={key}
          label={(entry) => entry.label}
          launchingId="Busy"
          unavailable={(entry) => (entry.id === "Missing" ? "Unavailable" : "")}
          run={run}
          openEditor={vi.fn()}
          projectEnabled
          projectLoading={false}
        />,
      ),
    );
  const visible = () =>
    [...host.querySelectorAll('[role="group"] > :not([inert]) > button')].map(
      (button) => button.textContent,
    );
  const menu = () =>
    host.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]');
  const items = () => [
    ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
  ];
  try {
    await render("one");
    expect(visible()).toEqual(["Build", "Test", "Busy"]);
    expect(menu()?.textContent).toBe("+2");
    await act(async () => menu()!.click());
    expect(items().map((item) => item.textContent)).toEqual([
      "Missing",
      "Review",
    ]);
    expect(items()[0].disabled).toBe(true);
    expect(document.activeElement).toBe(items()[1]);
    await act(async () => items()[1].click());
    expect(run).toHaveBeenCalledExactlyOnceWith(
      grouped.shortcuts[4],
      undefined,
    );
    expect(visible()).toEqual(["Build", "Test", "Busy"]);
    expect(items()).toHaveLength(0);
    await act(async () => menu()!.click());
    await render("two");
    expect(items()).toHaveLength(0);
    width = 300;
    await act(async () => measure());
    expect(menu()).toBeNull();
    expect(visible()).toEqual(entries.map((entry) => entry.label));
    width = 90;
    await act(async () => measure());
    expect(menu()?.textContent).toBe("+5");
    await act(async () => menu()!.click());
    expect(items()[2].disabled).toBe(true);
    expect(run).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
