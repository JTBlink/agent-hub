// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { I18nextProvider } from "react-i18next";
import { createInstance } from "i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import zh from "../i18n/zh.json";
import en from "../i18n/en.json";
import { Settings } from "./Settings";

const api = vi.hoisted(() => ({
  getAgentLaunchSettings: vi.fn(async () => ({
    document: { schema_version: 1, default_agent: "codex", instructions: {} },
    revision: "initial",
    defaults: { codex: "codex" },
  })),
  gitBackupStatus: vi.fn(async () => ({
    is_repo: false,
    remote_url: null,
    changes: [],
    ahead: 0,
    behind: 0,
    has_changes: false,
    upstream_health: "no_remote",
  })),
  getSettings: vi.fn(),
  getGitlabCliSettings: vi.fn(async () => ({
    search_paths: [],
    path: null,
    source: null,
  })),
  setSettings: vi.fn(),
  getCentralRepoPath: vi.fn(),
  getCentralRepoPathOverride: vi.fn(),
  getCentralRepoPendingPath: vi.fn(),
  checkLastPanic: vi.fn(),
  getCentralRepoWarnings: vi.fn(),
  getSkillsDirectory: vi.fn(),
  getBackupDirectory: vi.fn(),
  getRecentLogExcerpt: vi.fn(),
}));
vi.mock("../lib/tauri", () => api);
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.1.6" }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("../context/AppContext", () => ({
  useApp: () => ({ tools: [], refreshTools: vi.fn() }),
}));
vi.mock("../context/ThemeContext", () => ({
  useThemeContext: () => ({ theme: "dark", setTheme: vi.fn() }),
}));
let container: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.clearAllMocks();
  api.getSettings.mockResolvedValue(null);
  api.getCentralRepoPath.mockResolvedValue("~/.agent-hub");
  api.getCentralRepoPathOverride.mockResolvedValue(null);
  api.getCentralRepoPendingPath.mockResolvedValue(null);
  api.checkLastPanic.mockResolvedValue(null);
  api.getCentralRepoWarnings.mockResolvedValue(["nested"]);
  api.getSkillsDirectory.mockResolvedValue("~/.agent-hub/skills");
  api.getBackupDirectory.mockResolvedValue("~/.agent-hub/backup");
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
const tab = (name: string) =>
  container.querySelector<HTMLButtonElement>(`#settings-tab-${name}`)!;
const visiblePanel = () =>
  container.querySelector<HTMLElement>('[role="tabpanel"]:not([hidden])')!;

it("groups existing settings and retains an unsaved proxy across tabs and locale changes", async () => {
  const i18n = createInstance();
  await i18n.init({
    lng: "zh",
    resources: { zh: { translation: zh }, en: { translation: en } },
  });
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={["/settings"]}>
          <Settings />
        </MemoryRouter>
      </I18nextProvider>,
    ),
  );
  expect(visiblePanel().textContent).toContain("支持的 Agent");
  await act(async () => tab("skills").click());
  expect(visiblePanel().textContent).toContain("默认部署方式");
  expect(visiblePanel().textContent).toContain("Skill 自动更新");
  expect(visiblePanel().textContent).not.toContain("本地同步仓库");
  await act(async () => tab("features").click());
  expect(visiblePanel().textContent).toContain("agent-hub://flags");
  const available = [
    ...visiblePanel().querySelectorAll<HTMLAnchorElement>(
      'a[href^="/settings#features/"]',
    ),
  ];
  expect(available.map((link) => link.hash)).toEqual([
    "#features/agents",
    "#features/skills",
    "#features/appearance",
    "#features/backup",
    "#features/network",
    "#features/hosts",
    "#features/permissions",
    "#features/about",
    "#features/terminal-toolbar",
    "#features/herdr",
    "#features/preview",
  ]);
  for (const name of [
    zh.sidebar.projects,
    zh.sidebar.dashboard,
    zh.sidebar.backup,
  ]) {
    expect(
      visiblePanel().querySelector(
        `[role="combobox"][aria-label="${name}侧边栏入口"]`,
      ),
    ).not.toBeNull();
  }
  await act(async () => tab("backup").click());
  expect(visiblePanel().textContent).toContain("本地同步仓库");
  expect(visiblePanel().querySelector("details")?.open).toBe(false);
  expect(visiblePanel().querySelector("#network-proxy-url")).toBeNull();
  await act(async () => tab("features").click());
  const search = visiblePanel().querySelector<HTMLInputElement>(
    'input[type="search"]',
  )!;
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  )!.set!;
  await act(async () => {
    setter.call(search, "GitLab");
    search.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const settingsLinks = [
    ...visiblePanel().querySelectorAll<HTMLAnchorElement>(
      'a[href^="/settings#features/"]',
    ),
  ];
  expect(settingsLinks.map((link) => link.hash)).toEqual(["#features/network"]);
  await act(async () => settingsLinks[0].click());
  expect(tab("features").getAttribute("aria-selected")).toBe("true");
  expect(visiblePanel().textContent).toContain("网络代理");
  expect(visiblePanel().textContent).toContain("Codex／Claude 用量查询");
  const proxy = visiblePanel().querySelector<HTMLInputElement>(
    'input[placeholder*="7890"]',
  )!;
  expect(proxy).not.toBeNull();
  await act(async () => {
    setter.call(proxy, "http://127.0.0.1:8080");
    proxy.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    visiblePanel()
      .querySelector<HTMLAnchorElement>('a[href="/settings#features"]')!
      .click(),
  );
  expect(
    visiblePanel().querySelector<HTMLInputElement>('input[type="search"]')
      ?.value,
  ).toBe("GitLab");
  await act(async () => tab("about").click());
  expect(visiblePanel().textContent).toContain("检查更新");
  expect(visiblePanel().textContent).toContain("应用数据目录");
  await act(async () => i18n.changeLanguage("en"));
  await act(async () => tab("network").click());
  expect(proxy.value).toBe("http://127.0.0.1:8080");
  const alert = [...container.querySelectorAll("p")].find(
    (p) => p.textContent === "settings.repoWarning_nested",
  );
  expect(alert).toBeDefined();
  expect(alert?.closest('[role="tabpanel"]')).toBeNull();
});
