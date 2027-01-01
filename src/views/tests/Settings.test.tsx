// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { I18nextProvider } from "react-i18next";
import { createInstance } from "i18next";
import { openUrl } from "@tauri-apps/plugin-opener";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import zh from "../../i18n/zh.json";
import en from "../../i18n/en.json";
import { Settings } from "../Settings";
import { FeatureConfiguration } from "../FeatureConfiguration";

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
  isDebugBuild: vi.fn(async () => false),
  checkLastPanic: vi.fn(),
  getCentralRepoWarnings: vi.fn(),
  getSkillsDirectory: vi.fn(),
  getBackupDirectory: vi.fn(),
  getRecentLogExcerpt: vi.fn(),
}));
vi.mock("../../lib/tauri", () => api);
vi.mock("@tauri-apps/api/app", () => ({ getVersion: async () => "0.1.6" }));
vi.mock("@tauri-apps/api/event", () => ({ listen: async () => () => {} }));
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl: vi.fn() }));
vi.mock("../../context/AppContext", () => ({
  useApp: () => ({ tools: [], refreshTools: vi.fn() }),
}));
vi.mock("../../context/ThemeContext", () => ({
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

it.each([true, false])(
  "shows Debug only for debug builds (%s)",
  async (debug) => {
    api.isDebugBuild.mockResolvedValueOnce(debug);
    await render(<Settings />, "/settings#about");
    const time = visiblePanel().querySelector("time");
    expect(time?.dateTime).toBe(import.meta.env.VITE_AGENT_HUB_BUILT_AT);
    expect(time?.textContent).toMatch(/\d{2}:\d{2}:\d{2}/);
    expect(time?.textContent).not.toMatch(/GMT|UTC/);
    const heading = visiblePanel().querySelector("h3");
    expect(heading?.textContent).toBe(
      debug ? "agent-hub 0.1.6Debug" : "agent-hub 0.1.6",
    );
  },
);

it("opens the current app data directory in VS Code before a pending move", async () => {
  api.getCentralRepoPath.mockResolvedValue("/workspace/AgentHub Data");
  api.getCentralRepoPathOverride.mockResolvedValue("/workspace/new-location");
  api.getCentralRepoPendingPath.mockResolvedValue("/workspace/new-location");
  await render(<Settings />, "/settings#about");

  const openInVscode = visiblePanel().querySelector<HTMLButtonElement>(
    `button[aria-label="${zh.common.openInVscode}"]`,
  )!;
  await act(async () => openInVscode.click());

  expect(openUrl).toHaveBeenCalledExactlyOnceWith(
    "vscode://file/workspace/AgentHub%20Data",
  );
});

it("keeps the hidden page scoped to sidebar controls", async () => {
  await render(<FeatureConfiguration />, "/flags#network");
  expect(container.querySelector('[role="tab"]')).toBeNull();
  expect(container.textContent).toContain("agent-hub://flags");
  expect(
    Array.from(
      container.querySelectorAll('[role="group"] [aria-pressed]'),
      (button) => button.textContent,
    ),
  ).toEqual([
    zh.featureSettings.all,
    zh.featureSettings.changedCount.replace("{{count}}", "0"),
  ]);
  expect(container.textContent).not.toContain("应用功能");
  expect(container.querySelector("#network-proxy-url")).toBeNull();
  expect(container.querySelector('a[href^="/flags#"]')).toBeNull();
  for (const name of [
    zh.sidebar.projects,
    zh.sidebar.dashboard,
    zh.sidebar.backup,
  ]) {
    expect(
      container.querySelector(
        `[role="combobox"][aria-label="${name}侧边栏入口"]`,
      ),
    ).not.toBeNull();
  }
  const search = container.querySelector<HTMLInputElement>(
    'input[type="search"]',
  )!;
  for (const query of ["GitLab", "#ai-native"]) {
    await input(search, query);
    expect(container.textContent).toContain(zh.featureSettings.noResults);
  }
});
