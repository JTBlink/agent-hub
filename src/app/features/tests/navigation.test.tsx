// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Link } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import { SidebarActivityBar } from "../../../components/SidebarActivityBar";
import { automationOverviewCache } from "../../../lib/automationOverviewCache";
import * as api from "../../../lib/tauri";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: { count: number }) =>
      options ? `${key} ${options.count}` : key,
    i18n: { language: "en" },
  }),
}));
vi.mock("../../../lib/tauri", () => ({
  getAutomationOverview: vi.fn(async () => ({
    tasks: [],
    issues: [],
    hermes_installed: false,
  })),
  onAutomationChanged: vi.fn(async () => () => {}),
}));
vi.mock("@app/product", () => ({
  productConfig: {
    sidebar: {
      primary: ["example", "automation"],
      bottom: [],
      defaultPanel: "example",
    },
  },
}));
vi.mock("@app/features", () => ({
  featureModules: [
    {
      id: "example",
      sidebar: {
        id: "example-panel",
        kind: "panel",
        labelKey: "example.title",
        icon: () => <svg aria-hidden="true" />,
        component: () => <p>Example panel</p>,
      },
    },
  ],
}));

afterEach(() => {
  automationOverviewCache.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("dispatches an independently contributed panel without adding a builtin activity entry", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const select = vi.fn();
  await act(async () =>
    root.render(
      <MemoryRouter>
        <SidebarActivityBar
          panelOpen
          panelId="panel"
          selectedPanel="example-panel"
          manualSelection
          onSelectPanel={select}
          gitSidebarOpen={false}
          onSelectGit={vi.fn()}
        />
      </MemoryRouter>,
    ),
  );
  const button = host.querySelector<HTMLButtonElement>(
    '[aria-label="example.title"]',
  );
  expect(button?.getAttribute("aria-expanded")).toBe("true");
  await act(async () => button?.click());
  expect(select).toHaveBeenCalledWith("example-panel");
  await act(async () => root.unmount());
  host.remove();
});

it("keeps global automation errors current across project switches without rescanning on navigation", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  vi.useFakeTimers();
  const task: api.AutomationTask = {
    id: "cleanup",
    name: "Cleanup",
    identifier: null,
    bundle_id: null,
    icon: null,
    source: "launchd",
    origin: "agent_hub",
    can_edit: true,
    can_run: true,
    definition: null,
    revision: null,
    is_builtin: false,
    schedule: "Daily",
    project: null,
    next_run: null,
    last_run: null,
    status: "active",
    last_result: null,
    command: null,
    prompt: null,
    location: "",
  };
  const overview: api.AutomationOverview = {
    tasks: [task],
    issues: [{ source: "launchd", message: "A source could not be read" }],
    hermes_installed: false,
  };
  vi.mocked(api.getAutomationOverview)
    .mockResolvedValueOnce(overview)
    .mockResolvedValueOnce({
      ...overview,
      tasks: [
        { ...task, status: "error", project: "/one" },
        { ...task, id: "second", status: "error", project: "/two" },
        { ...task, id: "global", status: "error", project: null },
        { ...task, id: "healthy", project: "/one" },
      ],
    })
    .mockResolvedValueOnce(overview);
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/project/one"]}>
          <Link to="/project/two">Switch</Link>
          <SidebarActivityBar
            panelOpen={false}
            panelId="panel"
            selectedPanel="example-panel"
            manualSelection={false}
            onSelectPanel={vi.fn()}
            gitSidebarOpen={false}
            onSelectGit={vi.fn()}
          />
        </MemoryRouter>,
      ),
    );
    const link = host.querySelector('a[href="/automation"]')!;
    const reminder = () => link.querySelector('[role="status"]')?.textContent;
    expect(reminder() ?? "").toBe("");
    const change = vi.mocked(api.onAutomationChanged).mock.calls.at(-1)?.[0];
    expect(change).toBeTypeOf("function");
    await act(async () => {
      change?.();
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(reminder()).toBe("automation.abnormalTasks 3");
    expect(api.getAutomationOverview).toHaveBeenCalledTimes(2);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16000);
      host.querySelector<HTMLAnchorElement>('a[href="/project/two"]')!.click();
    });
    expect(reminder()).toBe("automation.abnormalTasks 3");
    expect(api.getAutomationOverview).toHaveBeenCalledTimes(2);
    await act(async () => {
      change?.();
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(reminder() ?? "").toBe("");
  } finally {
    await act(async () => root.unmount());
  }
});
