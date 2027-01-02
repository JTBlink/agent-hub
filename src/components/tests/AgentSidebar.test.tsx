// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { MAX_DELIVERY_IMAGES, readImageAsPng } from "../../lib/deliveryImages";
import { makeProject, makeTool } from "../../../tests/fixtures/workspace";
import { useDefaultAgentKey } from "../../hooks/useDefaultAgentKey";
import type { TerminalPaneProps } from "../terminal/terminalPaneTypes";
import { AgentSidebar } from "../AgentSidebar";
import {
  AgentSidebarContext,
  useAgentSidebarController,
} from "../../hooks/useAgentSidebar";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@app/herdr", () => ({
  getHerdrInventory: vi.fn().mockResolvedValue({ core_installed: false }),
}));
vi.mock("../../hooks/useDefaultAgentKey", () => ({
  useDefaultAgentKey: vi.fn(() => ""),
}));
vi.mock("../terminal/TerminalPane", () => ({
  TerminalPane: ({ quickLaunch }: TerminalPaneProps) => (
    <output>{JSON.stringify(quickLaunch)}</output>
  ),
}));
vi.mock("../../hooks/useProjectWorktrees", () => ({
  cachedProjectWorktrees: () => [],
}));
vi.mock("../../lib/deliveryImages", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/deliveryImages")>()),
  readImageAsPng: vi.fn(),
}));

it("keeps the composer draft when a machine replaces the captured context", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const container = document.createElement("div");
  const root = createRoot(container);
  function Workbench() {
    const sidebar = useAgentSidebarController();
    return (
      <AgentSidebarContext.Provider value={sidebar}>
        <button
          onClick={(event) =>
            sidebar.openContext(
              {
                id: "machine",
                sections: [{ id: "machine", title: "Build host", fields: [] }],
              },
              event.currentTarget,
            )
          }
        >
          Use machine
        </button>
        <AgentSidebar
          id={sidebar.panelId}
          visible
          request={sidebar.request ?? { id: "initial", instruction: "Draft" }}
          projects={[]}
          tools={[]}
          onClose={sidebar.hide}
          onBusyChange={sidebar.setBusy}
          onContextChange={sidebar.setContext}
        />
      </AgentSidebarContext.Provider>
    );
  }
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <Workbench />
        </MemoryRouter>,
      ),
    );
    await act(async () => container.querySelector("button")!.click());
    expect(container.textContent).toContain("Build host");
    expect(container.querySelector("textarea")?.value).toBe("Draft");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("attaches each distinct image once per paste, regardless of file name", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(readImageAsPng).mockImplementation(async (file) =>
    file.name === "different.png" ? "dHdv" : "b25l",
  );
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <AgentSidebar
            id="agent-sidebar"
            visible
            request={{ id: "paste-test" }}
            projects={[]}
            tools={[]}
            onClose={vi.fn()}
            onBusyChange={vi.fn()}
            onContextChange={vi.fn()}
          />
        </MemoryRouter>,
      );
    });
    const input = container.querySelector("textarea")!;
    async function paste(files: File[]) {
      const event = new Event("paste", { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", { value: { files } });
      await act(async () => {
        input.dispatchEvent(event);
      });
    }
    const thumbnails = () =>
      Array.from(container.querySelectorAll('img[src^="data:image/png"]'));
    const image = new File(["one"], "image.png", { type: "image/png" });
    const copy = new File(["one"], "copy.png", { type: "image/png" });
    const different = new File(["two"], "different.png", { type: "image/png" });

    await paste([image, copy, different]);
    expect(thumbnails().map((image) => image.getAttribute("src"))).toEqual([
      "data:image/png;base64,b25l",
      "data:image/png;base64,dHdv",
    ]);

    // A separate paste can attach the same image again. Repeated entries in
    // this paste should use only one remaining slot.
    await paste(Array<File>(MAX_DELIVERY_IMAGES).fill(image));
    expect(thumbnails()).toHaveLength(3);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  }
});

it("waits for the configured agent before opening a guided canvas conversation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  const root = createRoot(host);
  const request = {
    id: "canvas",
    openTerminal: true,
    sections: [{ id: "flow", title: "Review" }],
    terminalGuide: { label: "Insert", prompt: "Read canvas context" },
  };
  const render = () =>
    act(async () =>
      root.render(
        <MemoryRouter>
          <AgentSidebar
            id="sidebar"
            visible
            request={request}
            projects={[makeProject()]}
            tools={[makeTool("codex"), makeTool("claude_code")]}
            onClose={vi.fn()}
            onBusyChange={vi.fn()}
            onContextChange={vi.fn()}
          />
        </MemoryRouter>,
      ),
    );
  try {
    vi.mocked(useDefaultAgentKey).mockReturnValue(undefined);
    await render();
    expect(host.querySelector("output")).toBeNull();
    vi.mocked(useDefaultAgentKey).mockReturnValue("claude_code");
    await render();
    expect(
      JSON.parse(host.querySelector("output")!.textContent!),
    ).toMatchObject({
      agent: "claude",
      sidebar_agent: true,
      prompt: request.terminalGuide.prompt,
    });
  } finally {
    vi.mocked(useDefaultAgentKey).mockReturnValue("");
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
