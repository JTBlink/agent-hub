// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { TerminalTabs } from "./TerminalTabs";
import { createTerminalTab } from "../../lib/terminalLayout";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("reveals an offscreen selected tab, including when a shortcut reselects it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const first = createTerminalTab("demo");
  const second = createTerminalTab("demo");
  const tabs = [first, second];
  const select = (activeId: string, selectionRevision = 0) =>
    act(async () =>
      root.render(
        <TerminalTabs
          tabs={tabs}
          projects={[]}
          activeId={activeId}
          {...{ selectionRevision }}
          scoped
          onSelect={() => {}}
        />,
      ),
    );
  try {
    await select(first.id);
    const strip = host.querySelector<HTMLElement>('[role="tablist"]')!;
    Object.defineProperty(strip, "clientWidth", { value: 100 });
    for (const [index, tab] of Array.from(strip.children).entries()) {
      Object.defineProperties(tab, {
        offsetLeft: { value: index * 80 },
        offsetWidth: { value: 80 },
      });
    }
    await select(second.id);
    expect(strip.scrollLeft).toBe(60);
    strip.scrollLeft = 0;
    await select(second.id);
    expect(strip.scrollLeft).toBe(0);
    await select(second.id, 1);
    expect(strip.scrollLeft).toBe(60);
    await select(first.id);
    expect(strip.scrollLeft).toBe(0);
    expect(document.activeElement).toBe(document.body);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("drags a tab onto a neighbor without changing the active terminal", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const first = { ...createTerminalTab("demo"), title: "First" };
  const second = { ...createTerminalTab("demo"), title: "Second" };
  const onSelect = vi.fn();
  const move = vi.fn();
  const drag = (button: HTMLElement, type: string) => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", {
      value: { setData: vi.fn() },
    });
    button.dispatchEvent(event);
    return event.defaultPrevented;
  };
  try {
    await act(async () =>
      root.render(
        <TerminalTabs
          tabs={[first, second]}
          projects={[]}
          activeId={first.id}
          scoped
          onSelect={onSelect}
          onMove={move}
        />,
      ),
    );
    const [source, destination] =
      host.querySelectorAll<HTMLButtonElement>('[role="tab"]');
    expect(source.draggable).toBe(true);
    await act(async () => {
      drag(source, "dragstart");
    });
    await act(async () => {
      expect(drag(destination, "dragover")).toBe(true);
    });
    await act(async () => {
      drag(destination, "drop");
    });
    expect(move).toHaveBeenCalledExactlyOnceWith(first, second, false);
    expect(onSelect).not.toHaveBeenCalled();
    expect(source.getAttribute("aria-selected")).toBe("true");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("renames from the context menu, cancels edits and restores the automatic Herdr name when cleared", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const initial = { ...createTerminalTab("demo"), herdrSession: "work" };
  const selected = vi.fn();
  const newTab = vi.fn();
  const closeTab = vi.fn();
  function Harness() {
    const [tab, setTab] = useState(initial);
    return (
      <TerminalTabs
        tabs={[tab]}
        projects={[]}
        activeId={tab.id}
        scoped
        onClose={closeTab}
        onNew={newTab}
        onSelect={selected}
        onRename={(_, title) => setTab({ ...tab, title: title || undefined })}
      />
    );
  }
  const tabButton = () =>
    host.querySelector<HTMLButtonElement>('[role="tab"]')!;
  const edit = () => host.querySelector<HTMLInputElement>("input")!;
  const key = (element: HTMLElement, key: string) =>
    act(async () => {
      element.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      );
    });
  const change = (value: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(edit(), value);
      edit().dispatchEvent(new Event("input", { bubbles: true }));
    });
  try {
    await act(async () => root.render(<Harness />));
    expect(tabButton().textContent).toBe("herdr-work");
    await act(async () => {
      tabButton().dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          clientX: 300,
          clientY: 120,
        }),
      );
    });
    expect(document.querySelector('[role="menu"]')).toBeTruthy();
    expect(selected).not.toHaveBeenCalled();
    const choose = async (label: string) =>
      act(async () =>
        document
          .querySelector<HTMLButtonElement>(
            `[role="menuitem"][title="${label}"]`,
          )!
          .click(),
      );
    await choose("terminal.renameTab");
    expect(document.activeElement).toBe(edit());
    await change("  Review  ");
    await key(edit(), "Enter");
    expect(tabButton().textContent).toBe("Review");
    expect(document.activeElement).toBe(tabButton());
    await key(tabButton(), "F2");
    await change("Discard");
    await key(edit(), "Escape");
    expect(tabButton().textContent).toBe("Review");
    await key(tabButton(), "F2");
    await change(" ");
    await key(edit(), "Enter");
    expect(tabButton().textContent).toBe("herdr-work");
    await key(tabButton(), "ContextMenu");
    await choose("terminal.newMenu");
    expect(newTab).toHaveBeenCalledOnce();
    await key(tabButton(), "ContextMenu");
    await choose("common.close");
    expect(closeTab).toHaveBeenCalledWith(initial);
    expect(selected).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
