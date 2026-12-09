// @vitest-environment jsdom
import { act, StrictMode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { EditorView } from "@codemirror/view";
import { GitDiffViewer } from "./GitDiffViewer";
import { installCodeEditorGeometry } from "../../test/codeEditor";
const t = (key: string) => key;
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t }) }));
let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  installCodeEditorGeometry();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});
const patch = "@@ -10,4 +10,3 @@\n context\n-old one\n-old two\n+new\n end\n";
const editors = () =>
  [...host.querySelectorAll<HTMLElement>(".cm-editor")].map((node) =>
    EditorView.findFromDOM(node)!,
  );
it.each(["scripts/demo.py", "src/demo.ts"])(
  "highlights syntax on both sides of %s",
  async (path) => {
    const context = path.endsWith(".py") ? "import os" : 'import os from "os";';
    const changes = `@@ -1,2 +1,2 @@\n ${context}\n-print("before")\n+print("after")\n`;
    await act(async () =>
      root.render(
        <StrictMode>
          <GitDiffViewer patch={changes} staged={false} path={path} />
        </StrictMode>,
      ),
    );
    await vi.waitFor(() => {
      const views = editors();
      expect(views).toHaveLength(2);
      for (const [index, view] of views.entries()) {
        const tokens = [...view.contentDOM.querySelectorAll("span")].map(
          (node) => node.textContent,
        );
        expect(tokens).toContain("import");
        expect(tokens).toContain(index === 0 ? '"before"' : '"after"');
      }
    });
  },
);
it("selects and copies only source text from one side, excluding line numbers, gaps and the other version", async () => {
  await act(async () =>
    root.render(<GitDiffViewer patch={patch} staged={false} path="demo.ts" />),
  );
  const [left, right] = editors();
  expect(left.state.sliceDoc()).toBe("context\nold one\nold two\nend");
  expect(right.state.sliceDoc()).toBe("context\nnew\nend");
  expect(host.querySelector(".cm-lineNumbers")?.textContent).toContain("10");
  expect(right.state.readOnly).toBe(true);
  await act(async () => {
    left.focus();
    left.dispatch({ selection: { anchor: 0, head: left.state.doc.length } });
  });
  const copied: Record<string, string> = {};
  const event = new Event("copy", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: {
      clearData: () => {},
      setData: (type: string, value: string) => {
        copied[type] = value;
      },
    },
  });
  left.contentDOM.dispatchEvent(event);
  expect(copied["text/plain"]).toBe("context\nold one\nold two\nend");
  expect(copied["text/plain"]).not.toContain("new");
  expect(right.state.selection.main.empty).toBe(true);
  await act(async () => {
    right.scrollDOM.scrollTop = 100;
    right.scrollDOM.dispatchEvent(new Event("scroll"));
  });
  expect(left.scrollDOM.scrollTop).toBe(100);
  await act(async () => {
    left.scrollDOM.scrollTop = 40;
    left.scrollDOM.dispatchEvent(new Event("scroll"));
  });
  expect(right.scrollDOM.scrollTop).toBe(40);
});
it("updates decorations atomically when opening a shorter patch and supports empty versions", async () => {
  await act(async () =>
    root.render(<GitDiffViewer patch={patch} staged path="demo.ts" />),
  );
  await act(async () =>
    root.render(
      <GitDiffViewer
        patch={"@@ -0,0 +1 @@\n+const added = true;\n"}
        staged
        path="new.ts"
      />,
    ),
  );
  const [left, right] = editors();
  expect(left.state.sliceDoc()).toBe("");
  expect(right.state.sliceDoc()).toBe("const added = true;");
  expect(host.querySelectorAll(".diff-code-spacer").length).toBeGreaterThan(0);
  expect(
    host.querySelector('[role="scrollbar"]')?.getAttribute("aria-controls"),
  ).toBe(right.scrollDOM.id);
});

it("navigates change blocks in both layouts and applies the toolbar display controls", async () => {
  const onOpenFile = vi.fn();
  const changes =
    "@@ -1,5 +1,5 @@\n start\n-old one\n+new one\n keep\n-old two\n+new two\n end\n";
  await act(async () =>
    root.render(
      <GitDiffViewer
        patch={changes}
        staged={false}
        path="demo.ts"
        onOpenFile={onOpenFile}
      />,
    ),
  );
  const button = (label: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
  const click = (label: string) => act(async () => button(label).click());
  await click("git.nextChange");
  expect(
    editors()[1].state.doc.lineAt(editors()[1].state.selection.main.head).text,
  ).toBe("new one");
  await click("git.nextChange");
  expect(
    editors()[1].state.doc.lineAt(editors()[1].state.selection.main.head).text,
  ).toBe("new two");
  await click("git.nextChange");
  expect(
    editors()[1].state.doc.lineAt(editors()[1].state.selection.main.head).text,
  ).toBe("new one");
  await click("git.previousChange");
  expect(
    editors()[1].state.doc.lineAt(editors()[1].state.selection.main.head).text,
  ).toBe("new two");
  await click("fileReader.wrap");
  expect(
    editors().every((view) =>
      view.contentDOM.classList.contains("cm-lineWrapping"),
    ),
  ).toBe(true);
  await click("git.showWhitespace");
  expect(host.querySelector(".cm-highlightSpace")).not.toBeNull();
  await click("git.collapseUnchanged");
  expect(button("git.collapseUnchanged").getAttribute("aria-pressed")).toBe(
    "true",
  );
  await click("git.collapseUnchanged");
  expect(host.querySelector('[role="scrollbar"]')).not.toBeNull();
  await click("git.split");
  expect(editors()).toHaveLength(1);
  expect(editors()[0].state.sliceDoc()).toBe(changes);
  await click("git.nextChange");
  expect(
    editors()[0].state.doc.lineAt(editors()[0].state.selection.main.head).text,
  ).toBe("-old one");
  await click("git.previousChange");
  expect(
    editors()[0].state.doc.lineAt(editors()[0].state.selection.main.head).text,
  ).toBe("-old two");
  await click("git.file");
  expect(onOpenFile).toHaveBeenCalledOnce();
});

it("navigates a deletion on the original side and disables navigation for a non-text diff", async () => {
  await act(async () =>
    root.render(
      <GitDiffViewer
        patch={"@@ -1,2 +1 @@\n-removed\n context\n"}
        staged={false}
      />,
    ),
  );
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('button[aria-label="git.nextChange"]')!
      .click(),
  );
  expect(editors()[0].hasFocus).toBe(true);
  expect(
    editors()[0].state.doc.lineAt(editors()[0].state.selection.main.head).text,
  ).toBe("removed");
  await act(async () =>
    root.render(<GitDiffViewer patch="Binary files differ" staged={false} />),
  );
  expect(
    host.querySelector<HTMLButtonElement>(
      'button[aria-label="git.nextChange"]',
    )!.disabled,
  ).toBe(true);
  expect(
    host.querySelector<HTMLButtonElement>('button[aria-label="git.file"]')!
      .disabled,
  ).toBe(true);
});

it("explains identical YAML versions and lets the user open the file", async () => {
  const open = vi.fn();
  await act(async () =>
    root.render(
      <GitDiffViewer
        patch=""
        path="change-record.yaml"
        staged={false}
        onOpenFile={open}
      />,
    ),
  );
  expect(host.textContent).toContain("git.identicalContent");
  expect(host.textContent).not.toContain("git.noDiff");
  const button = [...host.querySelectorAll<HTMLButtonElement>("button")].find(
    (item) => item.textContent === "git.file",
  )!;
  await act(async () => button.click());
  expect(open).toHaveBeenCalledOnce();
  await act(async () =>
    root.render(<GitDiffViewer patch="Binary files differ" staged={false} />),
  );
  expect(host.textContent).toContain("git.noDiff");
  expect(host.textContent).not.toContain("git.identicalContent");
});

it("shows unchanged JSON on both sides of a historical rename", async () => {
  const source = '{\n  "enabled": true\n}\n';
  await act(async () =>
    root.render(
      <GitDiffViewer
        patch="similarity index 100%\nrename from old.json\nrename to config.json\n"
        unchangedText={source}
        path="config.json"
        staged={false}
        historical
      />,
    ),
  );
  expect(editors().map((editor) => editor.state.sliceDoc())).toEqual([
    source,
    source,
  ]);
  await vi.waitFor(() => {
    for (const editor of editors()) {
      expect(
        editor.dom.querySelector(".cm-lineNumbers")?.textContent,
      ).toContain("2");
      expect(
        [...editor.contentDOM.querySelectorAll("span")].map(
          (token) => token.textContent,
        ),
      ).toContain('"enabled"');
    }
  });
  expect(host.textContent).not.toContain("git.noDiff");
  expect(
    host.querySelector(".diff-code-hunk, .diff-code-added, .diff-code-removed"),
  ).toBeNull();
  expect(
    host.querySelector<HTMLButtonElement>('button[aria-label="git.nextChange"]')
      ?.disabled,
  ).toBe(true);
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('button[aria-label="git.split"]')!
      .click(),
  );
  expect(editors().map((editor) => editor.state.sliceDoc())).toEqual([source]);
});

it("keeps unified decorations and navigation valid for CRLF patches", async () => {
  const changes = "@@ -1,2 +1,2 @@\r\n context\r\n-old\r\n+new\r\n";
  await act(async () =>
    root.render(<GitDiffViewer patch={changes} staged={false} />),
  );
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('button[aria-label="git.split"]')!
      .click(),
  );
  expect(editors()).toHaveLength(1);
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('button[aria-label="git.nextChange"]')!
      .click(),
  );
  expect(
    editors()[0].state.doc.lineAt(editors()[0].state.selection.main.head).text,
  ).toBe("-old");
  expect(host.querySelectorAll(".diff-code-removed")).toHaveLength(1);
  expect(host.querySelectorAll(".diff-code-added")).toHaveLength(1);
});

it("shows changes beyond the preview limit in both layouts", async () => {
  const context = Array.from(
    { length: 10_020 },
    (_, index) => ` context ${index}`,
  ).join("\n");
  const patch = `@@ -1,10022 +1,10022 @@\n${context}\n-before\n+after\n end\n`;
  await act(async () =>
    root.render(<GitDiffViewer patch={patch} staged={false} path="en.json" />),
  );
  const button = (name: string) =>
    host.querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!;
  expect(editors()[0].state.sliceDoc().includes("\nbefore\n")).toBe(true);
  expect(editors()[1].state.sliceDoc().includes("\nafter\n")).toBe(true);
  expect(editors()[1].state.sliceDoc()).not.toContain("context 0\n");
  expect(host.querySelector(".cm-lineNumbers")?.textContent).toContain("10021");
  expect(button("git.nextChange").disabled).toBe(false);
  await act(async () => button("git.split").click());
  expect(editors()[0].state.sliceDoc()).toContain("\n-before\n+after\n");
});

it("shows full context by default and toggles unchanged regions in both layouts", async () => {
  const before = Array.from({ length: 12 }, (_, i) => ` before ${i}`).join(
    "\n",
  );
  const after = Array.from({ length: 12 }, (_, i) => ` after ${i}`).join("\n");
  const full = `@@ -1,25 +1,25 @@\n${before}\n-old\n+new\n${after}\n`;
  await act(async () =>
    root.render(<GitDiffViewer patch={full} staged={false} />),
  );
  const click = (name: string) =>
    act(async () =>
      host
        .querySelector<HTMLButtonElement>(`button[aria-label="${name}"]`)!
        .click(),
    );
  expect(editors()[1].state.sliceDoc()).toContain("before 0");
  await click("git.collapseUnchanged");
  expect(editors()[1].state.sliceDoc()).not.toContain("before 0");
  expect(editors()[1].state.sliceDoc()).toContain("before 11\nnew\nafter 0");
  expect(host.querySelector(".cm-lineNumbers")?.textContent).toContain("10");
  await click("git.nextChange");
  expect(
    editors()[1].state.doc.lineAt(editors()[1].state.selection.main.head).text,
  ).toBe("new");
  await click("git.split");
  expect(editors()[0].state.sliceDoc()).not.toContain("before 0");
  await click("git.collapseUnchanged");
  expect(editors()[0].state.sliceDoc()).toBe(full);
  await click("git.collapseUnchanged");
  await click("git.nextChange");
  expect(
    editors()[0].state.doc.lineAt(editors()[0].state.selection.main.head).text,
  ).toBe("-old");
});

it.each([
  {
    path: "qt.xml",
    content:
      '<?xml version="1.0" encoding="UTF-8"?>\n<testsuite>\n  <testcase name="renders" />',
  },
  {
    path: "change-record.yaml",
    content: 'version: 1\nchanges:\n  - summary: "更新输入界面"',
  },
])(
  "renders a new $path as source text in the working side",
  async ({ path, content }) => {
    const lines = content.split("\n");
    const patch = `diff --git a/${path} b/${path}\nnew file mode 100644\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((line) => `+${line}`).join("\n")}\n`;
    await act(async () =>
      root.render(<GitDiffViewer patch={patch} staged={false} path={path} />),
    );
    const [left, right] = editors();
    expect(left.state.sliceDoc()).toBe("");
    expect(right.state.sliceDoc()).toBe(content);
    expect(host.textContent).not.toContain("git.noDiff");
  },
);
