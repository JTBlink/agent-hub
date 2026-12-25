// @vitest-environment jsdom
import { act } from "react";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { ApplicationManagerRoute } from "../../../app/applicationManagerRoute";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApplicationManager } from "../ApplicationManager";
import { ApplicationExecutions } from "../ApplicationExecutions";
import { SidebarVisibilityContext } from "../../../hooks/sidebarVisibility";
import type { Batch, Overview } from "../api";

const backend = vi.hoisted(() => ({
  execute: vi.fn(),
  readOverview: vi.fn(),
  readHistory: vi.fn(),
  saveCatalog: vi.fn(),
  setupBuildTools: vi.fn(),
}));
vi.mock("../api", async (load) => ({
  ...(await load<typeof import("../api")>()),
  ...backend,
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: { count?: number }) =>
      values?.count === undefined ? key : `${key}:${values.count}`,
  }),
}));

const host = document.createElement("div");
const testSidebar = document.createElement("div");
let root: ReturnType<typeof createRoot>;

const overview: Overview = {
  catalog: [
    {
      id: "codex",
      name: "Codex",
      category: "agent",
      program: "codex",
      mac_bundle: null,
      recipes: {
        macos: {
          manager: "npm",
          package: "@openai/codex",
          download_url: "https://www.npmjs.com/package/@openai/codex",
        },
        linux: {
          manager: "npm",
          package: "@openai/codex",
          download_url: "https://www.npmjs.com/package/@openai/codex",
        },
      },
    },
  ],
  machines: [
    {
      target: {
        id: "local",
        name: "Local",
        os: "macos",
        arch: "aarch64",
        online: true,
        local: true,
      },
      installed: {},
      error: null,
    },
    {
      target: {
        id: "remote:demo",
        name: "demo",
        os: "linux",
        arch: "x86_64",
        online: true,
        local: false,
      },
      installed: {},
      error: null,
    },
    {
      target: {
        id: "remote:offline",
        name: "offline",
        os: "linux",
        arch: "x86_64",
        online: false,
        local: false,
      },
      installed: {},
      error: null,
    },
  ],
  remote_error: null,
  agent: "codex",
  sessions: ["default"],
};

function button(text: string) {
  const result = [...host.querySelectorAll("button")].find(
    (item) => item.textContent?.trim() === text,
  );
  if (!result) throw new Error(`Button not found: ${text}`);
  return result;
}

function installationTab(
  tab: "installed" | "notInstalled",
  label = "applications.machineApps",
) {
  const tablist = host.querySelector(`[role="tablist"][aria-label="${label}"]`);
  const result = [...(tablist?.querySelectorAll("button") ?? [])].find((item) =>
    item.textContent?.startsWith(`applications.${tab}`),
  );
  if (!result) throw new Error(`Installation tab not found: ${tab}`);
  return result;
}

async function openMachine(name: string) {
  const findApp = () =>
    [...host.querySelectorAll<HTMLButtonElement>("button[aria-expanded]")].find(
      (item) => item.textContent?.startsWith("Codex"),
    );
  let app = findApp();
  if (!app) {
    const missing = installationTab("notInstalled", "applications.catalog");
    await act(async () => missing.click());
    app = findApp();
  }
  if (!app) throw new Error("Codex catalog entry is missing");
  if (app.getAttribute("aria-expanded") === "false") {
    await act(async () => app.click());
  }
  const machine = [...host.querySelectorAll("button")].find((item) =>
    item.textContent?.startsWith(name + "applications."),
  );
  if (!machine) throw new Error(`Machine missing from the catalog: ${name}`);
  await act(async () => machine.click());
}

function disclosure(text: string) {
  const summary = [...host.querySelectorAll("summary")].find(
    (element) => element.textContent?.trim() === text,
  );
  if (!summary) throw new Error(`Disclosure not found: ${text}`);
  return summary;
}

function checkbox(label: string) {
  const panel = [
    ...host.querySelectorAll('[role="tabpanel"]:not([hidden])'),
  ].find((item) =>
    item.getAttribute("aria-labelledby")?.endsWith("-agentTools-tab"),
  );
  return [...(panel?.querySelectorAll("label") ?? [])]
    .find((item) => item.textContent?.includes(label))
    ?.querySelector<HTMLInputElement>("input[type=checkbox]");
}

async function selectPlanItems(labels: string[]) {
  for (const label of labels) {
    const input = checkbox(label);
    if (!input) throw new Error(`Checkbox not found: ${label}`);
    await act(async () => input.click());
  }
}

async function renderManagerWithSidebar() {
  document.body.append(testSidebar);
  await act(async () =>
    root.render(
      <SidebarVisibilityContext.Provider
        value={{
          routeSidebarContainer: testSidebar,
          resourcePanelVisible: true,
          setResourcePanelVisible: () => {},
        }}
      >
        <ApplicationManager />
      </SidebarVisibilityContext.Provider>,
    ),
  );
}

async function selectExtraMachine(testId: string) {
  const multi = [...testSidebar.querySelectorAll("button")].find(
    (item) => item.textContent === "applications.multiSelectTargets",
  );
  await act(async () => multi?.click());
  const row = [...testSidebar.querySelectorAll("button")].find((item) =>
    item.textContent?.startsWith(testId),
  );
  const target = row?.parentElement?.querySelector<HTMLInputElement>("input");
  expect(target?.disabled).toBe(false);
  await act(async () => target?.click());
}

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.resetAllMocks();
  backend.readOverview.mockResolvedValue(overview);
  backend.readHistory.mockResolvedValue([]);
  backend.execute.mockResolvedValue({
    id: "demo",
    session: "default",
    mode: "direct",
    started_at: 0,
    records: [],
  } satisfies Batch);
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<ApplicationManager />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  testSidebar.remove();
  vi.unstubAllGlobals();
});

it("shows status in the overview and installs only on the explicitly selected machine", async () => {
  await act(async () => button("applications.remote").click());
  expect(host.querySelector('button[aria-expanded="false"]')).toBeTruthy();
  expect(host.textContent).not.toContain("applications.agentInstall");
  expect(
    [...host.querySelectorAll("button")].map((item) => item.textContent),
  ).not.toContain("applications.install");
  expect(backend.execute).not.toHaveBeenCalled();
  await openMachine("demo");
  expect(host.querySelector("h1")?.textContent).toBe("demo");
  await act(async () => installationTab("notInstalled").click());
  await act(async () => button("applications.install").click());

  expect(backend.execute).toHaveBeenCalledExactlyOnceWith(
    "default",
    [{ target_id: "remote:demo", app_id: "codex", action: "install" }],
    "direct",
  );
  expect(host.querySelector("dialog")).toBeNull();
});

it("groups the overview by installation status in the selected machine scope", async () => {
  const demo = overview.machines[1];
  backend.readOverview.mockResolvedValue({
    ...overview,
    catalog: [
      ...overview.catalog,
      { ...overview.catalog[0], id: "tool", name: "Another tool" },
    ],
    machines: [
      overview.machines[0],
      { ...demo, installed: { codex: { version: "1.0.0", path: null } } },
    ],
  } satisfies Overview);
  await act(async () =>
    root.render(<ApplicationManager key="overview-tabs" />),
  );

  const installed = installationTab("installed", "applications.catalog");
  const missing = installationTab("notInstalled", "applications.catalog");
  expect(installed.getAttribute("aria-selected")).toBe("true");
  const panel = document.getElementById(
    installed.getAttribute("aria-controls")!,
  );
  panel?.focus();
  expect(document.activeElement).toBe(panel);
  expect(installed.textContent).toBe("applications.installed1");
  expect(host.textContent).toContain("Codex");
  expect(host.textContent).not.toContain("Another tool");

  await act(async () => missing.click());
  expect(host.textContent).toContain("Another tool");
  expect(host.textContent).not.toContain("Codex");
  await act(async () => button("applications.local").click());
  expect(missing.getAttribute("aria-selected")).toBe("true");
  expect(missing.textContent).toBe("applications.notInstalled2");
  expect(installed.textContent).toBe("applications.installed0");
  expect(host.textContent).toContain("Codex");
});

it("offers Agent installation next to direct installation on the selected machine", async () => {
  await openMachine("applications.local");
  await act(async () => installationTab("notInstalled").click());
  const direct = button("applications.install");
  const agent = button("applications.agentInstall");
  expect(direct.nextElementSibling).toBe(agent);
  await act(async () => agent.click());

  expect(backend.execute).toHaveBeenCalledExactlyOnceWith(
    "default",
    [{ target_id: "local", app_id: "codex", action: "install" }],
    "agent",
  );
  expect(host.querySelector("dialog")).toBeNull();
});

it("shows every application in its installation tab and shares the search across tabs", async () => {
  const catalog = [
    ...overview.catalog,
    ...Array.from({ length: 9 }, (_, index) => ({
      ...overview.catalog[0],
      id: `tool-${index + 1}`,
      name: `Tool ${index + 1}`,
    })),
  ];
  backend.readOverview.mockResolvedValue({
    ...overview,
    catalog,
    machines: [
      {
        ...overview.machines[0],
        installed: { codex: { version: "1.0.0", path: null } },
      },
    ],
  } satisfies Overview);
  await act(async () =>
    root.render(<ApplicationManager key="installation-tabs" />),
  );
  await openMachine("applications.local");

  const inventory = host.querySelector(
    '[role="tabpanel"][aria-labelledby$="-machineApps-tab"]',
  );
  const installed = installationTab("installed");
  const missing = installationTab("notInstalled");
  expect(installed.getAttribute("aria-selected")).toBe("true");
  expect(installed.textContent).toBe("applications.installed1");
  expect(inventory?.textContent).toContain("Codex");
  expect(inventory?.textContent).not.toContain("Tool 9");
  expect(missing.textContent).toBe("applications.notInstalled9");

  await act(async () =>
    installed.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }),
    ),
  );
  expect(document.activeElement).toBe(missing);
  expect(missing.getAttribute("aria-selected")).toBe("true");
  const panel = document.getElementById(missing.getAttribute("aria-controls")!);
  panel?.focus();
  expect(document.activeElement).toBe(panel);
  expect(inventory?.textContent).toContain("Tool 1");
  expect(inventory?.textContent).toContain("Tool 9");
  expect(inventory?.textContent).not.toContain("Codex");

  const search = host.querySelector<HTMLInputElement>(
    'input[aria-label="applications.searchApps"]',
  );
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set?.call(search, "Tool 9");
    search?.dispatchEvent(new Event("input", { bubbles: true }));
  });
  expect(missing.textContent).toBe("applications.notInstalled1");
  expect(inventory?.textContent).toContain("Tool 9");
  expect(inventory?.textContent).not.toContain("Tool 1");

  await act(async () => installed.click());
  expect(search?.value).toBe("Tool 9");
  expect(inventory?.textContent).toContain("applications.noApps");
});

it("shows Agent tools inside the selected machine", async () => {
  const sidebar = document.createElement("div");
  document.body.append(sidebar);
  try {
    await act(async () =>
      root.render(
        <SidebarVisibilityContext.Provider
          value={{
            routeSidebarContainer: sidebar,
            resourcePanelVisible: true,
            setResourcePanelVisible: () => {},
          }}
        >
          <ApplicationManager />
        </SidebarVisibilityContext.Provider>,
      ),
    );
    expect(
      host.querySelector('[role="tablist"][aria-label="applications.title"]'),
    ).toBeNull();
    const entries = [...sidebar.querySelectorAll("button")];
    expect(
      entries.some((item) =>
        ["applications.agentTools", "applications.quickBuild"].includes(
          item.textContent ?? "",
        ),
      ),
    ).toBe(false);
    const demo = entries.find((item) => item.textContent?.startsWith("demo"));
    await act(async () => demo?.click());
    expect(host.querySelector("h1")?.textContent).toBe("demo");
    expect(demo?.getAttribute("aria-current")).toBe("page");
    await act(async () => installationTab("notInstalled").click());
    expect(button("applications.install").disabled).toBe(false);
    const agent = button("applications.agentTools");
    await act(async () => agent.click());
    expect(host.querySelector("h1")?.textContent).toBe("demo");
    expect(agent.getAttribute("aria-selected")).toBe("true");
    expect(host.textContent).not.toContain("applications.targetMachines");
    expect(sidebar.querySelector("input[type=checkbox]")).toBeNull();
    const summary = entries.find(
      (item) => item.textContent === "applications.overview",
    );
    await act(async () => summary?.click());
    expect(host.querySelector("h1")?.textContent).toBe("applications.title");
    expect(host.textContent).not.toContain("applications.startAgentPlan");
    expect(
      entries.some((item) => item.textContent === "applications.history"),
    ).toBe(false);
  } finally {
    sidebar.remove();
  }
});

it("switches remote sources in the sidebar and leaves the old machine detail", async () => {
  const sessions = ["default", "hc:build-runner"];
  backend.readOverview.mockImplementation(async (session) => ({
    ...overview,
    sessions,
    machines:
      session === "default" ? overview.machines : [overview.machines[0]],
  }));
  await renderManagerWithSidebar();
  const source = testSidebar.querySelector<HTMLButtonElement>(
    '[role="combobox"][aria-label="applications.remoteSource"]',
  );
  expect(source?.textContent).toBe("applications.defaultSession");
  expect(host.querySelector('[role="combobox"]')).toBeNull();

  await openMachine("demo");
  await act(async () => source?.click());
  const alternate = [
    ...document.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((item) => item.textContent?.trim() === "build-runner");
  await act(async () => alternate?.click());

  expect(backend.readOverview.mock.lastCall?.[0]).toBe("hc:build-runner");
  expect(host.querySelector("h1")?.textContent).toBe("applications.title");
  expect(testSidebar.textContent).toContain("applications.local");
  expect(testSidebar.textContent).not.toContain("demo");
});

it("shows animated loading feedback instead of an empty catalog on first entry", async () => {
  let finishInventory: (value: Overview) => void = () => {};
  backend.readOverview.mockReturnValueOnce(
    new Promise<Overview>((resolve) => {
      finishInventory = resolve;
    }),
  );
  await act(async () => root.render(<ApplicationManager key="first-entry" />));

  const progress = [...host.querySelectorAll('[role="status"]')].find(
    (element) => element.textContent?.includes("applications.loadingInventory"),
  );
  expect(
    progress?.querySelector("svg.motion-safe\\:animate-spin"),
  ).toBeTruthy();
  expect(host.textContent).not.toContain("Codex");

  await act(async () => finishInventory(overview));
  expect(host.textContent).toContain("Codex");
  expect(host.textContent).not.toContain("applications.loadingInventory");
});

it("displays the catalog when execution history is still loading", async () => {
  backend.readHistory.mockReturnValueOnce(new Promise(() => {}));
  await act(async () => root.render(<ApplicationManager key="slow-history" />));

  expect(host.textContent).toContain("Codex");
  expect(button("applications.refresh").disabled).toBe(false);
});

it("offers a retry after an inventory request times out", async () => {
  vi.useFakeTimers();
  try {
    backend.readOverview.mockReturnValueOnce(new Promise(() => {}));
    await act(async () =>
      root.render(<ApplicationManager key="timed-out-entry" />),
    );

    await act(async () => vi.advanceTimersByTimeAsync(45_000));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "applications.inventoryTimeout",
    );
    expect(host.textContent).not.toContain("applications.loadingInventory");

    await act(async () => button("common.retry").click());
    expect(host.textContent).toContain("Codex");
    expect(host.querySelector('[role="alert"]')).toBeNull();
  } finally {
    vi.useRealTimers();
  }
});

it("keeps accepting machine results after the overview timeout", async () => {
  vi.useFakeTimers();
  try {
    let finishRemote = () => {};
    backend.readOverview.mockImplementationOnce((_, __, progress) => {
      progress({ stage: "catalog", overview: { ...overview, machines: [] } });
      finishRemote = () =>
        progress({ stage: "machine", machine: overview.machines[1] });
      return new Promise(() => {});
    });
    await act(async () =>
      root.render(<ApplicationManager key="slow-remote" />),
    );
    await act(async () => vi.advanceTimersByTimeAsync(45_000));
    expect(host.textContent).toContain("applications.inventoryTimeout");
    await act(async () => finishRemote());
    await openMachine("demo");
    await act(async () => installationTab("notInstalled").click());
    expect(button("applications.install").disabled).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it("keeps versions verified by a running batch when a stale inventory finishes", async () => {
  vi.useFakeTimers();
  try {
    const batch: Batch = {
      id: "background-batch",
      session: "default",
      mode: "direct",
      started_at: 0,
      records: [
        {
          change: { target_id: "local", app_id: "codex", action: "install" },
          target_name: "Local",
          app_name: "Codex",
          details: "",
          status: "running",
        },
      ],
    };
    backend.readHistory.mockResolvedValueOnce([batch]);
    backend.readHistory.mockResolvedValueOnce([
      {
        ...batch,
        records: [
          {
            ...batch.records[0],
            status: "success",
            installed: { version: "1.0.0", path: "/bin/codex" },
          },
        ],
      },
    ]);
    let finishScan: (result: Overview) => void = () => {};
    backend.readOverview.mockImplementationOnce((_, __, progress) => {
      progress({ stage: "catalog", overview });
      return new Promise<Overview>((resolve) => {
        finishScan = resolve;
      });
    });
    await act(async () =>
      root.render(<ApplicationManager key="existing-batch" />),
    );
    await act(async () => vi.advanceTimersByTimeAsync(1000));
    expect(host.textContent).toContain("1.0.0");
    await act(async () => finishScan(overview));
    expect(host.textContent).toContain("1.0.0");
  } finally {
    vi.useRealTimers();
  }
});

it("renders the catalog and local target while remote detection is pending", async () => {
  let finishScan: (value: Overview) => void = () => {};
  let finishLocal = () => {};
  backend.readOverview.mockImplementationOnce(
    (
      _session,
      _checkUpdates,
      progress: (event: {
        stage: string;
        overview?: Overview;
        machine?: Overview["machines"][number];
      }) => void,
    ) => {
      progress?.({
        stage: "catalog",
        overview: {
          ...overview,
          machines: [],
          sessions: ["default", "hc:test"],
        },
      });
      progress?.({
        stage: "machine",
        machine: { ...overview.machines[0], checking_versions: true },
      });
      finishLocal = () =>
        progress?.({ stage: "machine", machine: overview.machines[0] });
      return new Promise<Overview>((resolve) => {
        finishScan = resolve;
      });
    },
  );
  await act(async () => root.render(<ApplicationManager key="progressive" />));
  expect(host.textContent).toContain("Codex");
  const catalogHeader = host
    .querySelector('[aria-label="applications.searchApps"]')
    ?.closest("header");
  expect(
    catalogHeader?.querySelector(
      '[role="tablist"][aria-label="applications.catalog"]',
    ),
  ).toBeTruthy();
  expect(catalogHeader?.textContent).toContain("applications.installed");
  expect(
    catalogHeader?.querySelector('[aria-label="applications.machineScope"]'),
  ).toBeTruthy();
  const source = catalogHeader?.querySelector(
    '[role="combobox"][aria-label="applications.remoteSource"]',
  );
  expect(source?.textContent).toBe("applications.defaultSession");
  expect(
    catalogHeader?.querySelector('option[value="hc:test"]')?.textContent,
  ).toBe("test");
  expect(catalogHeader?.querySelector('[role="status"]')?.textContent).toBe(
    "applications.loadingRemaining",
  );
  expect(host.textContent).not.toContain("demo");
  await openMachine("applications.local");
  await act(async () => installationTab("notInstalled").click());
  expect(button("applications.install").disabled).toBe(true);
  await act(async () => finishLocal());
  expect(button("applications.install").disabled).toBe(false);
  expect(button("applications.refresh").disabled).toBe(false);
  await act(async () => button("applications.refresh").click());
  expect(backend.readOverview.mock.lastCall).toEqual([
    "default",
    true,
    undefined,
    "local",
  ]);
  await act(async () => button("applications.install").click());
  expect(backend.execute).toHaveBeenCalledExactlyOnceWith(
    "default",
    [{ target_id: "local", app_id: "codex", action: "install" }],
    "direct",
  );

  await act(async () => finishScan(overview));
  expect(button("applications.install").disabled).toBe(false);
  await act(async () => button("applications.overview").click());
  await openMachine("demo");
  expect(host.textContent).toContain("demo");
  expect(host.textContent).not.toContain("applications.loadingRemaining");
});

it("sends one Agent plan for installation and upgrades and only offers direct retries", async () => {
  const installedOverview: Overview = {
    ...overview,
    catalog: [
      ...overview.catalog,
      {
        id: "opencode",
        name: "OpenCode",
        category: "agent",
        program: "opencode",
        mac_bundle: null,
        recipes: {
          macos: {
            manager: "npm",
            package: "opencode-ai",
            download_url: "https://www.npmjs.com/package/opencode-ai",
          },
        },
      },
    ],
    machines: [
      {
        ...overview.machines[0],
        installed: {
          codex: {
            version: "1.0.0",
            path: null,
            available: "1.1.0",
            upgrade_recipe: { manager: "brew_cask", package: "codex" },
            upgrade_download_url:
              "https://github.com/openai/codex/releases/download/rust-v1.1.0/codex.tar.gz",
          },
        },
      },
      {
        ...overview.machines[1],
        installed: {
          codex: { version: "1.0.0", path: null, available: "1.2.0" },
        },
      },
    ],
  };
  const failed = (app_id: string, action: "install" | "upgrade") => ({
    change: { target_id: "local", app_id, action },
    target_name: "Local",
    app_name: app_id,
    status: "failed" as const,
    details: "",
  });
  backend.readOverview.mockResolvedValue(installedOverview);
  backend.readHistory.mockResolvedValue([
    {
      id: "failed-mixed",
      started_at: 0,
      session: "default",
      mode: "direct",
      records: [failed("codex", "upgrade"), failed("opencode", "install")],
    },
  ] satisfies Batch[]);
  await renderManagerWithSidebar();

  expect(
    [...host.querySelectorAll("button")].filter(
      (item) => item.textContent === "applications.upgrade" && !item.disabled,
    ),
  ).toHaveLength(0);
  expect(host.textContent).not.toContain("applications.upgradeAgent");
  await openMachine("applications.local");
  await act(async () => button("applications.agentTools").click());
  expect(button("applications.startAgentPlan").disabled).toBe(true);
  await selectExtraMachine("demo");
  await selectPlanItems(["Codex", "OpenCode"]);
  const plan = host.querySelector('[aria-label="applications.agentPlan"]');
  expect(plan?.querySelectorAll("li")).toHaveLength(3);
  expect(plan?.textContent).toContain("OpenCode");
  expect(plan?.textContent).toContain("Codex");
  expect(plan?.textContent).toContain("1.0.0 → 1.1.0");
  expect(plan?.textContent).toContain("1.0.0 → 1.2.0");
  expect(plan?.textContent).toContain(
    "https://github.com/openai/codex/releases/download/rust-v1.1.0/codex.tar.gz",
  );
  expect(plan?.textContent).toContain(
    "https://www.npmjs.com/package/@openai/codex",
  );
  await act(async () => button("applications.startAgentPlan").click());
  expect(backend.execute).toHaveBeenCalledExactlyOnceWith(
    "default",
    [
      { target_id: "local", app_id: "codex", action: "upgrade" },
      { target_id: "local", app_id: "opencode", action: "install" },
      { target_id: "remote:demo", app_id: "codex", action: "upgrade" },
    ],
    "agent",
  );
  expect(host.textContent).not.toContain("applications.history");
  expect(host.textContent).not.toContain("applications.lastExecution");
  await act(async () => root.render(<ApplicationExecutions back={vi.fn()} />));
  expect(button("applications.retryDirect")).toBeTruthy();
  expect(host.textContent).not.toContain("applications.retryAgent");
});

it("offers a download URL form without exposing the catalog JSON", async () => {
  await act(async () => button("applications.configuration").click());
  expect(host.querySelector("textarea")).toBeNull();
  expect(host.querySelector<HTMLInputElement>('input[type="url"]')?.value).toBe(
    "https://www.npmjs.com/package/@openai/codex",
  );
});

it("hides upgrade controls and excludes a machine whose application is already current", async () => {
  backend.readOverview.mockResolvedValue({
    ...overview,
    machines: [
      {
        ...overview.machines[0],
        installed: {
          codex: { version: "1.1.0", path: null, available: "1.1.0" },
        },
      },
    ],
  } satisfies Overview);
  await act(async () =>
    root.render(<ApplicationManager key="already-current" />),
  );

  expect(
    [...host.querySelectorAll("button")].some(
      (item) => item.textContent === "applications.upgrade",
    ),
  ).toBe(false);
  await openMachine("applications.local");
  expect(host.querySelector("h1")?.textContent).toBe("applications.local");
  expect(host.textContent).toContain("1.1.0");
  expect(
    [...host.querySelectorAll("button")].some(
      (item) => item.textContent === "applications.upgrade",
    ),
  ).toBe(false);
});

it("refreshes only the upgraded application after installation is verified", async () => {
  backend.readOverview.mockResolvedValue({
    ...overview,
    machines: [
      {
        ...overview.machines[0],
        installed: {
          codex: { version: "1.0.0", available: "1.1.0", path: "/bin/codex" },
        },
      },
    ],
  } satisfies Overview);
  await act(async () =>
    root.render(<ApplicationManager key="targeted-upgrade" />),
  );
  backend.readOverview.mockClear();
  backend.execute.mockResolvedValueOnce({
    id: "targeted",
    started_at: 0,
    mode: "direct",
    session: "default",
    records: [
      {
        change: { target_id: "local", app_id: "codex", action: "upgrade" },
        target_name: "Local",
        app_name: "Codex",
        status: "success",
        details: "Verified upgrade",
        installed: { version: "1.1.0", available: null, path: "/bin/codex" },
      },
    ],
  });
  await openMachine("applications.local");
  await act(async () => button("applications.upgrade").click());

  expect(backend.readOverview).not.toHaveBeenCalled();
  expect(host.textContent).toContain("1.1.0");
  expect(
    [...host.querySelectorAll("button")].some(
      (item) => item.textContent === "applications.upgrade",
    ),
  ).toBe(false);
});

it("offers one Agent installation entry and excludes targets where the app is installed", async () => {
  backend.readOverview.mockResolvedValue({
    ...overview,
    machines: overview.machines.map((machine) =>
      machine.target.id === "remote:demo"
        ? { ...machine, installed: { codex: { version: "1.0.0", path: null } } }
        : machine,
    ),
  } satisfies Overview);
  await renderManagerWithSidebar();
  await openMachine("applications.local");
  await act(async () => button("applications.agentTools").click());

  await selectExtraMachine("demo");
  await selectPlanItems(["Codex"]);
  const plan = host.querySelector('[aria-label="applications.agentPlan"]');
  expect(plan?.querySelectorAll("li")).toHaveLength(1);
  expect(plan?.textContent).toContain("applications.local");
  await act(async () => button("applications.startAgentPlan").click());

  expect(backend.execute).toHaveBeenCalledExactlyOnceWith(
    "default",
    [{ target_id: "local", app_id: "codex", action: "install" }],
    "agent",
  );
});

it.each([
  ["applications.local", "local"],
  ["demo", "remote:demo"],
])(
  "starts the build tool skill on %s with native defaults",
  async (name, targetId) => {
    backend.setupBuildTools.mockResolvedValue({
      id: "setup",
      started_at: 0,
      mode: "agent",
      session: "default",
      records: [],
    } satisfies Batch);
    await openMachine(name);
    await act(async () => button("applications.agentTools").click());

    expect(
      disclosure("applications.quickBuildOptions").parentElement?.hasAttribute(
        "open",
      ),
    ).toBe(false);
    expect(button("applications.startQuickBuild").disabled).toBe(false);
    await act(async () => button("applications.startQuickBuild").click());

    expect(backend.setupBuildTools).toHaveBeenCalledExactlyOnceWith("default", {
      target_id: targetId,
      platform: "native",
      architecture: "auto",
      developer_workstation: false,
      include_qt: false,
    });
    expect(backend.execute).not.toHaveBeenCalled();
  },
);

it("shows both Agent tools on one page and keeps the batch draft while configuring build tools", async () => {
  await openMachine("demo");
  await act(async () => button("applications.agentTools").click());
  const panel = host.querySelector(
    '[role="tabpanel"][aria-labelledby$="-agentTools-tab"]:not([hidden])',
  );
  expect(
    Array.from(
      panel?.querySelectorAll("h2") ?? [],
      (heading) => heading.textContent,
    ),
  ).toEqual(["applications.quickBuild", "applications.agentBatch"]);
  expect(panel?.querySelector('[role="tablist"]')).toBeNull();
  await selectPlanItems(["Codex"]);
  expect(button("applications.startAgentPlan").disabled).toBe(false);

  const options = disclosure("applications.quickBuildOptions");
  await act(async () => options.click());
  expect(options.parentElement?.hasAttribute("open")).toBe(true);
  expect(button("applications.startQuickBuild").disabled).toBe(false);
  expect(button("applications.startAgentPlan").disabled).toBe(false);
});

it("keeps the Core source and machine identity carried from fleet monitoring", async () => {
  await act(async () =>
    root.render(
      <ApplicationManager
        key="fleet-monitor-target"
        initialMachineId="remote:demo"
        initialSource="hc:lab"
        renderMachineAction={(id, session) => (
          <span>
            {session}/{id}
          </span>
        )}
      />,
    ),
  );
  expect(backend.readOverview).toHaveBeenCalledWith(
    "hc:lab",
    false,
    expect.any(Function),
  );
  expect(host.querySelector("h1")?.textContent).toBe("demo");
  expect(host.textContent).toContain("hc:lab/remote:demo");
});

it("restores the viewed machine and tool tab after checking monitoring and drops an ineligible batch target", async () => {
  document.body.append(testSidebar);
  await act(async () =>
    root.render(
      <SidebarVisibilityContext.Provider
        value={{
          routeSidebarContainer: testSidebar,
          resourcePanelVisible: true,
          setResourcePanelVisible: () => {},
        }}
      >
        <MemoryRouter
          initialEntries={["/applications?machine=remote:demo&source=hc:lab"]}
        >
          <Routes>
            <Route path="/applications" element={<ApplicationManagerRoute />} />
            <Route
              path="/fleet-monitor"
              element={<Link to="/applications">Return to applications</Link>}
            />
          </Routes>
        </MemoryRouter>
      </SidebarVisibilityContext.Provider>,
    ),
  );
  await act(async () => button("applications.agentTools").click());
  await selectExtraMachine("applications.local");
  const monitor = host.querySelector<HTMLAnchorElement>(
    'a[href^="/fleet-monitor"]',
  )!;
  await act(async () => monitor.click());
  backend.readOverview.mockResolvedValue({
    ...overview,
    machines: overview.machines.map((machine) =>
      machine.target.local
        ? { ...machine, target: { ...machine.target, online: false } }
        : machine.target.id === "remote:offline"
          ? { ...machine, target: { ...machine.target, online: true } }
          : machine,
    ),
  });
  await act(async () =>
    host.querySelector<HTMLAnchorElement>('a[href="/applications"]')!.click(),
  );
  expect(host.querySelector("h1")?.textContent).toBe("demo");
  expect(button("applications.agentTools").getAttribute("aria-selected")).toBe(
    "true",
  );
  const local = [...testSidebar.querySelectorAll("button")].find((item) =>
    item.textContent?.startsWith("applications.local"),
  );
  const restored =
    local?.parentElement?.querySelector<HTMLInputElement>("input");
  expect(restored?.checked).toBe(false);
  expect(restored?.disabled).toBe(true);
});

it("shows indeterminate machine connections without enabling machine actions", async () => {
  backend.readOverview.mockResolvedValue({
    ...overview,
    machines: overview.machines.map((machine) => ({
      ...machine,
      target:
        machine.target.id === "remote:demo"
          ? { ...machine.target, online: false, connection: "unknown" }
          : machine.target,
    })),
  });
  await renderManagerWithSidebar();
  const machine = [...testSidebar.querySelectorAll("button")].find((item) =>
    item.textContent?.startsWith("demo"),
  )!;
  expect(machine.textContent).toContain("applications.connectionUnknown");
  await act(async () => machine.click());
  expect(host.querySelector("h1")?.textContent).toBe("demo");
  expect(host.querySelector(".app-page-subtitle")?.textContent).toContain(
    "applications.connectionUnknown",
  );
  expect(button("applications.refresh").disabled).toBe(true);
});
