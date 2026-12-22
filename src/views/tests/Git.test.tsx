// @vitest-environment jsdom
import { invokeArgs } from "../../tests/invokeArgs";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { invoke } from "@tauri-apps/api/core";
import {
  Link,
  MemoryRouter,
  Route,
  Routes,
  useLocation,
} from "react-router-dom";
import { toast } from "sonner";
import { expect, it, vi } from "vitest";
import { SidebarVisibilityContext } from "../../hooks/sidebarVisibility";
import {
  GitEditorVisibilityContext,
  GitEditorTabsContext,
} from "../../hooks/gitEditorVisibility";
import { Git } from ".././Git";
import { WorkspaceFilesProvider } from "../../components/worktree/WorkspaceFilesContext";
import { WorktreeCheckoutSwitcher } from "../../components/worktree/WorktreeCheckoutSwitcher";
import {
  useWorkspaceFiles,
  WorkspaceFilesContext,
} from "../../hooks/useWorkspaceFiles";
import {
  commitProjectGit,
  runProjectGitAction,
  getProjectGitReferences,
  discardProjectGitChanges,
  setProjectGitStaged,
  getProjectGitDiff,
  getProjectGitCommit,
  getProjectGitCommitDiff,
  getProjectGitStatus,
  getProjectGitGraph,
  type GitStatus,
} from "../../lib/gitApi";
import { getProjectGitStatus as readGitStatus } from "../../lib/projectGitStatus";
import { makeProject } from "../../../tests/fixtures/workspace";
import { installCodeEditorGeometry } from "../../test/codeEditor";

vi.mock("sonner", () => ({
  toast: {
    loading: vi.fn(() => "git-notice"),
    success: vi.fn(),
    dismiss: vi.fn(),
  },
}));

function WorkspaceControl() {
  const { setCheckout } = useWorkspaceFiles();
  return (
    <button
      data-select-workspace
      onClick={() =>
        setCheckout({ projectId: "second", worktreePath: "<workspace>/demo" })
      }
    >
      Switch workspace
    </button>
  );
}
function TestGit() {
  return (
    <MemoryRouter>
      <WorkspaceFilesProvider>
        <WorkspaceControl />
        <Git />
      </WorkspaceFilesProvider>
    </MemoryRouter>
  );
}

const emptyState = vi.hoisted(() => ({
  noProjects: false,
  loading: false,
  appError: null as string | null,
}));

const translate = (key: string) => key;
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: translate, i18n: { language: "en" } }),
}));
vi.mock("../../i18n", () => ({ default: { t: (key: string) => key } }));
vi.mock("../../context/AppContext", () => ({
  useApp: () => ({
    loading: emptyState.loading,
    appError: emptyState.appError,
    projects: emptyState.noProjects
      ? []
      : [
          { ...makeProject(), id: "first", name: "First" },
          { ...makeProject(), id: "second", name: "Second" },
        ],
  }),
}));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: vi.fn(),
}));
vi.mock("../../lib/gitApi", () => ({
  getProjectGitRemotes: vi.fn().mockResolvedValue([]),
  commitProjectGit: vi.fn(),
  runProjectGitAction: vi.fn(),
  getProjectGitReferences: vi.fn(),
  discardProjectGitChanges: vi.fn(),
  setProjectGitStaged: vi.fn(),
  getProjectGitStatus: vi.fn(),
  getProjectGitGraph: vi.fn(),
  getProjectGitDiff: vi.fn(),
  getProjectGitCommit: vi.fn(),
  getProjectGitCommitDiff: vi.fn(),
}));

it("follows the shared checkout on entry and when the workspace changes without overwriting it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(getProjectGitStatus).mockClear();
  vi.mocked(getProjectGitStatus).mockResolvedValue({
    branch: "topic",
    head: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    state: "Clean",
    files: [],
    commits: [],
    truncated: false,
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  const setCheckout = vi.fn();
  const render = (path: string) => (
    <WorkspaceFilesContext.Provider
      value={{
        files: {},
        setFiles: vi.fn(),
        checkout: { projectId: "second", worktreePath: path },
        setCheckout,
      }}
    >
      <MemoryRouter>
        <Git />
      </MemoryRouter>
    </WorkspaceFilesContext.Provider>
  );
  try {
    await act(async () => root.render(render("<workspace>/topic")));
    expect(getProjectGitStatus).toHaveBeenCalledTimes(1);
    expect(getProjectGitStatus).toHaveBeenLastCalledWith(
      "second",
      "<workspace>/topic",
    );
    expect(host.querySelector('[aria-label="tasks.project"]')).toBeNull();
    expect(host.querySelector('[aria-label="git.worktree"]')).toBeNull();
    await act(async () => root.render(render("<workspace>/other")));
    expect(getProjectGitStatus).toHaveBeenLastCalledWith(
      "second",
      "<workspace>/other",
    );
    expect(setCheckout).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("opens source control for the newly navigated project without waiting for the terminal page to publish a checkout", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  vi.mocked(getProjectGitStatus).mockClear();
  vi.mocked(getProjectGitStatus).mockResolvedValue({
    branch: "new-project",
    head: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    state: "Clean",
    files: [],
    commits: [],
    truncated: false,
  });
  const projects = [
    { ...makeProject(), id: "first", path: "/projects/first" },
    { ...makeProject(), id: "second", path: "/projects/second" },
  ];
  function RoutedWorkspace() {
    const { pathname, search } = useLocation();
    return (
      <WorkspaceFilesProvider
        projects={projects}
        pathname={pathname}
        search={search}
      >
        <Link
          to="/project/second?worktree=%2Fprojects%2Fsecond-topic"
          data-next-project
        >
          Second
        </Link>
        <Link to="/git" data-open-git>
          Git
        </Link>
        <Routes>
          <Route path="/project/:id" element={<div />} />
          <Route path="/git" element={<Git />} />
        </Routes>
      </WorkspaceFilesProvider>
    );
  }
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/project/first"]}>
          <RoutedWorkspace />
        </MemoryRouter>,
      ),
    );
    await act(async () =>
      host.querySelector<HTMLAnchorElement>("[data-next-project]")!.click(),
    );
    await act(async () =>
      host.querySelector<HTMLAnchorElement>("[data-open-git]")!.click(),
    );
    expect(getProjectGitStatus).toHaveBeenLastCalledWith(
      "second",
      "/projects/second-topic",
    );
    expect(
      host.querySelector("textarea")?.getAttribute("placeholder"),
    ).not.toContain("first");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
    localStorage.clear();
  }
});

it("keeps source control open and reads fresh changes when switching worktrees from the title bar", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const main = "<workspace>/demo";
  const topic = "<workspace>/demo-topic";
  let mainFile = "original.ts";
  const status: GitStatus = {
    branch: "main",
    head: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    state: "Clean",
    files: [],
    commits: [],
    truncated: false,
  };
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === "get_project_worktrees")
      return [main, topic].map((path) => ({
        path,
        branch: path === main ? "main" : "topic",
        head: "abcdef",
        is_main: path === main,
        locked: false,
        available: true,
      }));
    if (command === "get_project_git_status")
      return {
        ...status,
        files: [
          {
            path:
              invokeArgs(args)?.worktreePath === main ? mainFile : "topic.ts",
            old_path: null,
            status: "modified",
            staged: false,
            unstaged: true,
            conflicted: false,
          },
        ],
      };
    return null;
  });
  vi.mocked(getProjectGitStatus).mockImplementation(readGitStatus);
  const host = document.createElement("div");
  const root = createRoot(host);
  document.body.append(host);
  const choose = async (label: string) => {
    await act(async () =>
      host.querySelector<HTMLButtonElement>('[role="combobox"]')!.click(),
    );
    const option = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="option"]'),
    ].find((item) => item.textContent?.includes(label));
    await act(async () => option!.click());
  };
  try {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/git"]}>
          <WorkspaceFilesProvider>
            <WorktreeCheckoutSwitcher />
            <Routes>
              <Route path="/git" element={<Git />} />
              <Route
                path="/project/:id"
                element={<div>Project workspace</div>}
              />
            </Routes>
          </WorkspaceFilesProvider>
        </MemoryRouter>,
      ),
    );
    expect(host.textContent).toContain("original.ts");
    await choose("demo-topic");
    expect(host.textContent).toContain("topic.ts");
    expect(host.textContent).not.toContain("original.ts");

    mainFile = "updated.ts";
    await choose("worktree.main");
    expect(host.textContent).toContain("updated.ts");
    expect(host.textContent).not.toContain("topic.ts");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.mocked(invoke).mockReset();
    vi.mocked(getProjectGitStatus).mockReset();
    vi.unstubAllGlobals();
  }
});

it("keeps staged and unstaged diffs separate and ignores an older project's result", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  installCodeEditorGeometry();
  const status: GitStatus = {
    branch: "feature/parser",
    head: "abcdef",
    upstream: "origin/main",
    ahead: 2,
    behind: 1,
    state: "Clean",
    truncated: false,
    commits: [
      { sha: "abcdef", summary: "Improve parser", author: "demo", time: 1000 },
    ],
    files: [
      {
        path: "src/parser.rs",
        staged: true,
        unstaged: true,
        conflicted: false,
        status: "modified",
      },
    ],
  };
  vi.mocked(getProjectGitStatus).mockResolvedValue(status);
  let finish!: (text: string) => void;
  vi.mocked(getProjectGitDiff)
    .mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    )
    .mockResolvedValue("@@ -0,0 +1 @@\n+new diff\n");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<TestGit />));
  expect(host.textContent).toContain("feature/parser");
  const change = (staged: boolean) =>
    [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) =>
        button.getAttribute("aria-label") ===
        `${staged ? "git.staged" : "git.unstaged"}: src/parser.rs`,
    )!;
  await act(async () => change(true).click());
  expect(getProjectGitDiff).toHaveBeenLastCalledWith(
    "first",
    "<workspace>/demo",
    "src/parser.rs",
    true,
  );
  expect(
    host.querySelector('[role="combobox"][aria-label="tasks.project"]'),
  ).toBeNull();
  await act(async () =>
    host.querySelector<HTMLButtonElement>("[data-select-workspace]")!.click(),
  );
  await act(async () => change(false).click());
  expect(getProjectGitDiff).toHaveBeenLastCalledWith(
    "second",
    "<workspace>/demo",
    "src/parser.rs",
    false,
  );
  await act(async () => finish("+old diff\n"));
  expect(host.textContent).not.toContain("old diff");
  expect(host.textContent).toContain("new diff");
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("stages the selected file and keeps the message when a commit fails", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(getProjectGitStatus).mockResolvedValue({
    branch: "main",
    head: "abcdef",
    upstream: null,
    ahead: null,
    behind: null,
    state: "Clean",
    truncated: false,
    commits: [],
    files: [
      {
        path: "src/demo.ts",
        staged: true,
        unstaged: true,
        conflicted: false,
        status: "modified",
      },
    ],
  });
  vi.mocked(setProjectGitStaged).mockResolvedValue();
  vi.mocked(commitProjectGit)
    .mockRejectedValueOnce(new Error("Hook rejected commit"))
    .mockResolvedValue();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  localStorage.setItem("agent-hub:sidebar-width", "360");
  await act(async () => root.render(<TestGit />));
  localStorage.removeItem("agent-hub:sidebar-width");
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>(
        '[aria-label="git.stageFile: src/demo.ts"]',
      )!
      .click(),
  );
  expect(setProjectGitStaged).toHaveBeenLastCalledWith(
    "first",
    "<workspace>/demo",
    ["src/demo.ts"],
    true,
  );
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>(
        '[aria-label="git.unstageFile: src/demo.ts"]',
      )!
      .click(),
  );
  expect(setProjectGitStaged).toHaveBeenLastCalledWith(
    "first",
    "<workspace>/demo",
    ["src/demo.ts"],
    false,
  );
  const input = host.querySelector("textarea")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!.call(input, "Improve parser");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[type="submit"]')!.click(),
  );
  expect(commitProjectGit).toHaveBeenLastCalledWith(
    "first",
    "<workspace>/demo",
    "Improve parser",
  );
  expect(host.querySelector('[role="alert"]')?.textContent).toContain(
    "Hook rejected commit",
  );
  expect(input.value).toBe("Improve parser");
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>(
        'header [aria-label="git.actions.commit"]',
      )!
      .click(),
  );
  expect(input.value).toBe("");
  const group = [
    ...host.querySelectorAll<HTMLButtonElement>("button[aria-expanded]"),
  ].find((button) => button.textContent?.includes("git.stagedChanges"))!;
  await act(async () => group.click());
  expect(group.getAttribute("aria-expanded")).toBe("false");
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("blocks duplicate staging and commits without staged changes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(getProjectGitStatus).mockResolvedValue({
    branch: "main",
    head: null,
    upstream: null,
    ahead: null,
    behind: null,
    state: "Clean",
    truncated: false,
    commits: [],
    files: [
      {
        path: "demo.ts",
        staged: false,
        unstaged: true,
        conflicted: false,
        status: "added",
      },
    ],
  });
  vi.mocked(setProjectGitStaged).mockClear();
  vi.mocked(commitProjectGit).mockClear();
  let finish!: () => void;
  vi.mocked(setProjectGitStaged).mockReturnValueOnce(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<TestGit />));
  expect(
    host.querySelector<HTMLButtonElement>('[type="submit"]')!.disabled,
  ).toBe(true);
  await act(async () =>
    host
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
  expect(commitProjectGit).not.toHaveBeenCalled();
  const stage = host.querySelector<HTMLButtonElement>(
    '[aria-label="git.stageAll"]',
  )!;
  await act(async () => {
    stage.click();
    stage.click();
  });
  expect(setProjectGitStaged).toHaveBeenCalledTimes(1);
  expect(
    host.querySelector('[role="combobox"][aria-label="tasks.project"]'),
  ).toBeNull();
  await act(async () => finish());
  expect(
    host.querySelector('[role="combobox"][aria-label="git.worktree"]'),
  ).toBeNull();
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("hides its change sidebar when the shared shell displays another sidebar", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(getProjectGitStatus).mockResolvedValue({
    branch: "main",
    head: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    state: "Clean",
    truncated: false,
    files: [],
    commits: [],
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = (visible: boolean) =>
    root.render(
      <SidebarVisibilityContext.Provider
        value={{
          resourcePanelVisible: visible,
          setResourcePanelVisible: () => {},
        }}
      >
        <TestGit />
      </SidebarVisibilityContext.Provider>,
    );
  try {
    await act(async () => render(false));
    const sidebar = host.querySelector(".git-sidebar")!;
    expect(sidebar.hasAttribute("hidden")).toBe(false);
    await act(async () => render(true));
    expect(sidebar.hasAttribute("hidden")).toBe(true);
    await act(async () => render(false));
    expect(sidebar.hasAttribute("hidden")).toBe(false);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("renders source control in the shell sidebar while keeping diffs in the editor", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(getProjectGitStatus).mockResolvedValue({
    branch: "main",
    head: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    state: "Clean",
    truncated: false,
    commits: [],
    files: [
      {
        path: "README.md",
        staged: false,
        unstaged: true,
        conflicted: false,
        status: "modified",
      },
    ],
  });
  vi.mocked(getProjectGitDiff).mockResolvedValue("@@ -0,0 +1 @@\n+hello\n");
  const host = document.createElement("div");
  const sidebarContainer = document.createElement("div");
  const statusContainer = document.createElement("div");
  document.body.append(sidebarContainer, statusContainer, host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <SidebarVisibilityContext.Provider
          value={{
            resourcePanelVisible: false,
            setResourcePanelVisible: () => {},
            sidebarContainer,
            statusContainer,
          }}
        >
          <TestGit />
        </SidebarVisibilityContext.Provider>,
      ),
    );
    expect(host.querySelector(".git-sidebar")).toBeNull();
    expect(statusContainer.textContent).toContain("main");
    expect(statusContainer.textContent).toContain("git.localRefs");
    expect(host.textContent).not.toContain("git.localRefs");
    expect(
      sidebarContainer.querySelector('[aria-label="tasks.project"]'),
    ).toBeNull();
    expect(sidebarContainer.querySelector("form")).not.toBeNull();
    await act(async () =>
      sidebarContainer
        .querySelector<HTMLButtonElement>(
          '[aria-label="git.unstaged: README.md"]',
        )!
        .click(),
    );
    expect(host.textContent).toContain("README.md");
    expect(getProjectGitDiff).toHaveBeenLastCalledWith(
      "first",
      "<workspace>/demo",
      "README.md",
      false,
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
    sidebarContainer.remove();
    statusContainer.remove();
    vi.unstubAllGlobals();
  }
});

it("opens committed file diffs separately from working changes", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  installCodeEditorGeometry();
  const sha = "a".repeat(40);
  vi.mocked(getProjectGitStatus).mockResolvedValue({
    branch: "main",
    head: sha,
    upstream: null,
    ahead: null,
    behind: null,
    state: "Clean",
    truncated: false,
    files: [],
    commits: [
      { sha, summary: "Historical update", author: "example", time: 1000 },
    ],
  });
  vi.mocked(getProjectGitCommit).mockResolvedValue({
    sha,
    message: "Historical update",
    author: "example",
    committer: "example",
    author_email: "user@example.invalid",
    committer_email: "user@example.invalid",
    time: 1000,
    parents: [],
    additions: 1,
    deletions: 0,
    truncated: false,
    files: [{ path: "src/demo.ts", old_path: null, status: "added" }],
  });
  vi.mocked(getProjectGitCommitDiff).mockResolvedValue({
    content: "@@ -0,0 +1 @@\n+historical content\n",
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<TestGit />));
    expect(
      host
        .querySelector('[aria-label="git.commits"] button[aria-expanded]')
        ?.getAttribute("aria-expanded"),
    ).toBe("false");
    expect(host.querySelector(".git-history-commit")).toBeNull();
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('[aria-label="git.actions.history"]')!
        .click(),
    );
    await act(async () => {
      const details = host.querySelector<HTMLDetailsElement>(
        ".git-history-commit",
      )!;
      details.open = true;
      details.dispatchEvent(new Event("toggle"));
    });
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="git.commitFile: src/demo.ts"]',
        )!
        .click(),
    );
    expect(getProjectGitCommitDiff).toHaveBeenLastCalledWith(
      "first",
      "<workspace>/demo",
      sha,
      "src/demo.ts",
      undefined,
    );
    expect(host.textContent).toContain("historical content");
    expect(host.textContent).toContain("git.parentVersion");
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(host.textContent).toContain("src/demo.ts");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("requires confirmation before discarding a folder and keeps failures retryable", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(getProjectGitStatus).mockResolvedValue({
    branch: "main",
    head: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    state: "Clean",
    truncated: false,
    commits: [],
    files: [
      {
        path: "src/demo.ts",
        staged: false,
        unstaged: true,
        conflicted: false,
        status: "modified",
      },
      {
        path: "other.ts",
        staged: false,
        unstaged: true,
        conflicted: false,
        status: "modified",
      },
    ],
  });
  vi.mocked(discardProjectGitChanges)
    .mockReset()
    .mockRejectedValueOnce(new Error("Unable to restore"))
    .mockResolvedValue();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<TestGit />));
  const open = () =>
    host
      .querySelector<HTMLButtonElement>(
        '[aria-label="git.discardChanges: src"]',
      )!
      .click();
  const dialogButton = (label: string) =>
    [
      ...document.querySelectorAll<HTMLButtonElement>(
        '[role="alertdialog"] button',
      ),
    ].find((button) => button.textContent === label)!;
  await act(async () => open());
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
    "src/demo.ts",
  );
  expect(discardProjectGitChanges).not.toHaveBeenCalled();
  await act(async () => dialogButton("common.cancel").click());
  expect(discardProjectGitChanges).not.toHaveBeenCalled();
  await act(async () => open());
  await act(async () => dialogButton("git.discardChanges").click());
  expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain(
    "Unable to restore",
  );
  await act(async () => dialogButton("git.discardChanges").click());
  expect(discardProjectGitChanges).toHaveBeenLastCalledWith(
    "first",
    "<workspace>/demo",
    ["src/demo.ts"],
  );
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("opens Git Graph from source control and returns to the selected diff on close", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(getProjectGitStatus).mockResolvedValue({
    branch: "main",
    head: null,
    upstream: null,
    ahead: 0,
    behind: 0,
    state: "Clean",
    truncated: false,
    commits: [],
    files: [
      {
        path: "README.md",
        staged: false,
        unstaged: true,
        conflicted: false,
        status: "modified",
      },
    ],
  });
  vi.mocked(getProjectGitDiff).mockResolvedValue("@@ -0,0 +1 @@\n+hello\n");
  vi.mocked(getProjectGitGraph).mockResolvedValue({
    commits: [
      {
        sha: "a".repeat(40),
        summary: "Example graph commit",
        author: "Example",
        time: 1793408400,
        parents: [],
        refs: [{ name: "main", remote: false }],
      },
    ],
    has_more: false,
  });
  const host = document.createElement("div");
  document.body.append(host);
  const tablist = document.createElement("div");
  tablist.setAttribute("role", "tablist");
  const terminalTab = document.createElement("button");
  terminalTab.setAttribute("role", "tab");
  terminalTab.textContent = "herdr-demo";
  tablist.append(terminalTab);
  host.append(tablist);
  const content = document.createElement("div");
  host.append(content);
  const root = createRoot(content);
  const selectEditor = vi.fn();
  const setEditorVisible = vi.fn();
  try {
    await act(async () =>
      root.render(
        <GitEditorVisibilityContext.Provider value={setEditorVisible}>
          <GitEditorTabsContext.Provider
            value={{ container: tablist, active: true, onSelect: selectEditor }}
          >
            <TestGit />
          </GitEditorTabsContext.Provider>
        </GitEditorVisibilityContext.Provider>,
      ),
    );
    expect(setEditorVisible).toHaveBeenLastCalledWith(false);
    expect(host.textContent).not.toContain("git.chooseFile");
    expect(host.textContent).not.toContain("git.reviewHint");
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="git.unstaged: README.md"]',
        )!
        .click(),
    );
    const graphButton = host.querySelector<HTMLButtonElement>(
      '[aria-label="git.graph.open"]',
    )!;
    expect(setEditorVisible).toHaveBeenLastCalledWith(true);
    const actions = graphButton.closest(
      '[role="group"][aria-label="git.actions.label"]',
    );
    expect(actions).not.toBeNull();
    expect(actions?.closest("header")?.querySelector("h1")?.textContent).toBe(
      "git.sourceControl",
    );
    const toolbarButtons = [...actions!.querySelectorAll("button")];
    expect(
      toolbarButtons
        .slice(-2)
        .map((button) => button.getAttribute("aria-label")),
    ).toEqual(["git.actions.refresh", "git.actions.more"]);
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('[aria-label="git.graph.open"]')!
        .click(),
    );
    expect(
      host
        .querySelector('[aria-label="git.graph.open"]')
        ?.getAttribute("aria-pressed"),
    ).toBe("true");
    expect(host.querySelector("table")?.textContent).toContain(
      "Example graph commit",
    );
    const graphTab = [
      ...tablist.querySelectorAll<HTMLButtonElement>('[role="tab"]'),
    ].find((tab) => tab.textContent === "git.graph.title")!;
    expect(graphTab).toBeTruthy();
    expect(tablist.querySelector('[role="tab"]')).toBe(terminalTab);
    expect(content.querySelector('[role="tablist"]')).toBeNull();
    selectEditor.mockClear();
    await act(async () => graphTab.click());
    expect(selectEditor).toHaveBeenCalledOnce();
    expect(getProjectGitGraph).toHaveBeenLastCalledWith(
      "first",
      "<workspace>/demo",
      true,
      200,
    );
    vi.mocked(runProjectGitAction).mockResolvedValue();
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="git.graph.tools"] [aria-label="git.actions.fetch"]',
        )!
        .click(),
    );
    expect(runProjectGitAction).toHaveBeenLastCalledWith(
      "first",
      "<workspace>/demo",
      "fetch",
    );
    await act(async () =>
      host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click(),
    );
    expect(getProjectGitGraph).toHaveBeenLastCalledWith(
      "first",
      "<workspace>/demo",
      false,
      200,
    );
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('[aria-label="git.graph.close"]')!
        .click(),
    );
    expect(host.querySelector("table")).toBeNull();
    expect(host.querySelector(".cm-editor")).not.toBeNull();
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('[aria-label="common.close"]')!
        .click(),
    );
    expect(setEditorVisible).toHaveBeenLastCalledWith(false);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("runs toolbar operations against the selected checkout and switches change layouts", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.mocked(getProjectGitStatus).mockResolvedValue({
    branch: "main",
    head: "abcdef",
    upstream: "origin/main",
    ahead: 1,
    behind: 0,
    state: "Clean",
    truncated: false,
    commits: [],
    files: [
      {
        path: "src/demo.ts",
        staged: false,
        unstaged: true,
        conflicted: false,
        status: "modified",
      },
    ],
  });
  vi.mocked(getProjectGitReferences).mockResolvedValue({
    entries: [
      { kind: "branches", name: "main", sha: "abcdef" },
      { kind: "branches", name: "topic", sha: "fedcba" },
    ],
    truncated: false,
  });
  vi.mocked(runProjectGitAction).mockReset().mockResolvedValue();
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const button = (label: string) =>
    host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
  try {
    localStorage.setItem("agent-hub:sidebar-width", "360");
    await act(async () => root.render(<TestGit />));
    localStorage.removeItem("agent-hub:sidebar-width");
    let finishPull!: () => void;
    vi.mocked(runProjectGitAction).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finishPull = resolve;
        }),
    );
    await act(async () => button("git.actions.pull").click());
    expect(toast.loading).toHaveBeenCalledWith("git.actions.running");
    expect(host.querySelector(".git-panel")?.textContent).not.toContain(
      "git.actions.running",
    );
    await act(async () => finishPull());
    expect(toast.success).toHaveBeenCalledWith("git.actions.completed", {
      id: "git-notice",
    });
    expect(host.querySelector(".git-panel")?.textContent).not.toContain(
      "git.actions.completed",
    );
    expect(runProjectGitAction).toHaveBeenLastCalledWith(
      "first",
      "<workspace>/demo",
      "pull",
    );
    await act(async () => button("git.actions.push").click());
    expect(runProjectGitAction).toHaveBeenLastCalledWith(
      "first",
      "<workspace>/demo",
      "push",
    );
    expect(button("git.unstaged: src/demo.ts").textContent).not.toContain(
      "src/",
    );
    await act(async () => button("git.actions.layout").click());
    expect(button("git.unstaged: src/demo.ts").textContent).toContain(
      "src/demo.ts",
    );
    expect(button("git.actions.layout").getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(button("git.actions.history").getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(
      host
        .querySelector('[aria-label="git.commits"] button[aria-expanded]')
        ?.getAttribute("aria-expanded"),
    ).toBe("false");
    await act(async () => button("git.actions.history").click());
    expect(button("git.actions.history").getAttribute("aria-pressed")).toBe(
      "true",
    );
    const historyHeader = host.querySelector<HTMLButtonElement>(
      '[aria-label="git.commits"] button[aria-expanded]',
    )!;
    expect(historyHeader.getAttribute("aria-expanded")).toBe("true");
    await act(async () => historyHeader.click());
    expect(historyHeader.getAttribute("aria-expanded")).toBe("false");
    expect(button("git.actions.history").getAttribute("aria-pressed")).toBe(
      "false",
    );
    await act(async () => historyHeader.click());
    expect(historyHeader.getAttribute("aria-expanded")).toBe("true");
    await act(async () => button("git.actions.history").click());
    expect(button("git.actions.history").getAttribute("aria-pressed")).toBe(
      "false",
    );
    expect(
      host
        .querySelector('[aria-label="git.commits"] button[aria-expanded]')
        ?.getAttribute("aria-expanded"),
    ).toBe("false");
    await act(async () => button("git.actions.branches").click());
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    const topic = () =>
      [
        ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
      ].find((item) => item.textContent === "topic")!;
    vi.mocked(runProjectGitAction).mockRejectedValueOnce(
      new Error("Branch is checked out elsewhere"),
    );
    await act(async () => topic().click());
    expect(runProjectGitAction).toHaveBeenLastCalledWith(
      "first",
      "<workspace>/demo",
      "switch_branch",
      "topic",
    );
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "Branch is checked out elsewhere",
    );
    await act(async () => button("git.actions.branches").click());
    await act(async () => topic().click());
    expect(document.querySelector('[role="menu"]')).toBeNull();
    await act(async () => button("git.actions.more").click());
    const menuFetch = [
      ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'),
    ].find((e) => e.textContent === "git.actions.fetch")!;
    await act(async () => menuFetch.click());
    expect(runProjectGitAction).toHaveBeenLastCalledWith(
      "first",
      "<workspace>/demo",
      "fetch",
    );
    let reject!: (error: Error) => void;
    vi.mocked(runProjectGitAction).mockReturnValueOnce(
      new Promise((_, fail) => {
        reject = fail;
      }),
    );
    await act(async () => button("git.actions.pull").click());
    expect(button("git.actions.push").disabled).toBe(true);
    const calls = vi.mocked(runProjectGitAction).mock.calls.length;
    await act(async () => button("git.actions.pull").click());
    expect(runProjectGitAction).toHaveBeenCalledTimes(calls);
    await act(async () =>
      host.querySelector<HTMLButtonElement>("[data-select-workspace]")!.click(),
    );
    await act(async () => reject(new Error("Old checkout failure")));
    expect(host.textContent).not.toContain("Old checkout failure");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("waits for project loading and distinguishes failure from an empty project list", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  emptyState.noProjects = true;
  emptyState.loading = true;
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<TestGit />));
    expect(host.textContent).not.toContain("git.noProjects");
    expect(
      [...host.querySelectorAll('[role="status"]')].map(
        (node) => node.textContent,
      ),
    ).toContain("common.loading");

    emptyState.loading = false;
    emptyState.appError = "Unable to load projects";
    await act(async () => root.render(<TestGit />));
    expect(host.textContent).not.toContain("git.noProjects");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      emptyState.appError,
    );

    emptyState.appError = null;
    await act(async () => root.render(<TestGit />));
    expect(host.textContent).toContain("git.noProjects");
  } finally {
    await act(async () => root.unmount());
    emptyState.noProjects = false;
    emptyState.loading = false;
    emptyState.appError = null;
    vi.unstubAllGlobals();
  }
});

it("uses a Git-specific empty state when no projects are available", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  emptyState.noProjects = true;
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<TestGit />));
    expect(host.textContent).toContain("git.noProjects");
    expect(host.textContent).not.toContain("terminal.noProjects");
    for (const resource of [
      await import("../../i18n/zh.json"),
      await import("../../i18n/en.json"),
      await import("../../i18n/zh-TW.json"),
    ]) {
      expect(resource.default.git.noProjects).toBeTruthy();
      expect(resource.default.git.noProjects).not.toBe("git.noProjects");
    }
  } finally {
    await act(async () => root.unmount());
    emptyState.noProjects = false;
    vi.unstubAllGlobals();
  }
});

it("opens historical files in separate tabs and preserves the selected Graph commit", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  installCodeEditorGeometry();
  const sha = "c".repeat(40);
  vi.mocked(getProjectGitStatus).mockResolvedValue({
    branch: "main",
    head: sha,
    upstream: null,
    ahead: 0,
    behind: 0,
    state: "Clean",
    truncated: false,
    files: [],
    commits: [],
  });
  vi.mocked(getProjectGitGraph).mockResolvedValue({
    commits: [
      {
        sha,
        summary: "Keep Graph selection",
        author: "Example",
        time: 1000,
        parents: [],
        refs: [],
      },
    ],
    has_more: false,
  });
  vi.mocked(getProjectGitCommit).mockResolvedValue({
    sha,
    message: "Example",
    author: "Example",
    committer: "Example",
    author_email: "user@example.invalid",
    committer_email: "user@example.invalid",
    time: 1000,
    parents: [],
    additions: 1,
    deletions: 0,
    truncated: false,
    files: [
      { path: "src/one.ts", old_path: null, status: "modified" },
      { path: "src/two.ts", old_path: null, status: "modified" },
    ],
  });
  vi.mocked(getProjectGitCommitDiff).mockResolvedValue({
    content: "@@ -1 +1 @@\n-old\n+new\n",
  });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const tab = (name: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
      (button) => button.textContent === name,
    )!;
  try {
    await act(async () => root.render(<TestGit />));
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>('[aria-label="git.graph.open"]')!
        .click(),
    );
    const commit = host.querySelector<HTMLButtonElement>(
      '[data-commit-index="0"]',
    )!;
    await act(async () => commit.click());
    const graph = host.querySelector('[aria-label="git.graph.title"]')!;
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="git.commitFile: src/one.ts"]',
        )!
        .click(),
    );
    const first = tab("one.ts (cccccccc^ ↔ cccccccc)");
    expect(first.getAttribute("aria-selected")).toBe("true");
    expect(tab("git.graph.title").getAttribute("aria-selected")).toBe("false");
    expect(host.querySelector('[aria-label="git.graph.title"]')).toBe(graph);
    await act(async () => tab("git.graph.title").click());
    expect(commit.getAttribute("aria-pressed")).toBe("true");
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="git.commitFile: src/two.ts"]',
        )!
        .click(),
    );
    expect(tab("two.ts (cccccccc^ ↔ cccccccc)")).toBeTruthy();
    expect(tab("one.ts (cccccccc^ ↔ cccccccc)")).toBe(first);
    await act(async () => first.click());
    expect(first.getAttribute("aria-selected")).toBe("true");
    await act(async () =>
      first
        .parentElement!.querySelector<HTMLButtonElement>(
          '[aria-label="common.close"]',
        )!
        .click(),
    );
    expect(tab("one.ts (cccccccc^ ↔ cccccccc)")).toBeUndefined();
    expect(tab("git.graph.title").getAttribute("aria-selected")).toBe("true");
    expect(tab("two.ts (cccccccc^ ↔ cccccccc)")).toBeTruthy();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("shows ordinary folders without an error and initializes only on request", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  vi.mocked(getProjectGitStatus).mockResolvedValue(null);
  vi.mocked(runProjectGitAction).mockReset();
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<TestGit />));
    expect(host.textContent).toContain("git.noRepository");
    expect(host.querySelector('[role="alert"]')).toBeNull();
    expect(host.querySelector("textarea")).toBeNull();
    expect(runProjectGitAction).not.toHaveBeenCalled();
    const button = () =>
      Array.from(host.querySelectorAll("button")).find(
        (item) => item.textContent === "git.initializeRepository",
      )!;
    vi.mocked(runProjectGitAction).mockRejectedValueOnce(
      new Error("Read-only directory"),
    );
    await act(async () => button().click());
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      "Read-only directory",
    );
    expect(button().disabled).toBe(false);
    let finish!: () => void;
    vi.mocked(runProjectGitAction).mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await act(async () => button().click());
    expect(host.textContent).toContain("git.initializingRepository");
    vi.mocked(getProjectGitStatus).mockResolvedValue({
      branch: null,
      head: null,
      upstream: null,
      ahead: null,
      behind: null,
      state: "Clean",
      files: [],
      commits: [],
      truncated: false,
    });
    await act(async () => finish());
    expect(runProjectGitAction).toHaveBeenLastCalledWith(
      "first",
      "<workspace>/demo",
      "initialize",
    );
    expect(host.textContent).not.toContain("git.noRepository");
    expect(host.querySelector("textarea")).not.toBeNull();
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("keeps actual repository read failures visible", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  vi.mocked(getProjectGitStatus).mockRejectedValue(
    new Error("Cannot read repository index"),
  );
  const host = document.createElement("div");
  const root = createRoot(host);
  try {
    await act(async () => root.render(<TestGit />));
    expect(host.querySelector('[role="alert"]')?.textContent).toContain(
      "Cannot read repository index",
    );
    expect(host.textContent).not.toContain("git.initializeRepository");
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it.each(["src/notes.md", "src"])(
  "opens scoped history for %s and keeps the repository graph available",
  async (path) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    const sha = "d".repeat(40);
    vi.mocked(getProjectGitStatus).mockResolvedValue({
      branch: "topic",
      head: sha,
      upstream: null,
      ahead: 0,
      behind: 0,
      state: "Clean",
      files: [],
      commits: [],
      truncated: false,
    });
    vi.mocked(getProjectGitGraph).mockResolvedValue({
      commits: [
        {
          sha,
          author: "Example",
          summary: "File history commit",
          time: 1,
          parents: [],
          refs: [],
        },
      ],
      has_more: false,
    });
    const checkout = { projectId: "second", worktreePath: "<workspace>/topic" };
    vi.mocked(getProjectGitCommit).mockImplementation(
      async (_project, _worktree, commit, ...scope) => ({
        sha: commit,
        author: "Example",
        author_email: "",
        committer: "Example",
        committer_email: "",
        message: "File history commit",
        time: 1,
        parents: [],
        files: ["src/notes.md", "src/nested/other.md", "unrelated.md"]
          .filter(
            (file) =>
              scope.length === 0 ||
              file === scope[0] ||
              file.startsWith(`${scope[0]}/`),
          )
          .map((file) => ({ path: file, old_path: null, status: "modified" })),
        additions: 0,
        deletions: 0,
        truncated: false,
      }),
    );
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const button = (label: string) =>
      host.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!;
    try {
      await act(async () =>
        root.render(
          <MemoryRouter
            initialEntries={[
              {
                pathname: "/git",
                state: { gitFileHistory: { ...checkout, path } },
              },
            ]}
          >
            <WorkspaceFilesContext.Provider
              value={{
                files: {},
                checkout,
                setCheckout: vi.fn(),
                setFiles: vi.fn(),
              }}
            >
              <Git />
            </WorkspaceFilesContext.Provider>
          </MemoryRouter>,
        ),
      );
      expect(getProjectGitGraph).toHaveBeenLastCalledWith(
        "second",
        "<workspace>/topic",
        true,
        200,
        undefined,
        path,
      );
      const history = host.querySelector(
        'section[aria-label="git.graph.pathTitle"]',
      )!;
      expect(history.textContent).toContain("File history commit");
      const commitButton = [...history.querySelectorAll("button")].find(
        (item) => item.textContent === "File history commit",
      );
      await act(async () => commitButton!.click());
      expect(getProjectGitCommit).toHaveBeenLastCalledWith(
        "second",
        "<workspace>/topic",
        sha,
        path,
      );
      expect(history.textContent).toContain("notes.md");
      expect(history.textContent).not.toContain("unrelated.md");
      expect(history.textContent?.includes("other.md")).toBe(path === "src");

      await act(async () => button("git.graph.open").click());
      expect(getProjectGitGraph).toHaveBeenLastCalledWith(
        "second",
        "<workspace>/topic",
        true,
        200,
      );
      expect(
        host.querySelector('section[aria-label="git.graph.pathTitle"]'),
      ).toBe(history);
      await act(async () => button("git.graph.closePath").click());
      expect(
        host.querySelector('section[aria-label="git.graph.pathTitle"]'),
      ).toBeNull();
    } finally {
      await act(async () => root.unmount());
      host.remove();
      vi.unstubAllGlobals();
    }
  },
);
