// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ApplicationManager } from "./ApplicationManager";
import { ApplicationExecutions } from "./ApplicationExecutions";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import type { Batch, Overview } from "./api";

const backend = vi.hoisted(() => ({
  execute: vi.fn(),
  readOverview: vi.fn(),
  readHistory: vi.fn(),
  saveCatalog: vi.fn(),
}));
vi.mock("./api", () => backend);
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: { count?: number }) =>
      values?.count === undefined ? key : `${key}:${values.count}`,
  }),
}));

const host = document.createElement("div");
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
  vi.unstubAllGlobals();
});

it("installs only online remote machines from the current scope without a dialog", async () => {
  await act(async () => button("applications.remote").click());
  await act(async () => button("applications.installBatch:1").click());

  expect(backend.execute).toHaveBeenCalledExactlyOnceWith(
    "default",
    [{ target_id: "remote:demo", app_id: "codex", action: "install" }],
    "direct",
  );
  expect(host.querySelector("dialog")).toBeNull();
});

it("installs locally using the direct action and offers no per-app Agent action", async () => {
  await act(async () => button("applications.local").click());
  expect(host.textContent).not.toContain("applications.installAgent");
  await act(async () => button("applications.installBatch:1").click());

  expect(backend.execute).toHaveBeenCalledExactlyOnceWith(
    "default",
    [{ target_id: "local", app_id: "codex", action: "install" }],
    "direct",
  );
  expect(host.querySelector("dialog")).toBeNull();
});

it("uses the workbench sidebar to select a machine or execution history", async () => {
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
    const entries = [...sidebar.querySelectorAll("button")];
    const demo = entries.find((item) => item.textContent?.startsWith("demo"));
    await act(async () => demo?.click());
    expect(host.querySelector("h1")?.textContent).toBe("demo");
    expect(demo?.getAttribute("aria-current")).toBe("page");
    expect(
      entries.some((item) => item.textContent === "applications.history"),
    ).toBe(false);
  } finally {
    sidebar.remove();
  }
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

it("renders the catalog and local target while remote detection is pending", async () => {
  let finishScan: (value: Overview) => void = () => {};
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
      progress?.({ stage: "catalog", overview: { ...overview, machines: [] } });
      progress?.({
        stage: "machine",
        machine: { ...overview.machines[0], checking_versions: true },
      });
      return new Promise<Overview>((resolve) => {
        finishScan = resolve;
      });
    },
  );
  await act(async () => root.render(<ApplicationManager key="progressive" />));
  expect(host.textContent).toContain("Codex");
  expect(host.textContent).toContain("applications.loadingRemaining");
  expect(host.textContent).not.toContain("demo");
  expect(button("applications.installBatch:1").disabled).toBe(true);

  await act(async () => finishScan(overview));
  expect(host.textContent).toContain("demo");
  expect(host.textContent).not.toContain("applications.loadingRemaining");
});

it("sends one batch from the single Agent footer and only offers direct retries", async () => {
  const installedOverview: Overview = {
    ...overview,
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
  await act(async () =>
    root.render(<ApplicationManager key="direct-upgrades" />),
  );

  expect(
    [...host.querySelectorAll("button")].filter(
      (item) => item.textContent === "applications.upgrade" && !item.disabled,
    ),
  ).toHaveLength(2);
  expect(host.textContent).not.toContain("applications.upgradeAgent");
  await act(async () => button("applications.byMachine").click());
  const footerButtons =
    host.querySelectorAll<HTMLButtonElement>("footer button");
  expect(footerButtons).toHaveLength(1);
  expect(footerButtons[0].textContent).toBe("applications.upgradeAgent");
  expect(footerButtons[0].disabled).toBe(true);
  const selectAll = host.querySelector<HTMLInputElement>(
    "section input[type=checkbox]",
  )!;
  await act(async () => selectAll.click());
  const plan = host.querySelector('[aria-label="applications.upgradePlan"]');
  expect(plan?.textContent).toContain("Codex");
  expect(plan?.textContent).toContain("1.0.0 → 1.1.0");
  expect(plan?.textContent).toContain("1.0.0 → 1.2.0");
  expect(plan?.textContent).toContain(
    "https://github.com/openai/codex/releases/download/rust-v1.1.0/codex.tar.gz",
  );
  expect(plan?.textContent).toContain(
    "https://www.npmjs.com/package/@openai/codex",
  );
  await act(async () => footerButtons[0].click());
  expect(backend.execute).toHaveBeenCalledExactlyOnceWith(
    "default",
    [
      { target_id: "local", app_id: "codex", action: "upgrade" },
      { target_id: "remote:demo", app_id: "codex", action: "upgrade" },
    ],
    "agent",
  );
  expect(host.textContent).not.toContain("applications.history");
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
  await act(async () => button("applications.byMachine").click());
  expect(button("applications.upgradeAgent").disabled).toBe(true);
  expect(
    host.querySelector('[aria-label="applications.upgradePlan"]'),
  ).toBeNull();

  const machine = [...host.querySelectorAll("button")].find((item) =>
    item.textContent?.includes("applications.online"),
  );
  await act(async () => machine?.click());
  expect(host.textContent).toContain("1.1.0");
  expect(
    [...host.querySelectorAll("button")].some(
      (item) => item.textContent === "applications.upgrade",
    ),
  ).toBe(false);
});
