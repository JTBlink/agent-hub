// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { WorktreeFilePreview } from "../WorktreeFilePreview";
import { WorktreePreviewsContext } from "../../../hooks/worktreePreviewsContext";
import {
  developmentPlan,
  startDevelopment,
} from "../../../lib/developmentPreview";
import { readWorktreeFile, writeWorktreeFile } from "../../../lib/worktreeApi";
import {
  codeEditor,
  installCodeEditorGeometry,
} from "../../../test/codeEditor";
import {
  discardWorktreeDocument,
  hasPendingWorktreeDocument,
} from "../../../hooks/useWorktreeDocument";
import { notifyWorktreeFileSaved } from "../../../lib/worktreeFileEvents";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
vi.mock("../../../lib/developmentPreview", () => ({
  developmentPlan: vi.fn(),
  startDevelopment: vi.fn(),
}));
vi.mock("@tauri-apps/plugin-clipboard-manager", () => ({
  writeText: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../../../i18n", () => ({ default: { t: (key: string) => key } }));
vi.mock("../../../lib/worktreeApi", () => ({
  readWorktreeFile: vi.fn(),
  writeWorktreeFile: vi.fn(),
}));

it("opens Git metadata in a read-only editor", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  installCodeEditorGeometry();
  vi.mocked(readWorktreeFile).mockResolvedValue("ref: refs/heads/main\n");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <WorktreeFilePreview
          projectId="read-only-demo"
          worktreePath="/workspace/demo"
          path=".git/HEAD"
        />,
      ),
    );
    expect(codeEditor(host).state.doc.toString()).toBe(
      "ref: refs/heads/main\n",
    );
    expect(codeEditor(host).state.readOnly).toBe(true);
    expect(host.querySelector('[aria-label="common.save"]')).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  }
});

it("edits highlighted worktree code, preserves a failed-save draft across remounts, and saves against the original text", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  installCodeEditorGeometry();
  vi.mocked(readWorktreeFile).mockResolvedValue("fn main() {}\n");
  vi.mocked(writeWorktreeFile).mockRejectedValueOnce(
    new Error("File changed on disk"),
  );
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const render = () =>
    root.render(
      <WorktreeFilePreview
        projectId="edit-demo"
        worktreePath="~/projects/demo"
        path="src/main.rs"
      />,
    );
  await act(async () => render());
  expect(codeEditor(host).contentDOM.getAttribute("contenteditable")).toBe(
    "true",
  );
  const button = (text: string) =>
    [...host.querySelectorAll<HTMLButtonElement>("button")].find(
      (button) => button.textContent === text,
    )!;
  expect(button("common.edit")).toBeUndefined();
  await act(async () => {
    const editor = codeEditor(host);
    editor.dispatch({
      changes: {
        from: 0,
        to: editor.state.doc.length,
        insert: "fn updated() {}\n",
      },
    });
  });
  expect(
    hasPendingWorktreeDocument("edit-demo", "~/projects/demo", "src"),
  ).toBe(true);
  expect(
    hasPendingWorktreeDocument("edit-demo", "~/projects/demo", "src/main.rs"),
  ).toBe(true);
  expect(hasPendingWorktreeDocument("edit-demo", "~/projects/demo", "sr")).toBe(
    false,
  );
  expect(hasPendingWorktreeDocument("other", "~/projects/demo", "src")).toBe(
    false,
  );
  expect(
    hasPendingWorktreeDocument("edit-demo", "~/projects/other", "src"),
  ).toBe(false);
  await act(async () => button("common.save").click());
  expect(host.textContent).toContain("File changed on disk");
  expect(codeEditor(host).state.sliceDoc()).toBe("fn updated() {}\n");
  await act(async () => root.render(null));
  await act(async () => render());
  expect(codeEditor(host).state.sliceDoc()).toBe("fn updated() {}\n");
  expect(readWorktreeFile).toHaveBeenCalledTimes(1);
  vi.mocked(writeWorktreeFile).mockResolvedValueOnce();
  await act(async () => button("common.save").click());
  expect(writeWorktreeFile).toHaveBeenLastCalledWith(
    "edit-demo",
    "~/projects/demo",
    "src/main.rs",
    "fn main() {}\n",
    "fn updated() {}\n",
  );
  expect(host.textContent).not.toContain("worktree.unsaved");
  expect(
    hasPendingWorktreeDocument("edit-demo", "~/projects/demo", "src"),
  ).toBe(false);
  expect(codeEditor(host).contentDOM.getAttribute("contenteditable")).toBe(
    "true",
  );
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("reads the latest file after a save during loading and keeps later local edits", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  installCodeEditorGeometry();
  const scope = {
    projectId: "file-refresh",
    worktreePath: "/work/main",
    relativePath: "settings.json",
  };
  let finishRead: (content: string) => void = () => {};
  vi.mocked(readWorktreeFile)
    .mockReset()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRead = resolve;
        }),
    )
    .mockResolvedValue('{"version":2}');
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <WorktreeFilePreview
          projectId={scope.projectId}
          worktreePath={scope.worktreePath}
          path={scope.relativePath}
        />,
      ),
    );
    await act(async () => {
      notifyWorktreeFileSaved(scope);
      finishRead('{"version":1}');
    });
    expect(codeEditor(host).state.sliceDoc()).toBe('{"version":2}');
    expect(readWorktreeFile).toHaveBeenCalledTimes(2);

    await act(async () => {
      const editor = codeEditor(host);
      editor.dispatch({
        changes: {
          from: 0,
          to: editor.state.doc.length,
          insert: '{"draft":true}',
        },
      });
    });
    await act(async () => notifyWorktreeFileSaved(scope));
    expect(codeEditor(host).state.sliceDoc()).toBe('{"draft":true}');
    expect(readWorktreeFile).toHaveBeenCalledTimes(2);
  } finally {
    await act(async () => {
      discardWorktreeDocument(
        JSON.stringify([
          scope.projectId,
          scope.worktreePath,
          scope.relativePath,
        ]),
      );
      root.unmount();
    });
    host.remove();
    vi.unstubAllGlobals();
  }
});

it.each(["cancel", "discard", "save", "failure"])(
  "handles %s when closing an unsaved file",
  async (action) => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    vi.clearAllMocks();
    installCodeEditorGeometry();
    vi.mocked(readWorktreeFile).mockResolvedValue("original");
    if (action === "failure")
      vi.mocked(writeWorktreeFile).mockRejectedValue(new Error("Conflict"));
    else vi.mocked(writeWorktreeFile).mockResolvedValue();
    const { WorktreeFileCloseButton } =
      await import("../WorktreeFileCloseButton");
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    const onClose = vi.fn();
    const props = {
      projectId: `close-${action}`,
      worktreePath: "~/projects/demo",
      path: "demo.ts",
    };
    await act(async () =>
      root.render(
        <>
          <WorktreeFilePreview {...props} />
          <WorktreeFileCloseButton {...props} onClose={onClose} />
        </>,
      ),
    );
    await act(async () =>
      codeEditor(host).dispatch({
        changes: { from: 0, to: 8, insert: "changed" },
      }),
    );
    await act(async () =>
      host
        .querySelector<HTMLButtonElement>(
          '[aria-label="fileReader.closeFile"]',
        )!
        .click(),
    );
    expect(onClose).not.toHaveBeenCalled();
    const dialog = host.querySelector('[role="alertdialog"]')!;
    expect(dialog).not.toBeNull();
    const label =
      action === "cancel"
        ? "common.cancel"
        : action === "discard"
          ? "worktree.dontSave"
          : "common.save";
    await act(async () =>
      [...dialog.querySelectorAll<HTMLButtonElement>("button")]
        .find((button) => button.textContent === label)!
        .click(),
    );
    if (action === "cancel" || action === "failure") {
      expect(onClose).not.toHaveBeenCalled();
      expect(codeEditor(host).state.sliceDoc()).toBe("changed");
    } else expect(onClose).toHaveBeenCalledOnce();
    if (action === "failure")
      expect(dialog.textContent).toContain("worktree.saveBeforeCloseFailed");
    if (action === "discard") {
      expect(writeWorktreeFile).not.toHaveBeenCalled();
      expect(codeEditor(host).state.sliceDoc()).toBe("original");
    }
    if (action === "save")
      expect(writeWorktreeFile).toHaveBeenCalledWith(
        props.projectId,
        props.worktreePath,
        props.path,
        "original",
        "changed",
      );
    await act(async () =>
      discardWorktreeDocument(
        JSON.stringify([props.projectId, props.worktreePath, props.path]),
      ),
    );
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  },
);

it("opens Markdown directly in the editable source view", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  installCodeEditorGeometry();
  vi.mocked(readWorktreeFile).mockResolvedValue("# Demo\n");
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  await act(async () =>
    root.render(
      <WorktreeFilePreview
        projectId="markdown-editor"
        worktreePath="~/projects/demo"
        path="README.md"
      />,
    ),
  );
  expect(codeEditor(host).state.sliceDoc()).toBe("# Demo\n");
  expect(codeEditor(host).state.readOnly).toBe(false);
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it("moves file controls into the shared toolbar and offers previews for supported documents", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  installCodeEditorGeometry();
  vi.mocked(readWorktreeFile).mockResolvedValue("# Toolbar example");
  vi.mocked(writeWorktreeFile).mockResolvedValue();
  const host = document.createElement("div");
  const toolbar = document.createElement("div");
  document.body.append(toolbar, host);
  const root = createRoot(host);
  const render = (path: string) =>
    root.render(
      <WorktreeFilePreview
        key={path}
        projectId="toolbar-demo"
        worktreePath="~/projects/demo"
        path={path}
        toolbarContainer={toolbar}
      />,
    );
  await act(async () => render("README.md"));
  expect(host.querySelector('[aria-label="settings.refresh"]')).toBeNull();
  const breadcrumb = host.querySelector(
    'nav[aria-label="fileReader.filePath"]',
  )!;
  expect(breadcrumb.textContent).toBe("README.md");
  expect(breadcrumb.getAttribute("title")).toBe("~/projects/demo/README.md");
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('[aria-label="common.copyPath"]')!
      .click(),
  );
  expect(writeText).toHaveBeenLastCalledWith("~/projects/demo/README.md");
  expect(
    toolbar.querySelector('[aria-label="common.openInVscode"]'),
  ).toBeNull();
  expect(
    toolbar.querySelector('[aria-label="settings.refresh"]'),
  ).not.toBeNull();
  expect(
    toolbar.querySelector('[aria-label="fileReader.preview"]'),
  ).not.toBeNull();
  await act(async () =>
    toolbar
      .querySelector<HTMLButtonElement>('[aria-label="fileReader.preview"]')!
      .click(),
  );
  expect(host.querySelector("article h1")?.textContent).toBe("Toolbar example");
  await act(async () =>
    toolbar
      .querySelector<HTMLButtonElement>('[aria-label="fileReader.source"]')!
      .click(),
  );
  await act(async () => {
    const editor = codeEditor(host);
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: "# Changed" },
    });
  });
  expect(toolbar.textContent).toContain("worktree.unsaved");
  const save = toolbar.querySelector<HTMLButtonElement>(
    '[aria-label="common.save"]',
  )!;
  expect(save.disabled).toBe(false);
  await act(async () => save.click());
  expect(writeWorktreeFile).toHaveBeenLastCalledWith(
    "toolbar-demo",
    "~/projects/demo",
    "README.md",
    "# Toolbar example",
    "# Changed",
  );
  expect(save.disabled).toBe(true);
  await act(async () => render("config/example.ts"));
  expect(
    host.querySelector('nav[aria-label="fileReader.filePath"]')?.textContent,
  ).toBe("configexample.ts");
  expect(host.querySelector('nav [aria-current="page"]')?.textContent).toBe(
    "example.ts",
  );
  expect(
    toolbar.querySelector('[aria-label="fileReader.preview"]'),
  ).not.toBeNull();
  await act(async () => render("unknown.exe"));
  expect(toolbar.querySelector('[aria-label="fileReader.preview"]')).toBeNull();
  expect(
    toolbar.querySelector('[aria-label="fileReader.wrap"]'),
  ).not.toBeNull();
  await act(async () => root.unmount());
  expect(toolbar.children).toHaveLength(0);
  host.remove();
  toolbar.remove();
  vi.unstubAllGlobals();
});

it("previews the edited HTML file directly even when its project has a development server", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  installCodeEditorGeometry();
  vi.mocked(readWorktreeFile).mockResolvedValue("<h1>File preview</h1>");
  vi.mocked(developmentPlan).mockResolvedValue({
    directory: "/workspace/demo",
    url: "http://127.0.0.1:5173/docs/report.html",
    running: false,
    launch: { relative_path: "docs/report.html", port: 5173 },
  });
  vi.mocked(startDevelopment).mockResolvedValue("http://127.0.0.1:5173");
  vi.mocked(developmentPlan).mockClear();
  vi.mocked(startDevelopment).mockClear();
  const open = vi.fn(async () => {});
  const host = document.createElement("div");
  const toolbar = document.createElement("div");
  document.body.append(host, toolbar);
  const root = createRoot(host);
  try {
    await act(async () =>
      root.render(
        <WorktreePreviewsContext.Provider
          value={{
            tabs: [],
            selected: null,
            select: () => {},
            open,
            close: () => {},
            registerClose: () => () => {},
          }}
        >
          <WorktreeFilePreview
            projectId="direct-preview"
            worktreePath="/workspace/demo"
            path="docs/report.html"
            toolbarContainer={toolbar}
          />
        </WorktreePreviewsContext.Provider>,
      ),
    );
    await act(async () =>
      toolbar
        .querySelector<HTMLButtonElement>('[aria-label="fileReader.preview"]')!
        .click(),
    );
    expect(developmentPlan).not.toHaveBeenCalled();
    expect(startDevelopment).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledExactlyOnceWith(
      "direct-preview",
      "/workspace/demo",
      "docs/report.html",
      undefined,
    );
  } finally {
    await act(async () => root.unmount());
    host.remove();
    toolbar.remove();
    vi.unstubAllGlobals();
  }
});
