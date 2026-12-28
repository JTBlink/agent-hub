// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import i18n, { i18nReady } from "../../../i18n";
import type { TaskProvider } from "../../../lib/taskBrowserApi";
import type {
  ContributionProgress,
  ContributionState,
  ContributionSyncEvent,
  RepositoryProgress,
} from "../api";
import {
  ContributionSyncStage,
  ContributionSyncStrip,
} from "../ContributionSyncProgress";
import type { Report } from "../report";
import {
  type ContributionSync,
  useContributionReport,
} from "../useContributionReport";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(null),
}));

const events = vi.hoisted(() => ({
  emit: (() => {}) as (event: unknown) => void,
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (
    _name: string,
    handler: (event: { payload: unknown }) => void,
  ) => {
    events.emit = (payload) => handler({ payload });
    return () => {};
  },
}));

function Workspace({ provider }: { provider: TaskProvider }) {
  const { sync, report } = useContributionReport(provider);
  return sync ? (
    <ContributionSyncStage
      scope="My repositories"
      platform={provider}
      request="MR"
      sync={sync}
    />
  ) : (
    <p>{report?.provider}</p>
  );
}

const idle: ContributionState = {
  sequence: 0,
  report: null,
  sync: null,
  failed: false,
  synced_at: null,
};
const report: Report = {
  provider: "github",
  anchor: "2026-12-13",
  sources: [],
};

it("attaches to the running sync and follows it to the new report", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const stage: Extract<ContributionProgress, { stage: "scanning" }> = {
    stage: "scanning",
    host: "github.example.invalid",
    completed: 2,
    total: 5,
    active: ["demo/reading"],
    finished: [],
  };
  const finished: RepositoryProgress[] = [
    {
      name: "demo/first",
      outcome: "synced",
      commits: 3,
      requests: 1,
      failure: null,
    },
    {
      name: "demo/quiet",
      outcome: "idle",
      commits: 0,
      requests: 0,
      failure: null,
    },
  ];
  let state: ContributionState = {
    ...idle,
    sequence: 5,
    sync: {
      sequence: 5,
      started_at: Date.now(),
      scan_started_at: Date.now(),
      progress: stage,
      finished,
    },
  };
  vi.mocked(invoke).mockImplementation(async (command) =>
    command === "contribution_state" ? state : undefined,
  );
  const container = document.createElement("div");
  const root = createRoot(container);
  const rows = () =>
    [
      ...container.querySelectorAll(
        '[aria-labelledby="contribution-sync-finished"] li',
      ),
    ].map((row) => row.textContent);
  try {
    await act(async () => root.render(<Workspace provider="github" />));
    // Everything the sync finished before this page opened is already listed.
    const meter = container.querySelector('[role="progressbar"]');
    expect(meter?.getAttribute("aria-valuenow")).toBe("2");
    expect(container.textContent).toContain("2 of 5 repositories processed");
    expect(container.textContent).toContain("demo/reading");
    expect(rows()).toHaveLength(2);

    const next: ContributionSyncEvent = {
      provider: "github",
      sequence: 6,
      kind: "progress",
      progress: {
        ...stage,
        completed: 3,
        active: [],
        finished: [
          {
            name: "demo/reading",
            outcome: "failed",
            commits: null,
            requests: null,
            failure: "rate_limit",
          },
        ],
      },
    };
    await act(async () => events.emit(next));
    // A repeated event and another platform's sync change nothing.
    await act(async () => events.emit(next));
    await act(async () =>
      events.emit({ ...next, provider: "gitlab", sequence: 9 }),
    );
    expect(rows()).toHaveLength(3);
    expect(rows()[0]).toContain("demo/reading");
    expect(rows()[0]).toContain("Platform rate limit reached");
    expect(rows()[2]).toContain("demo/first");

    // A missed event is recovered from the backend state instead of dropping its rows.
    state = {
      ...state,
      sequence: 8,
      sync: {
        ...state.sync!,
        sequence: 8,
        finished: [
          ...finished,
          ...finished.map((entry) => ({
            ...entry,
            name: entry.name + "-next",
          })),
        ],
      },
    };
    await act(async () => events.emit({ ...next, sequence: 8 }));
    expect(rows()).toHaveLength(4);

    state = { ...idle, sequence: 9, report, synced_at: Date.now() };
    await act(async () =>
      events.emit({
        provider: "github",
        sequence: 9,
        kind: "finished",
        failed: false,
      }),
    );
    expect(container.textContent).toBe("github");
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  }
});

it("lets the backend decide on opening, drops a retired report, and leaves the sync running on exit", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let state: ContributionState = { ...idle, report, synced_at: Date.now() };
  vi.mocked(invoke).mockImplementation(async (command) =>
    command === "contribution_state" ? state : undefined,
  );
  const commands = () => vi.mocked(invoke).mock.calls.map(([name]) => name);
  const container = document.createElement("div");
  const root = createRoot(container);
  try {
    await act(async () => root.render(<Workspace provider="github" />));
    // Opening reads only local state, never starting a scan.
    expect(container.textContent).toBe("github");
    expect(commands()).toEqual(["contribution_state"]);

    await act(async () =>
      events.emit({
        provider: "github",
        sequence: 1,
        kind: "started",
        started_at: Date.now(),
      }),
    );
    expect(container.textContent).toContain("Preparing github contributions");

    // The sync failed after an account change: the old account's report must go.
    state = { ...idle, sequence: 2, failed: true };
    await act(async () =>
      events.emit({
        provider: "github",
        sequence: 2,
        kind: "finished",
        failed: true,
      }),
    );
    expect(container.textContent).toBe("");

    const before = commands().length;
    await act(async () => root.render(null));
    // Leaving the page sends nothing: the backend keeps syncing.
    expect(commands()).toHaveLength(before);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  }
});

it("shows only the newest finished repositories until expanded", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  const finished: RepositoryProgress[] = Array.from(
    { length: 12 },
    (_, index) => ({
      name: `demo/repo-${index}`,
      outcome: "synced",
      commits: index,
      requests: 0,
      failure: null,
    }),
  );
  const sync: ContributionSync = {
    startedAt: Date.now(),
    progress: {
      stage: "scanning",
      host: "github.example.invalid",
      completed: finished.length,
      total: 20,
      active: [],
      finished: [],
    },
    finished,
  };
  const container = document.createElement("div");
  const root = createRoot(container);
  const rows = () =>
    [
      ...container.querySelectorAll(
        '[aria-labelledby="contribution-sync-finished"] li',
      ),
    ].map((row) => row.textContent);
  try {
    await act(async () =>
      root.render(
        <ContributionSyncStage
          scope="My repositories"
          platform="github"
          request="PR"
          sync={sync}
        />,
      ),
    );
    expect(rows()).toHaveLength(8);
    expect(rows()[0]).toContain("demo/repo-11");
    expect(rows().join()).not.toContain("demo/repo-3");

    const toggle = container.querySelector<HTMLButtonElement>(
      "button[aria-expanded]",
    );
    expect(toggle?.getAttribute("aria-expanded")).toBe("false");
    expect(toggle?.textContent).toBe("Show 4 more");
    await act(async () => toggle?.click());
    expect(toggle?.getAttribute("aria-expanded")).toBe("true");
    expect(rows()).toHaveLength(12);
    expect(rows()[11]).toContain("demo/repo-0");

    await act(async () => toggle?.click());
    expect(rows()).toHaveLength(8);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("shows background activity before totals arrive and identifies the active repository", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  const container = document.createElement("div");
  const root = createRoot(container);
  const sync: ContributionSync = { startedAt: Date.now(), finished: [] };
  const render = (progress?: ContributionProgress) =>
    act(async () =>
      root.render(
        <ContributionSyncStrip
          platform="GitLab"
          sync={{ ...sync, progress }}
        />,
      ),
    );
  const meter = () => container.querySelector('[role="progressbar"]');
  try {
    await render();
    expect(meter()?.hasAttribute("aria-valuenow")).toBe(false);
    await render({
      stage: "scanning",
      host: "git.example.invalid",
      completed: 42,
      total: 171,
      active: ["demo/api", "demo/web"],
      finished: [],
    });
    expect(meter()?.getAttribute("aria-valuenow")).toBe("42");
    expect(meter()?.getAttribute("aria-valuemax")).toBe("171");
    const toggle = container.querySelector("button")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    await act(async () => toggle.click());
    expect(container.textContent).toContain("demo/api");
    expect(container.textContent).toContain("demo/web");
    await render({
      stage: "scanning",
      host: "git.example.invalid",
      completed: 43,
      total: 171,
      active: ["demo/web"],
      finished: [],
    });
    expect(container.textContent).not.toContain("demo/api");
    expect(container.textContent).toContain("demo/web");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});
