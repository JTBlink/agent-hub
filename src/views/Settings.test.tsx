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
import { FeatureConfiguration } from "./FeatureConfiguration";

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

const setValue = Object.getOwnPropertyDescriptor(
  HTMLInputElement.prototype,
  "value",
)!.set!;
async function input(field: HTMLInputElement, value: string) {
  await act(async () => {
    setValue.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function render(view: React.ReactNode, path: string) {
  const i18n = createInstance();
  await i18n.init({
    lng: "zh",
    resources: { zh: { translation: zh }, en: { translation: en } },
  });
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <MemoryRouter initialEntries={[path]}>{view}</MemoryRouter>
      </I18nextProvider>,
    ),
  );
  return i18n;
}

it("keeps the regular settings tabs and preserves network drafts", async () => {
  const i18n = await render(<Settings />, "/settings");
  expect(visiblePanel().textContent).toContain("支持的 Agent");
  expect(tab("features")).toBeNull();
  expect(container.textContent).not.toContain(zh.featureSettings.title);

  await act(async () => tab("skills").click());
  expect(visiblePanel().textContent).toContain("默认部署方式");
  expect(visiblePanel().textContent).toContain("Skill 自动更新");

  await act(async () => tab("backup").click());
  expect(visiblePanel().textContent).toContain("本地同步仓库");
  expect(visiblePanel().querySelector("details")?.open).toBe(false);

  await act(async () => tab("network").click());
  const proxy =
    visiblePanel().querySelector<HTMLInputElement>("#network-proxy-url")!;
  await input(proxy, "http://127.0.0.1:8080");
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

it("configures supported features in the standalone page and returns to the filtered list", async () => {
  await render(<FeatureConfiguration />, "/flags");
  expect(container.querySelector('[role="tab"]')).toBeNull();
  const index = container.querySelector<HTMLElement>(
    '[data-feature-panel="index"]',
  )!;
  expect(index.textContent).toContain("agent-hub://flags");
  const available = [
    ...index.querySelectorAll<HTMLAnchorElement>('a[href^="/flags#"]'),
  ];
  expect(available.map((link) => link.hash)).toEqual([
    "#agents",
    "#skills",
    "#appearance",
    "#backup",
    "#network",
    "#hosts",
    "#permissions",
    "#about",
    "#terminal-toolbar",
    "#herdr",
    "#preview",
  ]);
  for (const name of [
    zh.sidebar.projects,
    zh.sidebar.dashboard,
    zh.sidebar.backup,
  ]) {
    expect(
      index.querySelector(`[role="combobox"][aria-label="${name}侧边栏入口"]`),
    ).not.toBeNull();
  }

  const search = index.querySelector<HTMLInputElement>('input[type="search"]')!;
  await input(search, "GitLab");
  const links = [
    ...index.querySelectorAll<HTMLAnchorElement>('a[href^="/flags#"]'),
  ];
  expect(links.map((link) => link.hash)).toEqual(["#network"]);
  await act(async () => links[0].click());
  const network = container.querySelector<HTMLElement>(
    '[data-feature-panel="network"]:not([hidden])',
  )!;
  expect(index.hidden).toBe(true);
  expect(network.textContent).toContain("网络代理");
  expect(network.textContent).toContain("Codex／Claude 用量查询");
  const proxy = network.querySelector<HTMLInputElement>("#network-proxy-url")!;
  await input(proxy, "http://127.0.0.1:8080");
  await act(async () =>
    network.querySelector<HTMLAnchorElement>('a[href="/flags"]')!.click(),
  );
  expect(index.hidden).toBe(false);
  expect(search.value).toBe("GitLab");
  expect(proxy.value).toBe("http://127.0.0.1:8080");
});
