// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  AgentSidebarContext,
  useAgentSidebarController,
} from "../../../hooks/useAgentSidebar";
import i18n, { i18nReady } from "../../../i18n";
import type { ContributionState, ContributionSyncEvent } from "../api";
import { ContributionPage } from "../ContributionPage";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(null),
}));
const syncEvents = vi.hoisted(() => ({
  emit: vi.fn<(event: ContributionSyncEvent) => void>(),
}));
vi.mock("@tauri-apps/api/event", () => ({
  listen: async (
    _name: string,
    handler: (event: { payload: ContributionSyncEvent }) => void,
  ) => {
    syncEvents.emit.mockImplementation((payload) => handler({ payload }));
    return () => {};
  },
}));

const contexts = [
  { id: "default-github", provider: "github", host: "github.com" },
  { id: "default-gitlab", provider: "gitlab", host: "git.example.invalid" },
];
const contextQueries = () =>
  vi
    .mocked(invoke)
    .mock.calls.filter(([command]) => command === "platform_account_contexts");
let root: Root;
let host: HTMLDivElement;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  await i18nReady;
  await i18n.changeLanguage("en");
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "contribution_state")
      return {
        sequence: 0,
        report: null,
        sync: null,
        failed: false,
        synced_at: Date.now(),
      };
    if (command === "platform_account_contexts") return contexts;
    if (command === "platform_account_list") {
      const { target } = args as { target: { provider: string } };
      return [
        {
          username: `${target.provider}-demo`,
          host: "example.invalid",
          active: true,
          authenticated: true,
          switchable: true,
        },
      ];
    }
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

it("reuses the task panel account entry and dialog", async () => {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/contributions?platform=gitlab"]}>
        <ContributionPage />
      </MemoryRouter>,
    ),
  );
  const entry = host.querySelector<HTMLButtonElement>(
    'button[aria-haspopup="dialog"][aria-label="Accounts"]',
  );
  expect(host.textContent).toContain("No saved report yet");
  expect(
    vi.mocked(invoke).mock.calls.some(([name]) => name === "contribution_sync"),
  ).toBe(false);
  // Same identity snapshot as the task panel, filtered to the current platform.
  expect(entry?.textContent).toBe("@gitlab-demo");
  expect(contextQueries()).toEqual([["platform_account_contexts"]]);

  await act(async () => entry!.click());
  const dialog = document.querySelector("dialog");
  // Both platforms stay switchable, starting from the selected one.
  const platforms = [
    ...(dialog?.querySelectorAll<HTMLButtonElement>(
      '[aria-label="Platform"] [role="radio"]',
    ) ?? []),
  ];
  expect(platforms.map((option) => option.getAttribute("aria-label"))).toEqual([
    "GitHub",
    "GitLab",
  ]);
  expect(
    platforms.find((option) => option.getAttribute("aria-checked") === "true")
      ?.textContent,
  ).toContain("GitLab");
  // The dialog reads the page's shared snapshot instead of querying again.
  expect(contextQueries()).toHaveLength(1);
});

it("shows sync issues only for hosts covered by the repository filter", async () => {
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "contribution_state") return fallback(command, args);
    return {
      sequence: 1,
      failed: false,
      sync: null,
      report: {
        provider: "gitlab",
        anchor: "2026-12-19",
        sources: [
          {
            host: "gitlab.com",
            username: null,
            repositories: [],
            failure: "authentication",
            updated_at: null,
          },
          {
            host: "git.example.invalid",
            username: "demo",
            failure: null,
            updated_at: null,
            repositories: [
              {
                repository: { id: 42, name: "team/browser", branch: "master" },
                failure: null,
                commits: [],
                requests: [],
              },
              {
                repository: { id: 43, name: "team/tools", branch: "main" },
                failure: "permission",
                commits: null,
                requests: [
                  {
                    number: 1,
                    title: "Update tooling",
                    author: { id: "account:1", name: "Demo", login: "demo" },
                    opened_at: "2026-12-18T00:00:00Z",
                    merged_at: "2026-12-19T00:00:00Z",
                  },
                ],
              },
              {
                repository: { id: 44, name: "team/shared", branch: "main" },
                failure: "permission",
                commits: [],
                requests: null,
              },
            ],
          },
        ],
      },
    };
  });
  const capture = vi.fn();
  function Workbench() {
    const sidebar = useAgentSidebarController();
    return (
      <AgentSidebarContext.Provider value={sidebar}>
        <button
          data-capture
          onClick={() =>
            capture(
              sidebar
                .readContext(sidebar.route)
                ?.sections?.[0].fields?.find(
                  (field) => field.label === i18n.t("contributions.issues"),
                )?.value,
            )
          }
        >
          Capture
        </button>
        <ContributionPage />
      </AgentSidebarContext.Provider>
    );
  }
  await act(async () =>
    root.render(
      <MemoryRouter>
        <Workbench />
      </MemoryRouter>,
    ),
  );
  async function expectIssues(repositories: number, hosts: number) {
    await act(async () =>
      host.querySelector<HTMLButtonElement>("[data-capture]")!.click(),
    );
    expect(capture).toHaveBeenLastCalledWith(
      `${repositories} repositories with incomplete data · ${hosts} host read failures`,
    );
  }
  const warning = () => host.querySelector('ul[aria-label="Sync issues"]');
  const metrics = () =>
    host.querySelector('section[aria-label="Contribution overview"]');
  expect(warning()?.textContent).toContain("gitlab.com");
  await expectIssues(2, 1);
  expect(host.querySelector("tbody tr")?.textContent).toContain("Demo");
  expect(host.querySelector("tbody td:last-child")?.textContent).toBe("1");
  expect(metrics()?.textContent).toContain("Merged MR count (reference)1");
  expect(metrics()?.textContent).not.toContain("MRs opened");
  expect(metrics()?.textContent).toContain("MR data from 2 / 3 repositories");
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>(
        '[role="radio"][aria-label="Sync issues"]',
      )!
      .click(),
  );
  const issueRows = [...host.querySelectorAll("tbody tr")];
  const commitIssue = issueRows.find((row) =>
    row.textContent?.includes("team/tools"),
  );
  expect(commitIssue?.textContent).toContain("Commit history unavailable");
  expect(commitIssue?.textContent).toContain(
    "The account cannot read this data",
  );
  expect(
    issueRows.find((row) => row.textContent?.includes("team/shared"))
      ?.textContent,
  ).toContain("MR data unavailable");

  await act(async () =>
    host
      .querySelector<HTMLButtonElement>(
        '[role="combobox"][aria-label="All repositories"]',
      )!
      .click(),
  );
  const option = [
    ...document.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((node) => node.textContent?.includes("team/browser"));
  expect(option).toBeDefined();
  await act(async () => option!.click());
  expect(warning()).toBeNull();
  await expectIssues(0, 0);
  expect(metrics()?.textContent).toContain("Merged MR count (reference)0");
  expect(metrics()?.textContent).not.toContain("MR data from");
  expect(host.textContent).toContain(i18n.t("contributions.emptyRows"));

  const clear = [...host.querySelectorAll("button")].find(
    (node) => node.textContent === i18n.t("contributions.clearFilters"),
  );
  expect(clear).toBeDefined();
  await act(async () => clear!.click());
  expect(warning()?.textContent).toContain("gitlab.com");
  await expectIssues(2, 1);
});

it("captures the visible trend and updated period without treating an empty report as a failure", async () => {
  const invokeDefault = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "contribution_state") return invokeDefault(command, args);
    return {
      sequence: 1,
      failed: false,
      sync: null,
      report: {
        provider: "gitlab",
        anchor: "2026-12-12",
        window_start: "2026-06-16",
        sources: [
          {
            host: "git.example.invalid",
            username: "demo",
            repositories: [],
            failure: null,
            updated_at: null,
          },
        ],
      },
    };
  });
  const captured = vi.fn();
  async function capture() {
    await act(async () =>
      host.querySelector<HTMLButtonElement>("[data-capture]")!.click(),
    );
    return captured.mock.lastCall?.[0];
  }
  function Workbench() {
    const sidebar = useAgentSidebarController();
    const read = () =>
      sidebar
        .readContext(sidebar.route)
        ?.sections?.[0].fields?.map((field) => field.value) ?? [];
    return (
      <AgentSidebarContext.Provider value={sidebar}>
        <button data-capture onClick={() => captured(read())}>
          Capture
        </button>
        <ContributionPage />
      </AgentSidebarContext.Provider>
    );
  }
  await act(async () =>
    root.render(
      <MemoryRouter>
        <Workbench />
      </MemoryRouter>,
    ),
  );
  expect(host.textContent).toContain(i18n.t("contributions.memberScope"));
  expect(host.textContent).not.toContain(i18n.t("contributions.remoteScope"));
  const lastMonth = "Last 30 days · 2026-11-13 – 2026-12-12 · UTC+8";
  const lastWeek = "Last 7 days · 2026-12-06 – 2026-12-12 · UTC+8";
  const empty = i18n.t("contributions.noRepositories");
  expect(
    host.querySelector('[aria-label="Contribution trends"]')?.textContent,
  ).toContain(empty);
  expect(await capture()).toEqual(
    expect.arrayContaining(["GitLab", "All authors", lastMonth, empty]),
  );
  async function click(label: string, scope: ParentNode = host) {
    const button = [...scope.querySelectorAll("button")].find(
      (node) => (node.getAttribute("aria-label") ?? node.textContent) === label,
    );
    expect(button, label).toBeTruthy();
    await act(async () => button!.click());
  }
  await click("Last 7 days");
  expect(await capture()).toContain(lastWeek);
  expect(await capture()).not.toContain(lastMonth);
  const opener = [...host.querySelectorAll("button")].find(
    (button) => button.textContent === "Custom",
  )!;
  opener.focus();
  await click("Custom");
  let dialog = host.querySelector("dialog[open]")!;
  expect(document.activeElement?.textContent).toContain("2026-12-06");
  expect(
    dialog.querySelector<HTMLButtonElement>(
      '[aria-label="Sunday, December 13, 2026"]',
    )?.disabled,
  ).toBe(true);
  const day = dialog.querySelector<HTMLButtonElement>(
    '[aria-label="Sunday, December 6, 2026"]',
  )!;
  day.focus();
  await act(async () => {
    day.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }),
    );
  });
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "Sunday, November 29, 2026",
  );
  await click("Last 6 months", dialog);
  expect(await capture()).toContain(lastWeek);
  await click("Cancel", dialog);
  expect(document.activeElement).toBe(opener);
  expect(await capture()).toContain(lastWeek);
  await click("Custom");
  dialog = host.querySelector("dialog[open]")!;
  await click("Last 6 months", dialog);
  await click("Apply", dialog);
  expect(await capture()).toContain("2026-06-16 – 2026-12-12 · UTC+8");
  await click("Custom");
  dialog = host.querySelector("dialog[open]")!;
  await click("Last 7 days", dialog);
  const endDate = dialog.querySelector<HTMLButtonElement>(
    '[aria-pressed="true"].app-input',
  )!;
  const startDate = [
    ...dialog.querySelectorAll<HTMLButtonElement>("button.app-input"),
  ].find((button) => button !== endDate)!;
  await act(async () => startDate.click());
  await click("Tuesday, December 1, 2026", dialog);
  await click("Tuesday, December 1, 2026", dialog);
  await click("Apply", dialog);
  expect(await capture()).toContain("2026-12-01 – 2026-12-01 · UTC+8");
  await click("Last 30 days");
  expect(host.querySelector("dialog[open]")).toBeNull();
  expect(await capture()).toContain(lastMonth);
});

it("queues a six-month selection from an older cache and applies it once history arrives", async () => {
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  const legacyReport = {
    provider: "gitlab" as const,
    anchor: "2026-12-12",
    sources: [
      {
        host: "git.example.invalid",
        username: "demo",
        repositories: [],
        failure: null,
        updated_at: null,
      },
    ],
  };
  let state: ContributionState = {
    sequence: 1,
    failed: false,
    synced_at: null,
    sync: null,
    report: legacyReport,
  };
  const syncs = vi.fn();
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "contribution_state") return state;
    if (command === "contribution_sync") {
      syncs();
      return {
        sequence: state.sequence + 1,
        started_at: Date.now(),
        scan_started_at: null,
        progress: { stage: "waiting" },
        finished: [],
      };
    }
    return fallback(command, args);
  });
  await act(async () =>
    root.render(
      <MemoryRouter>
        <ContributionPage />
      </MemoryRouter>,
    ),
  );
  const click = async (name: string, target: ParentNode = host) => {
    const button = [...target.querySelectorAll("button")].find(
      (node) => node.textContent === name,
    );
    expect(button?.disabled, name).toBe(false);
    await act(async () => button!.click());
  };
  await click("Custom");
  const dialog = host.querySelector("dialog[open]")!;
  await click("Last 6 months", dialog);
  expect(dialog.textContent).toContain("2026-06-16");
  expect(syncs).not.toHaveBeenCalled();
  await click("Sync and apply", dialog);
  expect(syncs).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain(i18n.t("contributions.periodSyncing"));
  expect(host.textContent).not.toContain("Jun 16");

  async function finish(failed: boolean) {
    state = {
      ...state,
      sequence: state.sequence + 2,
      failed,
      report: failed
        ? legacyReport
        : { ...legacyReport, anchor: "2026-12-13", window_start: "2026-06-17" },
    };
    await act(async () =>
      syncEvents.emit({
        provider: "gitlab",
        kind: "finished",
        sequence: state.sequence,
        failed,
      }),
    );
  }
  await finish(true);
  expect(host.textContent).toContain(i18n.t("contributions.periodSyncPending"));
  await click(i18n.t("common.retry"));
  expect(syncs).toHaveBeenCalledTimes(2);
  await finish(false);
  expect(host.textContent).toContain("Jun 17");
  expect(host.textContent).toContain("Dec 13");
  expect(host.textContent).not.toContain(
    i18n.t("contributions.periodSyncPending"),
  );
});

it("lets a first-time visitor select a discovered repository before the report is ready", async () => {
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "contribution_state") return fallback(command, args);
    return {
      sequence: 2,
      report: null,
      failed: false,
      synced_at: null,
      sync: {
        sequence: 2,
        started_at: Date.now(),
        scan_started_at: Date.now(),
        inventories: { "git.example.invalid": [{ id: 7, name: "demo/web" }] },
        progress: {
          stage: "scanning",
          host: "git.example.invalid",
          total: 1,
          completed: 0,
          active: [],
          finished: [],
        },
        finished: [],
      },
    };
  });
  await act(async () =>
    root.render(
      <MemoryRouter>
        <ContributionPage />
      </MemoryRouter>,
    ),
  );
  const picker = host.querySelector<HTMLButtonElement>(
    'button[aria-label="All repositories"]',
  );
  expect(picker?.disabled).toBe(false);
  await act(async () => picker!.click());
  await act(async () =>
    document.querySelector<HTMLButtonElement>('button[role="option"]')!.click(),
  );
  expect(picker?.textContent).toContain("demo/web");
  expect(host.querySelector('[role="progressbar"]')).not.toBeNull();
});

it("scans only saved choices, starting with joined projects checked", async () => {
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  let rejectSave = true;
  const selected = { selected: ["git.example.invalid/2"] };
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "contribution_state")
      return {
        sequence: 1,
        report: null,
        failed: false,
        sync: {
          sequence: 1,
          started_at: Date.now(),
          finished: [],
          progress: null,
        },
      };
    if (command === "contribution_repository_choices")
      return [
        {
          host: "git.example.invalid",
          members: [{ id: 1, name: "team/old" }],
          others: [
            { id: 2, name: "shared/web", description: "UI library" },
            { id: 3, name: "shared/unused" },
          ],
          failure: null,
        },
      ];
    if (command === "contribution_sync" && rejectSave)
      throw new Error("write failed");
    if (command === "contribution_sync")
      return {
        sequence: 2,
        scope: selected,
        started_at: Date.now(),
        finished: [],
        progress: null,
        inventories: { "git.example.invalid": [{ id: 2, name: "shared/web" }] },
      };
    return fallback(command, args);
  });
  await act(async () =>
    root.render(
      <MemoryRouter>
        <ContributionPage />
      </MemoryRouter>,
    ),
  );
  const open = () =>
    act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          'button[aria-label="Configure scanned repositories"]',
        )!
        .click(),
    );
  const checks = () => [
    ...host.querySelectorAll<HTMLInputElement>('dialog input[type="checkbox"]'),
  ];
  const click = async (text: string) =>
    act(async () =>
      [...host.querySelectorAll<HTMLButtonElement>("dialog button")]
        .find((button) => button.textContent === text)!
        .click(),
    );
  await open();
  expect(checks().map((box) => box.checked)).toEqual([true, false, false]);
  await act(async () => checks()[0].click());
  expect(
    host.querySelector<HTMLButtonElement>("dialog .app-button-primary")
      ?.disabled,
  ).toBe(true);
  await act(async () => checks()[1].click());
  await click("Cancel");
  expect(vi.mocked(invoke).mock.calls.map(([cmd]) => cmd)).not.toContain(
    "contribution_sync",
  );
  await open();
  await act(async () => checks()[0].click());
  await act(async () => checks()[1].click());
  expect(host.querySelector("dialog")?.textContent).toContain("UI library");
  await click("Save and sync");
  expect(host.querySelector('dialog [role="alert"]')).not.toBeNull();
  expect(checks().map((box) => box.checked)).toEqual([false, true, false]);
  rejectSave = false;
  await click("Save and sync");
  expect(invoke).toHaveBeenCalledWith("contribution_sync", {
    provider: "gitlab",
    restart: false,
    scope: selected,
  });
  expect(host.textContent).toContain("shared/web");
  expect(host.textContent).not.toContain("shared/unused");
  await open();
  expect(checks().map((box) => box.checked)).toEqual([false, true, false]);
  await click("Restore default");
  await click("Save and sync");
  expect(invoke).toHaveBeenCalledWith("contribution_sync", {
    provider: "gitlab",
    restart: false,
    scope: "member",
  });
});

it("keeps the saved selection editable when a later scan fails", async () => {
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "contribution_state")
      return {
        sequence: 3,
        failed: true,
        sync: null,
        report: null,
        scope: { selected: ["git.example.invalid/2"] },
      };
    if (command === "contribution_repository_choices")
      return [
        {
          host: "git.example.invalid",
          members: [{ id: 1, name: "org/app" }],
          others: [{ id: 2, name: "org/common" }],
          failure: null,
        },
      ];
    return fallback(command, args);
  });
  await act(async () =>
    root.render(
      <MemoryRouter>
        <ContributionPage />
      </MemoryRouter>,
    ),
  );
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>(
        'button[aria-label="Configure scanned repositories"]',
      )!
      .click(),
  );
  expect(
    [
      ...host.querySelectorAll<HTMLInputElement>(
        'dialog input[type="checkbox"]',
      ),
    ].map((box) => box.checked),
  ).toEqual([false, true]);
});

it("dates the previous report while a sync is still replacing it", async () => {
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  let state: ContributionState = {
    sequence: 1,
    failed: false,
    synced_at: Date.parse("2026-12-22T15:47:00Z"),
    sync: {
      sequence: 1,
      started_at: Date.now(),
      scan_started_at: null,
      progress: { stage: "waiting" },
      finished: [],
    },
    report: {
      provider: "gitlab",
      anchor: "2026-12-22",
      sources: [
        {
          host: "git.example.invalid",
          username: "demo",
          repositories: [],
          failure: null,
          updated_at: null,
        },
      ],
    },
  };
  vi.mocked(invoke).mockImplementation(async (command, args) =>
    command === "contribution_state" ? state : fallback(command, args),
  );
  const captured = vi.fn<(context: unknown) => void>();
  function Page() {
    const sidebar = useAgentSidebarController();
    return (
      <AgentSidebarContext.Provider value={sidebar}>
        <ContributionPage />
        <button onClick={() => captured(sidebar.readContext(sidebar.route))}>
          Capture
        </button>
      </AgentSidebarContext.Provider>
    );
  }
  await act(async () =>
    root.render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    ),
  );
  const summary = () => {
    [...host.querySelectorAll("button")]
      .find((button) => button.textContent === "Capture")!
      .click();
    return JSON.stringify(captured.mock.lastCall);
  };
  expect(host.textContent).toContain("Showing results synced Dec 22, 2026");
  expect(host.textContent).toContain("UTC+8");
  expect(summary()).toContain("Showing results synced Dec 22, 2026");

  state = { ...state, sequence: 2, sync: null, synced_at: Date.now() };
  await act(async () =>
    syncEvents.emit({
      provider: "gitlab",
      kind: "finished",
      sequence: 2,
      failed: false,
    }),
  );
  expect(host.textContent).not.toContain("Showing results synced");
  expect(summary()).not.toContain("Showing results synced");
  expect(host.textContent).toContain("Last synced");
  expect(host.textContent).toContain("Sync now");
  expect(summary()).toContain("Last synced");

  const button = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Sync now"]',
  )!;
  const beforeRefresh = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) =>
    command === "contribution_sync"
      ? {
          sequence: 3,
          started_at: Date.now(),
          scan_started_at: null,
          progress: { stage: "waiting" },
          finished: [],
        }
      : beforeRefresh(command, args),
  );
  await act(async () => button.click());
  expect(button.disabled).toBe(true);
  expect(host.textContent).toContain("Showing results synced");
  expect(summary()).toContain("Showing results synced");
  expect(
    vi
      .mocked(invoke)
      .mock.calls.filter(([name]) => name === "contribution_sync"),
  ).toHaveLength(1);
});
