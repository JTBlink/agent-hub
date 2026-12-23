// @vitest-environment jsdom
import { act, createRef, useImperativeHandle, useRef } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { makeProject } from "../../../../tests/fixtures/workspace";
import { createTerminalTab } from "../../../lib/terminalLayout";
import { useTerminalLayout } from "../useTerminalLayout";

vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(), Channel: class {} }));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});

it("releases a previous checkout's tab when its update lands after the switch", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  vi.mocked(invoke).mockImplementation(async (command) =>
    command === "terminal_list" ? [] : undefined,
  );
  const projects = ["one", "two"].map((id) => ({
    ...makeProject(),
    id,
    path: `/projects/${id}`,
  }));
  const layout = createRef<ReturnType<typeof useTerminalLayout>>();
  function Harness({ id }: { id: string }) {
    const value = useTerminalLayout(projects, true, {
      projectId: id,
      path: `/projects/${id}`,
      initialize: true,
      coreSnapshot: useRef(null),
    });
    useImperativeHandle(layout, () => value);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  const render = (id: string) =>
    act(async () =>
      root.render(
        <MemoryRouter>
          <Harness id={id} />
        </MemoryRouter>,
      ),
    );
  const owners = () => layout.current!.tabs.map((tab) => tab.projectId);
  try {
    await render("one");
    expect(owners()).toEqual(["one"]);
    await render("two");
    expect(owners()).toEqual(["two"]);
    await act(async () =>
      layout.current!.setTabs((tabs) => [
        createTerminalTab("one", undefined, "/projects/one"),
        ...tabs,
      ]),
    );
    expect(owners()).toEqual(["two"]);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
