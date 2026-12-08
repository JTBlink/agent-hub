// @vitest-environment jsdom
import { act, useContext, useState } from "react";
import { createRoot } from "react-dom/client";
import { Link, MemoryRouter, useLocation } from "react-router-dom";
import { expect, it, vi } from "vitest";
import {
  AgentSidebarContext,
  useAgentPageContext,
  useAgentSidebarController,
} from "./useAgentSidebar";

function PageContext({
  label,
  priority,
  enabled,
}: {
  label: string;
  priority?: number;
  enabled?: boolean;
}) {
  useAgentPageContext(
    () => ({
      id: label,
      title: label,
      fields: [
        { label: "Items", value: 0 },
        { label: "Missing", value: undefined },
      ],
    }),
    { priority, enabled },
  );
  return null;
}

function CaptureContext() {
  const sidebar = useContext(AgentSidebarContext)!;
  const { key } = useLocation();
  return (
    <>
      <button
        type="button"
        onClick={() => sidebar.setContext(sidebar.readContext(key)!)}
      >
        Capture
      </button>
      <output>{JSON.stringify(sidebar.request)}</output>
    </>
  );
}

function Workbench() {
  const sidebar = useAgentSidebarController();
  const { pathname } = useLocation();
  const [details, setDetails] = useState(true);
  return (
    <AgentSidebarContext.Provider value={sidebar}>
      <Link to="/next">Next</Link>
      <button type="button" onClick={() => setDetails(false)}>
        Close details
      </button>
      <PageContext
        label={pathname === "/next" ? "Next page" : "Overview"}
        priority={-1}
      />
      <PageContext
        label="Selected item"
        enabled={pathname === "/" && details}
      />
      <CaptureContext />
    </AgentSidebarContext.Provider>
  );
}

it("captures the visible feature, falls back after closing details, and keeps the captured snapshot across navigation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <Workbench />
        </MemoryRouter>,
      ),
    );
    const click = (title: string) =>
      act(async () => {
        const control = [
          ...host.querySelectorAll<HTMLElement>("button, a"),
        ].find((node) => node.textContent === title);
        if (!control) throw new Error(`Missing ${title}`);
        control.click();
      });
    const captured = () =>
      JSON.parse(host.querySelector("output")!.textContent!);
    await click("Capture");
    expect(captured()).toMatchObject({
      id: "Selected item",
      sections: [
        { title: "Selected item", fields: [{ label: "Items", value: "0" }] },
      ],
    });
    await click("Close details");
    await click("Capture");
    expect(captured().id).toBe("Overview");
    await click("Next");
    expect(captured().id).toBe("Overview");
    await click("Capture");
    expect(captured().id).toBe("Next page");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
