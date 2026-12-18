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
import { ContributionPage } from "../ContributionPage";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn().mockResolvedValue(null),
}));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));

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
    if (command === "contribution_open")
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

it("captures the visible trend and updated period without treating an empty report as a failure", async () => {
  const invokeDefault = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "contribution_open") return invokeDefault(command, args);
    return {
      sequence: 1,
      failed: false,
      sync: null,
      report: {
        provider: "gitlab",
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
  const empty = i18n.t("contributions.noRepositories");
  expect(
    host.querySelector('[aria-label="Contribution trends"]')?.textContent,
  ).toContain(empty);
  expect(await capture()).toEqual(
    expect.arrayContaining(["GitLab", "Last 30 days", empty]),
  );
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('[aria-label="Last 7 days"]')!
      .click(),
  );
  expect(await capture()).toContain("Last 7 days");
  expect(await capture()).not.toContain("Last 30 days");
});

it("lets a first-time visitor select a discovered repository before the report is ready", async () => {
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "contribution_open") return fallback(command, args);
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

it("switches GitLab from member projects to accessible projects without retaining the old inventory", async () => {
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "contribution_open")
      return {
        sequence: 1,
        report: null,
        failed: false,
        sync: {
          sequence: 1,
          started_at: Date.now(),
          finished: [],
          progress: null,
          inventories: { "git.example.invalid": [{ id: 1, name: "team/old" }] },
        },
      };
    if (command === "contribution_sync")
      return {
        sequence: 2,
        scope: "accessible",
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
  const group = host.querySelector('[aria-label="Repository scope"]')!;
  expect(group.querySelector('[aria-checked="true"]')?.textContent).toBe(
    "Member projects",
  );
  await act(async () =>
    group
      .querySelector<HTMLButtonElement>('[aria-label="Accessible"]')!
      .click(),
  );
  expect(invoke).toHaveBeenCalledWith("contribution_sync", {
    provider: "gitlab",
    restart: false,
    scope: "accessible",
  });
  expect(group.querySelector('[aria-checked="true"]')?.textContent).toBe(
    "Accessible",
  );
  expect(host.textContent).toContain("shared/web");
  expect(host.textContent).not.toContain("team/old");
});

it("keeps member scope available when accessible discovery returns no usable account", async () => {
  const fallback = vi.mocked(invoke).getMockImplementation()!;
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command !== "contribution_open") return fallback(command, args);
    return {
      sequence: 1,
      failed: false,
      sync: null,
      report: {
        provider: "gitlab",
        scope: "accessible",
        anchor: "2026-12-12",
        sources: [
          {
            host: "git.example.invalid",
            username: null,
            updated_at: null,
            failure: "authentication",
            repositories: [],
          },
        ],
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
  const member = host.querySelector<HTMLButtonElement>(
    'button[aria-label="Member projects"]',
  );
  expect(member?.disabled).toBe(false);
  await act(async () => member!.click());
  expect(invoke).toHaveBeenCalledWith("contribution_sync", {
    provider: "gitlab",
    restart: false,
    scope: "member",
  });
});
