// @vitest-environment jsdom
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { DroppedFileEditors } from "../DroppedFileEditors";
import {
  WorkspaceFilesContext,
  type WorkspaceFiles,
} from "../../../hooks/useWorkspaceFiles";
import {
  codeEditor,
  installCodeEditorGeometry,
} from "../../../test/codeEditor";
import { previewApi } from "../../../features/preview/api";
import { queuePreviewDocument } from "../../../features/preview/shared/openRequests";

const events = vi.hoisted(() => ({
  drop: (() => {}) as (event: { payload: string[] }) => void,
  stop: vi.fn(),
}));
vi.mock("../../../lib/workspaceWindow", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/workspaceWindow")>()),
  listenWorkspaceEvent: async (name: string, callback: typeof events.drop) => {
    expect(name).toBe("editor-file-drop");
    events.drop = callback;
    return events.stop;
  },
}));
vi.mock("@tauri-apps/api/core", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@tauri-apps/api/core")>()),
  invoke: vi.fn(),
}));
vi.mock("../../../features/preview/api", () => ({
  previewApi: { openDocument: vi.fn() },
}));
vi.mock("../../../features/preview/shared/openRequests", () => ({
  PREVIEW_TAB_LIMIT: 12,
  queuePreviewDocument: vi.fn(),
}));
vi.mock("react-i18next", () => {
  const t = (key: string) => key;
  return { useTranslation: () => ({ t }) };
});
vi.mock("../../../i18n", () => ({ default: { t: (key: string) => key } }));
function Host() {
  const [files, setFiles] = useState<WorkspaceFiles>({});
  const { pathname } = useLocation();
  return (
    <WorkspaceFilesContext.Provider
      value={{
        files,
        setFiles,
        setCheckout: vi.fn(),
        checkout: { projectId: "p", worktreePath: "/linked" },
      }}
    >
      <output>
        {pathname} {JSON.stringify(files)}
      </output>
      <DroppedFileEditors
        projects={[
          { id: "p", path: "/repo" },
          { id: "w", path: "C:\\repo" },
        ]}
      />
    </WorkspaceFilesContext.Provider>
  );
}
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  installCodeEditorGeometry();
  vi.mocked(invoke).mockResolvedValue("original");
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <MemoryRouter>
        <Host />
      </MemoryRouter>,
    ),
  );
});
afterEach(async () => {
  await act(async () => root.unmount());
  expect(events.stop).toHaveBeenCalled();
  host.remove();
  vi.unstubAllGlobals();
});
const drop = (...payload: string[]) =>
  act(async () => events.drop({ payload }));

it("selects a project file in the checkout editor", async () => {
  await drop("/linked/src/app.ts");
  expect(host.querySelector("output")?.textContent).toContain("/project/p");
  expect(host.querySelector("output")?.textContent).toContain(
    '"path":"src/app.ts","shown":true',
  );
  expect(previewApi.openDocument).not.toHaveBeenCalled();
});

it("uses a writable source editor for text and reserves resource previews for media and PDF", async () => {
  vi.mocked(previewApi.openDocument).mockResolvedValue({
    id: "a",
    title: "a.pdf",
    kind: "resource",
    content: "",
    revision: "1",
  });
  await drop(
    "/a.PDF",
    "/b.mp4",
    "/c.mp3",
    "/Makefile",
    "/notes.md",
    "/page.html",
    "/demo.ts",
    "/demo.ts",
  );
  expect(vi.mocked(previewApi.openDocument).mock.calls).toEqual([
    ["/a.PDF"],
    ["/b.mp4"],
    ["/c.mp3"],
  ]);
  expect(queuePreviewDocument).toHaveBeenCalledTimes(3);
  expect(
    host.querySelectorAll('[aria-pressed][title="/demo.ts"]'),
  ).toHaveLength(1);
  expect(invoke).toHaveBeenCalledWith("read_dropped_file", {
    path: "/demo.ts",
  });
  const editor = codeEditor(host);
  expect(editor.state.readOnly).toBe(false);
  await act(async () =>
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: "changed" },
    }),
  );
  await act(async () =>
    host
      .querySelector<HTMLButtonElement>('[aria-label="common.save"]')!
      .click(),
  );
  expect(invoke).toHaveBeenCalledWith("write_dropped_file", {
    path: "/demo.ts",
    expectedContent: "original",
    content: "changed",
  });
});

it("loads an image without reading it as text", async () => {
  vi.mocked(invoke).mockResolvedValue(new ArrayBuffer(0));
  await drop("/repo-other/pic.PNG");
  expect(invoke).toHaveBeenCalledWith("read_dropped_image", {
    path: "/repo-other/pic.PNG",
  });
  expect(previewApi.openDocument).not.toHaveBeenCalled();
  expect(host.querySelector(".cm-editor")).toBeNull();
});

it("keeps literal backslashes in Unix checkout file names", async () => {
  await drop("/linked/a\\b.txt");
  expect(host.querySelector("output")?.textContent).toContain(
    JSON.stringify("a\\b.txt"),
  );
});

it("finishes overlapping drops in order even when a preview is slow", async () => {
  let finish!: () => void;
  vi.mocked(previewApi.openDocument).mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        finish = () =>
          resolve({
            id: "slow",
            title: "slow.pdf",
            kind: "resource",
            content: "",
            revision: "1",
          });
      }),
  );
  await drop("/slow.pdf", "/first.ts");
  await drop("/second.ts");
  await act(async () => finish());
  expect(
    host.querySelector('[title="/second.ts"]')?.getAttribute("aria-pressed"),
  ).toBe("true");
  expect(host.querySelector('[title="/first.ts"]')).not.toBeNull();
});

it("normalizes Windows checkout separators", async () => {
  await drop("C:\\repo\\src\\app.ts");
  expect(host.querySelector("output")?.textContent).toContain(
    '"path":"src/app.ts","shown":true',
  );
});
