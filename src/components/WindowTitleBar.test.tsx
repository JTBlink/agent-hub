// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { createInstance } from "i18next";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import zh from "../i18n/zh.json";
import { makeProject } from "../../tests/fixtures/workspace";
import { refreshProjectWorktrees } from "../hooks/useProjectWorktrees";
import { WindowTitleBar } from "./WindowTitleBar";
import { openDirectoryInVscode } from "../lib/openInVscode";
import { CommandPalette } from "./CommandPalette";
import { SidebarVisibilityContext } from "../hooks/sidebarVisibility";
import { ProjectSwitcher } from "./worktree/ProjectSwitcher";
import { WorkspaceFilesProvider } from "./worktree/WorkspaceFilesContext";
import { useHerdrFollowProject } from "../features/herdr/hooks/useHerdrFollowProject";
import { getProjectGitReferences, runProjectGitAction } from "../lib/gitApi";
import { createProjectWorktree, getProjectWorktrees } from "../lib/worktreeApi";
import { removeProject } from "../lib/tauri";
import { getSettings, setSettings } from "../lib/settingsApi";

const defaultProjects = [
  { ...makeProject(), id: "demo", name: "Demo workspace" },
  {
    ...makeProject(),
    id: "other",
    name: "Other workspace",
    path: "~/projects/other",
  },
];
let titleProjects = defaultProjects;

vi.mock("../lib/settingsApi", () => ({
  getSettings: vi.fn().mockResolvedValue(null),
  setSettings: vi.fn().mockResolvedValue(undefined),
}));

vi.mock("../lib/gitApi", () => ({
  getProjectGitReferences: vi.fn(),
  runProjectGitAction: vi.fn(),
}));
vi.mock("../lib/worktreeApi", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../lib/worktreeApi")>();
  return {
    ...actual,
    createProjectWorktree: vi.fn(),
    getProjectWorktrees: vi.fn(async (id: string) => {
      const path = id === "other" ? "~/projects/other" : "<workspace>/demo";
      return [
        {
          path,
          branch: "main",
          head: "abcdef",
          is_main: true,
          locked: false,
          available: true,
        },
        {
          path: `${path}-topic`,
          branch: "feature/shared",
          head: "fedcba",
          is_main: false,
          locked: false,
          available: true,
        },
      ];
    }),
  };
});

vi.mock("../i18n", () => ({ default: { t: (key: string) => key } }));

vi.mock("../lib/openInVscode", () => ({
  openDirectoryInVscode: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../lib/tauri", () => ({
  removeProject: vi.fn().mockResolvedValue(undefined),
  touchProjectVisited: vi.fn().mockResolvedValue(undefined),
  getSettings: vi.fn().mockResolvedValue(null),
  setSettings: vi.fn().mockResolvedValue(undefined),
}));
const projectRefresh = vi.hoisted(() => vi.fn().mockResolvedValue(undefined));
vi.mock("../context/AppContext", () => ({
  useApp: () => ({
    projects: titleProjects,
    refreshProjects: projectRefresh,
    unregisterProject: (id: string) => removeProject(id),
    managedSkills: [],
    skillGroups: [],
    viewedSkillGroup: null,
    setViewedSkillGroupId: vi.fn(),
    openSkillDetailById: vi.fn(),
  }),
}));
const i18n = createInstance();
await i18n.init({ lng: "zh", resources: { zh: { translation: zh } } });
const translate = i18n.t.bind(i18n);
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: translate }),
}));

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  titleProjects = defaultProjects;
  vi.clearAllMocks();
  vi.mocked(getSettings).mockResolvedValue(null);
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: {
      configurable: true,
      value() {
        this.open = true;
      },
    },
    close: {
      configurable: true,
      value() {
        this.open = false;
      },
    },
  });
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", {
    configurable: true,
    value: vi.fn(),
  });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function Shell() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <WindowTitleBar onOpenCommands={() => setOpen(true)} />
      <CommandPalette open={open} onOpenChange={setOpen} />
      <output>{useLocation().pathname}</output>
    </>
  );
}
function FollowPreference() {
  const follow = useHerdrFollowProject();
  return (
    <button
      data-toggle-follow
      onClick={() => void follow.change(!follow.enabled)}
    >
      Toggle follow
    </button>
  );
}
async function render(path = "/tasks") {
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[path]}>
        <Shell />
      </MemoryRouter>,
    ),
  );
}
function search() {
  return container.querySelector<HTMLButtonElement>(
    '[aria-label="搜索与命令"]',
  )!;
}
async function settleFocus() {
  await act(
    async () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
}

it.each([
  ["/tasks", "任务"],
  ["/project/demo", "Demo workspace"],
  ["/project/demo/skills", "Demo workspace"],
  ["/global-workspace/codex", "Agent 工作区"],
  ["/help/example", "帮助中心"],
])("shows current context for %s", async (path, title) => {
  await render(path);
  expect(search().textContent).toContain(title);
  expect(search().title).toContain(i18n.t("commandPalette.placeholder"));
});

it("uses the scalable app icon in the title bar", async () => {
  await render();
  const icon = container.querySelector<HTMLImageElement>('img[alt=""]');
  expect(icon?.src).toContain("/icons/app-mark.svg");
  expect(icon?.draggable).toBe(false);
  expect(icon?.className).toContain("h-5");
});

it("opens commands from the title bar, cycles focus and restores it on Escape", async () => {
  await render();
  search().focus();
  await act(async () => search().click());
  await settleFocus();
  expect(container.querySelector('[role="dialog"]')).not.toBeNull();
  const input = container.querySelector("input");
  const selectedTab = container.querySelector(
    '[role="tab"][aria-selected="true"]',
  );
  expect(document.activeElement).toBe(input);
  for (const nextFocus of [selectedTab, input]) {
    await act(async () =>
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Tab",
          bubbles: true,
          cancelable: true,
        }),
      ),
    );
    expect(document.activeElement).toBe(nextFocus);
  }
  await act(async () =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    ),
  );
  expect(container.querySelector('[role="dialog"]')).toBeNull();
  expect(document.activeElement).toBe(search());
});

it("keeps the keyboard shortcut and command selection working", async () => {
  await render();
  await act(async () =>
    window.dispatchEvent(
      new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }),
    ),
  );
  await settleFocus();
  const project = [
    ...container.querySelectorAll<HTMLElement>('[role="option"]'),
  ].find((item) => item.textContent?.includes("Demo workspace"))!;
  await act(async () => project.click());
  expect(container.querySelector("output")?.textContent).toBe("/project/demo");
  expect(search().textContent).toContain("Demo workspace");
  expect(container.querySelector('[role="dialog"]')).toBeNull();
});

it("uses the native drag and double-click region only on the title bar background", async () => {
  await render();
  const header = container.querySelector("header")!;
  expect(header.hasAttribute("data-tauri-drag-region")).toBe(true);
  const help = container.querySelector<HTMLAnchorElement>('a[href="/help"]')!;
  expect(search().hasAttribute("data-tauri-drag-region")).toBe(false);
  expect(help.hasAttribute("data-tauri-drag-region")).toBe(false);
  await act(async () => help.click());
  expect(container.querySelector("output")?.textContent).toBe("/help");
});

it("lists projects in the title bar and switches from a child checkout to another project", async () => {
  await render("/project/demo?worktree=%3Cworkspace%3E%2Fdemo-topic");
  const selector = container.querySelector<HTMLButtonElement>(
    'header [role="combobox"][aria-label="切换项目"]',
  )!;
  expect(selector.textContent).toContain("Demo workspace");
  await act(async () => selector.click());
  const options = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
  ];
  expect(options.map((item) => item.textContent)).toEqual([
    "Demo workspace",
    "Other workspace",
  ]);
  await act(async () => options[1].click());
  expect(selector.textContent).toContain("Other workspace");
  expect(container.querySelector("output")?.textContent).toBe("/project/other");
  expect(
    container.querySelector<HTMLSelectElement>(
      'header select[aria-label="切换工作树"]',
    )!.value,
  ).toBe(JSON.stringify(["other", "~/projects/other"]));
});

it.each([
  { initial: true, toggle: false },
  { initial: false, toggle: false },
  { initial: false, toggle: true },
  { initial: true, toggle: true },
])(
  "uses the saved follow preference when selecting a project with the Herdr sidebar closed: %o",
  async ({ initial, toggle }) => {
    const enabled = toggle ? !initial : initial;
    let saved = initial;
    vi.mocked(getSettings).mockImplementation(async (key) =>
      key === "herdr_follow_project" && saved ? "true" : null,
    );
    vi.mocked(setSettings).mockImplementation(async (key, value) => {
      if (key === "herdr_follow_project") saved = value === "true";
    });
    const openSidebarPanel = vi.fn();
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/project/demo"]}>
          <SidebarVisibilityContext.Provider
            value={{
              resourcePanelVisible: false,
              setResourcePanelVisible: vi.fn(),
              openSidebarPanel,
            }}
          >
            <Shell />
            <FollowPreference />
          </SidebarVisibilityContext.Provider>
        </MemoryRouter>,
      ),
    );
    if (toggle)
      await act(async () =>
        container
          .querySelector<HTMLButtonElement>("[data-toggle-follow]")!
          .click(),
      );
    await act(async () =>
      container
        .querySelector<HTMLButtonElement>(
          'header [role="combobox"][aria-label="切换项目"]',
        )!
        .click(),
    );
    await act(async () =>
      [...document.querySelectorAll<HTMLButtonElement>('[role="option"]')]
        .find((item) => item.textContent?.includes("Other workspace"))!
        .click(),
    );
    expect(container.querySelector("output")?.textContent).toBe(
      "/project/other",
    );
    if (enabled)
      expect(openSidebarPanel).toHaveBeenCalledExactlyOnceWith("herdr");
    else expect(openSidebarPanel).not.toHaveBeenCalled();
    vi.mocked(getSettings).mockResolvedValue(null);
  },
);

it("shows at most 50 workspaces in recent-open order instead of project registration order", async () => {
  titleProjects = Array.from({ length: 55 }, (_, index) => ({
    ...makeProject(),
    id: index === 0 ? "demo" : `project-${index}`,
    name: `Workspace ${index}`,
    visited_at: index === 0 ? 100 : index,
  }));
  await render("/project/demo");
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        'header [role="combobox"][aria-label="切换项目"]',
      )!
      .click(),
  );
  const options = [...document.querySelectorAll('[role="option"]')];
  expect(options.map((item) => item.textContent)).toEqual([
    "Workspace 0",
    ...Array.from({ length: 49 }, (_, i) => `Workspace ${54 - i}`),
  ]);
});

it("closes the removal dialog without waiting for a full project refresh", async () => {
  projectRefresh.mockReturnValueOnce(new Promise(() => {}));
  await render("/project/demo");
  const selector = container.querySelector<HTMLButtonElement>(
    'header [role="combobox"][aria-label="切换项目"]',
  )!;
  await act(async () => selector.click());
  const remove = document.querySelector<HTMLButtonElement>(
    'button[aria-label="移除项目 Other workspace"]',
  )!;
  expect(remove).not.toBeNull();
  await act(async () => remove.click());
  expect(selector.textContent).toContain("Demo workspace");
  expect(removeProject).not.toHaveBeenCalled();
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
    "不会删除项目文件",
  );
  const confirm = [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[role="alertdialog"] button',
    ),
  ].find((button) => button.textContent === translate("common.delete"))!;
  await act(async () => confirm.click());
  expect(removeProject).toHaveBeenCalledExactlyOnceWith("other");
  expect(container.querySelector("output")?.textContent).toBe("/project/demo");
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(projectRefresh).not.toHaveBeenCalled();
});

it("keeps the removal dialog open when unregistering fails and allows retry", async () => {
  vi.mocked(removeProject).mockRejectedValueOnce(new Error("Unavailable"));
  await render("/project/demo");
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('header [role="combobox"]')!
      .click(),
  );
  await act(async () =>
    document
      .querySelector<HTMLButtonElement>(
        'button[aria-label="移除项目 Demo workspace"]',
      )!
      .click(),
  );
  const confirm = [
    ...document.querySelectorAll<HTMLButtonElement>(
      '[role="alertdialog"] button',
    ),
  ].find((button) => button.textContent === translate("common.delete"))!;
  await act(async () => confirm.click());
  expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
  expect(container.querySelector("output")?.textContent).toBe("/project/demo");
  await act(async () => confirm.click());
  expect(container.querySelector("output")?.textContent).toBe("/");
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
});

it("places the worktree selector between the project and VS Code and opens the route worktree", async () => {
  await render("/project/demo?worktree=%2Fworkspace%2Ftopic");
  const selector = container.querySelector(
    'header [role="combobox"][aria-label="切换项目"]',
  )!;
  const button = container.querySelector<HTMLButtonElement>(
    'header button[aria-label="VS Code 打开"]',
  )!;
  const worktree = container.querySelector<HTMLButtonElement>(
    'header [role="combobox"][aria-label="切换工作树"]',
  )!;
  expect(worktree).not.toBeNull();
  expect(
    selector.compareDocumentPosition(worktree) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(
    worktree.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(container.querySelector('aside [aria-label="切换工作树"]')).toBeNull();
  expect(button).not.toBeNull();
  expect(button.parentElement?.contains(selector)).toBe(true);
  expect(button.querySelector(".codicon-vscode")).not.toBeNull();
  expect(button.hasAttribute("data-tauri-drag-region")).toBe(false);
  expect(worktree.hasAttribute("data-tauri-drag-region")).toBe(false);
  await act(async () => button.click());
  expect(openDirectoryInVscode).toHaveBeenLastCalledWith("/workspace/topic");
});

it("refreshes worktrees on each menu opening while keeping cached options usable", async () => {
  await refreshProjectWorktrees("demo");
  await render("/project/demo");
  const trigger = container.querySelector<HTMLButtonElement>(
    'button[role="combobox"][aria-label="切换工作树"]',
  )!;
  const getWorktrees = vi.mocked(getProjectWorktrees);
  const initialCalls = getWorktrees.mock.calls.length;
  let finish: (
    worktrees: Awaited<ReturnType<typeof getProjectWorktrees>>,
  ) => void = () => {};
  getWorktrees.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await act(async () => trigger.click());
  expect(getWorktrees).toHaveBeenCalledTimes(initialCalls + 1);
  expect(document.querySelector('[role="listbox"]')?.textContent).toContain(
    "demo-topic",
  );
  expect(trigger.disabled).toBe(false);
  await act(async () => {
    finish([
      {
        path: "<workspace>/demo-new",
        branch: "feature/new",
        head: "fedcba",
        is_main: false,
        locked: false,
        available: true,
      },
      {
        path: "<workspace>/demo",
        branch: "main",
        head: "abcdef",
        is_main: true,
        locked: false,
        available: true,
      },
    ]);
  });
  expect(document.querySelector('[role="listbox"]')?.textContent).toContain(
    "demo-new",
  );
  expect(document.querySelector('[role="listbox"]')?.textContent).not.toContain(
    "demo-topic",
  );
  expect(
    document.getElementById(trigger.getAttribute("aria-activedescendant")!)
      ?.textContent,
  ).toContain("主工作树");
  await act(async () => trigger.click());
  expect(getWorktrees).toHaveBeenCalledTimes(initialCalls + 1);
  await act(async () => {
    trigger.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
  });
  expect(getWorktrees).toHaveBeenCalledTimes(initialCalls + 2);
});

it("separates project, directory and branch selection and preserves the checkout on branch failure", async () => {
  const remove = vi.fn();
  function SharedShell() {
    const location = useLocation();
    return (
      <>
        <WindowTitleBar onOpenCommands={() => {}} />
        <ProjectSwitcher onRemove={remove} />
        <output>
          {location.pathname}
          {location.search}
        </output>
      </>
    );
  }
  await act(async () =>
    root.render(
      <MemoryRouter
        initialEntries={["/project/demo?worktree=%3Cworkspace%3E%2Fdemo-topic"]}
      >
        <WorkspaceFilesProvider>
          <SharedShell />
        </WorkspaceFilesProvider>
      </MemoryRouter>,
    ),
  );
  const checkout = () =>
    container.querySelector<HTMLSelectElement>(
      'select[aria-label="切换工作树"]',
    )!;
  const branch = () =>
    container.querySelector<HTMLButtonElement>(
      'button[aria-label="切换分支"]',
    )!;
  expect(checkout().selectedOptions[0].text).toBe("demo-topic");
  expect(branch().textContent).toContain("feature/shared");
  expect(container.querySelectorAll("header [role=combobox]")).toHaveLength(2);
  expect(
    container.querySelector("header [role=combobox]")?.textContent,
  ).toContain("Demo workspace");
  expect(
    [...container.querySelectorAll("header option")].some((option) =>
      option.textContent?.includes("Other workspace"),
    ),
  ).toBe(true);
  expect(checkout().options[0].text).toContain("主工作树");
  expect(
    container.querySelector('button[aria-label="移除项目 Demo workspace"]'),
  ).toBeNull();
  const directoryTrigger = container.querySelector<HTMLButtonElement>(
    'button[role="combobox"][aria-label="切换工作树"]',
  )!;
  const key = async (value: string) =>
    act(async () => {
      directoryTrigger.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: value,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
  await key("Home");
  await key("Enter");
  expect(checkout().value).toBe(JSON.stringify(["demo", "<workspace>/demo"]));
  expect(branch().textContent).toContain("main");
  await key("End");
  await key("Escape");
  expect(checkout().value).toBe(JSON.stringify(["demo", "<workspace>/demo"]));
  expect(document.querySelector('[role="listbox"]')).toBeNull();
  expect(document.activeElement).toBe(directoryTrigger);
  await key("End");
  await key("ArrowUp");
  await key("Enter");
  expect(checkout().value).toBe(
    JSON.stringify(["demo", "<workspace>/demo-topic"]),
  );
  expect(branch().textContent).toContain("feature/shared");
  expect(runProjectGitAction).not.toHaveBeenCalled();
  const route = container.querySelector("output")!.textContent;
  vi.mocked(getProjectGitReferences).mockResolvedValue({
    entries: [
      { kind: "branches", name: "main", sha: "abcdef" },
      { kind: "branches", name: "feature/shared", sha: "fedcba" },
    ],
    truncated: false,
  });
  vi.mocked(runProjectGitAction).mockRejectedValueOnce(
    new Error("Local changes would be overwritten"),
  );
  await act(async () => branch().click());
  const chooseBranch = () =>
    [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
      (button) => button.textContent === "main",
    )!;
  await act(async () => chooseBranch().click());
  expect(runProjectGitAction).toHaveBeenLastCalledWith(
    "demo",
    "<workspace>/demo-topic",
    "switch_branch",
    "main",
  );
  expect(container.querySelector('[role="alert"]')?.textContent).toContain(
    "Local changes would be overwritten",
  );
  expect(container.querySelector("output")!.textContent).toBe(route);
  vi.mocked(runProjectGitAction).mockImplementationOnce(async () => {
    vi.mocked(getProjectWorktrees).mockResolvedValueOnce([
      {
        path: "<workspace>/demo-topic",
        branch: "main",
        head: "abcdef",
        is_main: false,
        locked: false,
        available: true,
      },
    ]);
    window.dispatchEvent(new Event("project-git-changed"));
  });
  await act(async () => branch().click());
  await act(async () => chooseBranch().click());
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(branch().textContent).toContain("main");
  expect(checkout().selectedOptions[0].text).toBe("demo-topic");
  expect(container.querySelector("output")!.textContent).toBe(route);
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>(
        'header button[aria-label="VS Code 打开"]',
      )!
      .click(),
  );
  expect(openDirectoryInVscode).toHaveBeenLastCalledWith(
    "<workspace>/demo-topic",
  );
  await act(async () =>
    container
      .querySelector<HTMLButtonElement>('button[aria-label="项目操作"]')!
      .click(),
  );
  const removeAction = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
  ].find((button) => button.textContent === "移除项目 Demo workspace")!;
  expect(remove).not.toHaveBeenCalled();
  await act(async () => removeAction.click());
  expect(remove).toHaveBeenCalledWith(expect.objectContaining({ id: "demo" }));
});

it("preserves an unavailable worktree instead of silently selecting the main directory", async () => {
  await act(async () =>
    root.render(
      <MemoryRouter
        initialEntries={["/project/demo?worktree=%3Cworkspace%3E%2Fmissing"]}
      >
        <WorkspaceFilesProvider>
          <WindowTitleBar onOpenCommands={() => {}} />
          <ProjectSwitcher onRemove={() => {}} />
        </WorkspaceFilesProvider>
      </MemoryRouter>,
    ),
  );
  const directory = container.querySelector<HTMLSelectElement>(
    'select[aria-label="切换工作树"]',
  )!;
  expect(directory.selectedOptions[0].text).toBe("missing");
  expect(directory.selectedOptions[0].disabled).toBe(true);
  expect(
    container.querySelector<HTMLButtonElement>('button[aria-label="切换分支"]')!
      .disabled,
  ).toBe(true);
  expect(
    container.querySelector<HTMLButtonElement>(
      'button[aria-label="刷新工作树"]',
    )!.disabled,
  ).toBe(false);
});

it("creates a worktree from the title bar menu, retains failed inputs and switches only after success", async () => {
  await refreshProjectWorktrees("demo");
  await render("/project/demo");
  const trigger = container.querySelector<HTMLButtonElement>(
    'header [role="combobox"][aria-label="切换工作树"]',
  )!;
  await act(async () => trigger.click());
  const create = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
  ].find((item) => item.textContent?.includes("创建工作树…"))!;
  await act(async () => create.click());
  const dialog = document.querySelector("dialog")!;
  const inputs = [...dialog.querySelectorAll("input")];
  expect(document.activeElement).toBe(inputs[0]);
  expect(trigger.textContent).toContain("demo");
  async function fill(input: HTMLInputElement, value: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value",
      )!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  }
  await fill(inputs[0], "feature/new");
  expect(inputs[1].value).toBe("<workspace>/demo-feature-new");
  await fill(inputs[1], "/workspace/new checkout");
  vi.mocked(createProjectWorktree).mockRejectedValueOnce(
    new Error("Branch already exists"),
  );
  const submit = () =>
    dialog
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await act(async () => {
    submit();
    submit();
  });
  expect(createProjectWorktree).toHaveBeenCalledTimes(1);
  expect(createProjectWorktree).toHaveBeenLastCalledWith(
    "demo",
    "<workspace>/demo",
    "feature/new",
    "/workspace/new checkout",
  );
  expect(dialog.querySelector('[role="alert"]')?.textContent).toContain(
    "Branch already exists",
  );
  expect(inputs[0].value).toBe("feature/new");
  expect(inputs[1].value).toBe("/workspace/new checkout");
  expect(trigger.textContent).toContain("demo");
  const created = {
    path: "/workspace/new checkout",
    branch: "feature/new",
    head: "abcdef",
    is_main: false,
    locked: false,
    available: true,
  };
  vi.mocked(createProjectWorktree).mockResolvedValueOnce(created);
  vi.mocked(getProjectWorktrees).mockResolvedValueOnce([created]);
  await act(async () => {
    submit();
  });
  expect(document.querySelector("dialog")).toBeNull();
  expect(trigger.textContent).toContain("new checkout");
  expect(document.activeElement).toBe(trigger);
});

it("cancels worktree creation without changing the current checkout", async () => {
  await refreshProjectWorktrees("demo");
  await render("/project/demo");
  const trigger = container.querySelector<HTMLButtonElement>(
    'header [role="combobox"][aria-label="切换工作树"]',
  )!;
  await act(async () => trigger.click());
  const create = [
    ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
  ].find((item) => item.textContent?.includes("创建工作树…"))!;
  await act(async () => create.click());
  await act(async () =>
    document
      .querySelector("dialog")!
      .dispatchEvent(new Event("cancel", { cancelable: true })),
  );
  expect(document.querySelector("dialog")).toBeNull();
  expect(createProjectWorktree).not.toHaveBeenCalled();
  expect(trigger.textContent).toContain("demo");
  expect(document.activeElement).toBe(trigger);
});

it("places branch actions in the footer and opens the menu above the bottom trigger", async () => {
  function FooterShell() {
    const [branchContainer, setBranchContainer] =
      useState<HTMLDivElement | null>(null);
    return (
      <SidebarVisibilityContext.Provider
        value={{
          resourcePanelVisible: false,
          setResourcePanelVisible: () => {},
          branchContainer,
        }}
      >
        <aside>
          <ProjectSwitcher onRemove={() => {}} />
        </aside>
        <footer>
          <div ref={setBranchContainer} />
        </footer>
      </SidebarVisibilityContext.Provider>
    );
  }
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/project/demo"]}>
        <WorkspaceFilesProvider>
          <FooterShell />
        </WorkspaceFilesProvider>
      </MemoryRouter>,
    ),
  );
  expect(container.querySelector("aside button")).toBeNull();
  const branch = container.querySelector<HTMLButtonElement>(
    'footer button[aria-label="切换分支"]',
  )!;
  expect(branch.textContent).toContain("main");
  vi.spyOn(branch, "getBoundingClientRect").mockReturnValue({
    x: 8,
    y: 740,
    top: 740,
    bottom: 766,
    left: 8,
    right: 160,
    width: 152,
    height: 26,
    toJSON: () => ({}),
  });
  await act(async () => branch.click());
  const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
  expect(menu).not.toBeNull();
  expect(Number.parseFloat(menu.style.top)).toBeLessThan(740);
  const option = [
    ...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
  ].find((item) => item.textContent === "feature/shared")!;
  await act(async () => option.click());
  expect(runProjectGitAction).toHaveBeenLastCalledWith(
    "demo",
    "<workspace>/demo",
    "switch_branch",
    "feature/shared",
  );
});
