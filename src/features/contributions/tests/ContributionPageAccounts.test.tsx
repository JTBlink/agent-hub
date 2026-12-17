// @vitest-environment jsdom
import { invoke } from "@tauri-apps/api/core";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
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
