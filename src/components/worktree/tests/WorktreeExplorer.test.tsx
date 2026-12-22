// @vitest-environment jsdom
import { act } from "react";
import { MemoryRouter } from "react-router-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { WorktreeExplorer } from "../WorktreeExplorer";
import { getWorktreeFiles } from "../../../lib/worktreeApi";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import type { GitFile } from "../../../lib/gitApi";

vi.mock("../../../lib/worktreeApi", async (original) => ({
  ...(await original<typeof import("../../../lib/worktreeApi")>()),
  getWorktreeFiles: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({ writeText: vi.fn() }));
vi.mock("../../../hooks/useWorktreeDocument", () => ({
  hasPendingWorktreeDocument: vi.fn(),
}));
const t = (key: string, options?: { count: number }) =>
  options ? `${key}: ${options.count}` : key;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));
let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.mocked(getWorktreeFiles).mockImplementation(async (_id, _root, path) =>
    path === "src"
      ? [
          {
            name: "new.ts",
            path: "src/new.ts",
            is_dir: false,
            is_symlink: false,
          },
        ]
      : [{ name: "src", path: "src", is_dir: true, is_symlink: false }],
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("shows collapsed folder changes, opens files and clears decorations without collapsing", async () => {
  const select = vi.fn();
  const files: GitFile[] = [
    {
      path: "src/new.ts",
      status: "added",
      staged: false,
      unstaged: true,
      conflicted: false,
    },
  ];
  const render = (gitFiles: GitFile[]) =>
    root.render(
      <MemoryRouter>
        <WorktreeExplorer
          projectId="demo"
          worktreePath="<workspace>/demo"
          selected="src/new.ts"
          onSelect={select}
          gitFiles={gitFiles}
        />
      </MemoryRouter>,
    );
  await act(async () => render(files));
  expect(
    host.querySelector('[aria-label="git.directoryChanges: 1"]'),
  ).not.toBeNull();
  expect(host.querySelector('[title="src/new.ts"]')).toBeNull();
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[title="src"]')!.click(),
  );
  expect(
    host.querySelector('[aria-label="git.states.untracked"]')?.textContent,
  ).toBe("U");
  const button = host.querySelector<HTMLButtonElement>('[title="src/new.ts"]')!;
  expect(button.getAttribute("aria-pressed")).toBe("true");
  await act(async () => button.click());
  expect(select).toHaveBeenCalledWith("src/new.ts");
  await act(async () => render([]));
  expect(host.querySelector('[aria-label="git.states.untracked"]')).toBeNull();
  expect(
    host.querySelector('[aria-label="git.directoryChanges: 1"]'),
  ).toBeNull();
  expect(host.querySelector('[title="src/new.ts"]')).not.toBeNull();
});

it("requests Git status refresh alongside the file listing", async () => {
  const refresh = vi.fn();
  window.addEventListener("project-git-changed", refresh);
  try {
    await act(async () =>
      root.render(
        <MemoryRouter>
          <WorktreeExplorer
            projectId="demo"
            worktreePath="<workspace>/demo"
            onSelect={vi.fn()}
          />
        </MemoryRouter>,
      ),
    );
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="worktree.refreshFiles"]',
        )!
        .click(),
    );
    expect(refresh).toHaveBeenCalledOnce();
    expect(getWorktreeFiles).toHaveBeenCalledTimes(2);
  } finally {
    window.removeEventListener("project-git-changed", refresh);
  }
});

it("drops a folder deleted on disk and re-reads the tree when the window regains focus", async () => {
  let deleted = false;
  vi.mocked(getWorktreeFiles).mockImplementation(async (_id, _root, path) => {
    if (path === "docs")
      return [
        ...(deleted
          ? []
          : [
              {
                name: "beta",
                path: "docs/beta",
                is_dir: true,
                is_symlink: false,
              },
            ]),
        { name: "a.zip", path: "docs/a.zip", is_dir: false, is_symlink: false },
      ];
    if (path === "docs/beta") throw new Error("No such file or directory");
    return [{ name: "docs", path: "docs", is_dir: true, is_symlink: false }];
  });
  await act(async () =>
    root.render(
      <MemoryRouter>
        <WorktreeExplorer
          projectId="demo"
          worktreePath="<workspace>/demo"
          onSelect={vi.fn()}
        />
      </MemoryRouter>,
    ),
  );
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[title="docs"]')!.click(),
  );
  deleted = true;
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[title="docs/beta"]')!.click(),
  );
  expect(host.querySelector('[title="docs/beta"]')).toBeNull();
  expect(host.textContent).not.toContain(
    "worktree.missingDirectory.accessDescription",
  );
  expect(host.querySelector('[title="docs/a.zip"]')).not.toBeNull();

  vi.mocked(getWorktreeFiles).mockClear();
  await act(async () => window.dispatchEvent(new Event("focus")));
  expect(
    vi
      .mocked(getWorktreeFiles)
      .mock.calls.map((call) => call[2])
      .sort(),
  ).toEqual(["", "docs"]);
});

it("keeps an unreadable folder listed with an indented error and re-reads its parent once", async () => {
  vi.mocked(getWorktreeFiles).mockImplementation(async (_id, _root, path) => {
    if (path === "locked") throw new Error("Permission denied");
    return [
      { name: "locked", path: "locked", is_dir: true, is_symlink: false },
    ];
  });
  await act(async () =>
    root.render(
      <MemoryRouter>
        <WorktreeExplorer
          projectId="demo"
          worktreePath="<workspace>/demo"
          onSelect={vi.fn()}
        />
      </MemoryRouter>,
    ),
  );
  vi.mocked(getWorktreeFiles).mockClear();
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[title="locked"]')!.click(),
  );
  expect(host.querySelector('[title="locked"]')).not.toBeNull();
  const message = host.querySelector<HTMLElement>('[role="status"]');
  expect(message?.textContent).toContain(
    "worktree.missingDirectory.accessDescription",
  );
  expect(message?.style.paddingLeft).toBe("40px");
  expect(
    vi
      .mocked(getWorktreeFiles)
      .mock.calls.map((call) => call[2])
      .sort(),
  ).toEqual(["", "locked"]);
});

it("keeps ignored folders and their children browsable and explains their state", async () => {
  vi.mocked(getWorktreeFiles).mockImplementation(async (_id, _root, path) =>
    path === "cache"
      ? [
          {
            name: "output.txt",
            path: "cache/output.txt",
            is_dir: false,
            is_symlink: false,
            is_ignored: true,
          },
        ]
      : [
          {
            name: "cache",
            path: "cache",
            is_dir: true,
            is_symlink: false,
            is_ignored: true,
          },
        ],
  );
  const select = vi.fn();
  await act(async () =>
    root.render(
      <MemoryRouter>
        <WorktreeExplorer
          projectId="demo"
          worktreePath="<workspace>"
          onSelect={select}
        />
      </MemoryRouter>,
    ),
  );
  const folder = host.querySelector<HTMLButtonElement>('[title="cache"]')!;
  expect(folder.getAttribute("aria-description")).toBe("worktree.gitIgnored");
  await act(async () => folder.click());
  const file = host.querySelector<HTMLButtonElement>(
    '[title="cache/output.txt"]',
  )!;
  expect(file.getAttribute("aria-description")).toBe("worktree.gitIgnored");
  await act(async () => file.click());
  expect(select).toHaveBeenCalledWith("cache/output.txt");
});

it("shows loading beside the expanded folder without adding a loading text row", async () => {
  let complete!: (
    entries: Awaited<ReturnType<typeof getWorktreeFiles>>,
  ) => void;
  const pending = new Promise<Awaited<ReturnType<typeof getWorktreeFiles>>>(
    (resolve) => {
      complete = resolve;
    },
  );
  vi.mocked(getWorktreeFiles).mockImplementation(async (_id, _root, path) =>
    path === "src"
      ? pending
      : [{ name: "src", path: "src", is_dir: true, is_symlink: false }],
  );
  await act(async () =>
    root.render(
      <MemoryRouter>
        <WorktreeExplorer
          projectId="demo"
          worktreePath="<workspace>"
          onSelect={vi.fn()}
        />
      </MemoryRouter>,
    ),
  );
  const folder = host.querySelector<HTMLButtonElement>('[title="src"]')!;
  await act(async () => folder.click());
  expect(
    folder.querySelector('[role="status"][aria-label="common.loading"]'),
  ).not.toBeNull();
  expect(host.textContent).not.toContain("common.loading");
  expect(host.querySelectorAll('[role="status"]')).toHaveLength(1);
  await act(async () =>
    complete([
      {
        name: "example.ts",
        path: "src/example.ts",
        is_dir: false,
        is_symlink: false,
      },
    ]),
  );
  expect(folder.querySelector('[role="status"]')).toBeNull();
  expect(host.querySelector('[title="src/example.ts"]')).not.toBeNull();
});

it("refreshes newly created files only for the matching checkout", async () => {
  await act(async () =>
    root.render(
      <MemoryRouter>
        <WorktreeExplorer
          projectId="demo"
          worktreePath="/projects/demo"
          onSelect={() => {}}
        />
      </MemoryRouter>,
    ),
  );
  vi.mocked(getWorktreeFiles).mockResolvedValue([
    { name: "notes.md", path: "notes.md", is_dir: false, is_symlink: false },
  ]);
  const changed = async (projectId: string) =>
    act(async () => {
      window.dispatchEvent(
        new CustomEvent("agent-hub:worktree-files-changed", {
          detail: { projectId, worktreePath: "/projects/demo" },
        }),
      );
    });
  await changed("other");
  expect(host.textContent).not.toContain("notes.md");
  await changed("demo");
  expect(host.textContent).toContain("notes.md");
});

it("selects visible ranges in both directions and keeps the anchor when shrinking", async () => {
  vi.mocked(getWorktreeFiles).mockImplementation(async (_id, _root, path) =>
    (path ? ["nested.ts"] : ["a.ts", "folder", "b.ts", "c.ts"]).map((name) => ({
      name,
      path: path ? `${path}/${name}` : name,
      is_dir: name === "folder",
      is_symlink: false,
    })),
  );
  const select = vi.fn();
  await act(async () =>
    root.render(
      <MemoryRouter>
        <WorktreeExplorer
          projectId="demo"
          worktreePath="<workspace>"
          onSelect={select}
        />
      </MemoryRouter>,
    ),
  );
  const click = async (path: string, modifiers: MouseEventInit = {}) =>
    act(async () => {
      host
        .querySelector<HTMLButtonElement>(`[data-explorer-path="${path}"]`)!
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, ...modifiers }),
        );
    });
  const selected = () =>
    Array.from(
      host.querySelectorAll<HTMLButtonElement>(
        '[data-explorer-path][aria-pressed="true"]',
      ),
      (row) => row.dataset.explorerPath,
    );
  await click("a.ts");
  await click("c.ts", { shiftKey: true });
  expect(selected()).toEqual(["a.ts", "folder", "b.ts", "c.ts"]);
  expect(
    host
      .querySelector('[data-explorer-path="folder"]')
      ?.getAttribute("aria-expanded"),
  ).toBe("false");
  expect(select.mock.calls).toEqual([["a.ts"]]);
  await click("b.ts", { shiftKey: true });
  expect(selected()).toEqual(["a.ts", "folder", "b.ts"]);
  await click("folder");
  await click("c.ts");
  await click("a.ts", { shiftKey: true });
  expect(selected()).toEqual([
    "a.ts",
    "folder",
    "folder/nested.ts",
    "b.ts",
    "c.ts",
  ]);
  await click("b.ts");
  expect(selected()).toEqual(["b.ts"]);
});

it("toggles individual rows, adds ranges and resets selection for another checkout", async () => {
  vi.mocked(getWorktreeFiles).mockResolvedValue(
    ["a.ts", "link.ts", "b.ts", "c.ts"].map((name) => ({
      name,
      path: name,
      is_dir: false,
      is_symlink: name === "link.ts",
    })),
  );
  const select = vi.fn();
  const render = (worktreePath: string) =>
    root.render(
      <MemoryRouter>
        <WorktreeExplorer
          projectId="demo"
          worktreePath={worktreePath}
          onSelect={select}
        />
      </MemoryRouter>,
    );
  await act(async () => render("<workspace>/one"));
  const click = async (path: string, modifiers: MouseEventInit = {}) =>
    act(async () => {
      host
        .querySelector<HTMLButtonElement>(`[data-explorer-path="${path}"]`)!
        .dispatchEvent(
          new MouseEvent("click", { bubbles: true, ...modifiers }),
        );
    });
  const selected = () =>
    Array.from(
      host.querySelectorAll<HTMLButtonElement>(
        '[data-explorer-path][aria-pressed="true"]',
      ),
      (row) => row.dataset.explorerPath,
    );
  await click("a.ts", { shiftKey: true });
  expect(selected()).toEqual(["a.ts"]);
  await click("c.ts", { metaKey: true });
  expect(selected()).toEqual(["a.ts", "c.ts"]);
  await click("c.ts", { ctrlKey: true });
  expect(selected()).toEqual(["a.ts"]);
  await click("b.ts", { ctrlKey: true, shiftKey: true });
  expect(selected()).toEqual(["a.ts", "b.ts", "c.ts"]);
  expect(select).not.toHaveBeenCalled();
  await act(async () => render("<workspace>/two"));
  expect(selected()).toEqual([]);
  await click("c.ts", { shiftKey: true });
  expect(selected()).toEqual(["c.ts"]);
});

it("uses the visible selection for right-click and keyboard menus and selects an unselected context target", async () => {
  vi.mocked(getWorktreeFiles).mockResolvedValue(
    ["a.ts", "b.ts", "c.ts"].map((name) => ({
      name,
      path: name,
      is_dir: false,
      is_symlink: false,
    })),
  );
  await act(async () =>
    root.render(
      <MemoryRouter>
        <WorktreeExplorer
          projectId="demo"
          worktreePath="/workspace/demo"
          onSelect={vi.fn()}
        />
      </MemoryRouter>,
    ),
  );
  const row = (path: string) =>
    host.querySelector<HTMLButtonElement>(`[data-explorer-path="${path}"]`)!;
  const copy = async (path: string, keyboard = false) => {
    await act(async () =>
      row(path).dispatchEvent(
        keyboard
          ? new KeyboardEvent("keydown", {
              key: "F10",
              shiftKey: true,
              bubbles: true,
            })
          : new MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      ),
    );
    await act(async () =>
      [...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
        .find((item) => item.textContent === "fileTree.copyRelativePath")!
        .click(),
    );
  };
  await act(async () => row("c.ts").click());
  await act(async () =>
    row("a.ts").dispatchEvent(
      new MouseEvent("click", { bubbles: true, shiftKey: true }),
    ),
  );
  await copy("b.ts");
  expect(writeText).toHaveBeenLastCalledWith("a.ts\nb.ts\nc.ts");
  await copy("a.ts", true);
  expect(writeText).toHaveBeenLastCalledWith("a.ts\nb.ts\nc.ts");
  await act(async () =>
    row("b.ts").dispatchEvent(
      new MouseEvent("click", { bubbles: true, metaKey: true }),
    ),
  );
  await copy("b.ts");
  expect(writeText).toHaveBeenLastCalledWith("b.ts");
  expect(row("a.ts").getAttribute("aria-pressed")).toBe("false");
  expect(row("b.ts").getAttribute("aria-pressed")).toBe("true");
  expect(row("c.ts").getAttribute("aria-pressed")).toBe("false");
});

it("shows the returning checkout immediately and reconciles its root in the background", async () => {
  const show = (id: string) =>
    act(async () =>
      root.render(
        <MemoryRouter>
          <WorktreeExplorer
            key={id}
            projectId={id}
            worktreePath="/shared"
            onSelect={vi.fn()}
          />
        </MemoryRouter>,
      ),
    );
  const entry = (name: string) => ({
    name,
    path: name,
    is_dir: false,
    is_symlink: false,
  });
  const read = vi.mocked(getWorktreeFiles);
  read
    .mockResolvedValueOnce([entry("first.ts")])
    .mockResolvedValueOnce([entry("second.ts")]);
  await show("one");
  await show("two");
  let finish!: (files: ReturnType<typeof entry>[]) => void;
  read.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  await show("one");
  expect(host.textContent).toContain("first.ts");
  expect(host.textContent).not.toContain("second.ts");
  await show("two");
  read.mockResolvedValueOnce([entry("updated.ts")]);
  await show("one");
  await act(async () => finish([entry("outdated.ts")]));
  expect(host.textContent).not.toContain("outdated.ts");
  expect(host.textContent).toContain("updated.ts");
  expect(host.textContent).not.toContain("first.ts");
});
