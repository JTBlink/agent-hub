// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hasPendingWorktreeDocument } from "../../../hooks/useWorktreeDocument";
import type { GitFile } from "../../../lib/gitApi";
import { modifyWorktreeEntry } from "../../../lib/worktreeApi";
import { GitChanges } from "../GitChanges";
import { GitFileMove } from "../GitFileMove";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("../../../hooks/useWorktreeDocument", () => ({
  hasPendingWorktreeDocument: vi.fn(() => false),
}));
vi.mock("../../../lib/worktreeApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/worktreeApi")>()),
  modifyWorktreeEntry: vi.fn(async () => "destination/notes.md"),
}));

const files: GitFile[] = [
  "src/notes.md",
  "src/nested/keep.md",
  "destination/code.ts",
].map((path) => ({
  path,
  staged: false,
  unstaged: true,
  conflicted: false,
  status: "modified",
}));
let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const onSelect = vi.fn();
const onStage = vi.fn();

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <GitFileMove
        projectId="demo"
        worktreePath="~/projects/demo"
        disabled={false}
        runAction={async (action) => {
          await action();
          return true;
        }}
      >
        <GitChanges
          files={files}
          staged={false}
          busy={false}
          batchLimited={false}
          onSelect={onSelect}
          onStage={onStage}
        />
      </GitFileMove>,
    ),
  );
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function drag(source: HTMLElement, destination: HTMLElement) {
  vi.spyOn(source, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 10, 160, 24),
  );
  vi.spyOn(destination, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 80, 160, 24),
  );
  const send = (target: EventTarget, type: string, y: number) =>
    act(async () =>
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          isPrimary: true,
          pointerType: "mouse",
          pointerId: 1,
          clientX: 20,
          clientY: y,
          button: 0,
        }),
      ),
    );
  await send(source, "pointerdown", 20);
  await send(document, "pointermove", 32);
  await send(document, "pointermove", 90);
  await send(document, "pointerup", 90);
  // The pointer sensor keeps its click suppression through the drag release.
  await act(async () => new Promise((resolve) => setTimeout(resolve, 60)));
}

it.each([
  ['button[title="src/notes.md"]', "src/notes.md"],
  ['summary[title="src"]', "src"],
])(
  "moves the dragged row after confirming its destination",
  async (selector, path) => {
    await drag(
      host.querySelector<HTMLElement>(selector)!,
      host.querySelector<HTMLElement>('summary[title="destination"]')!,
    );
    expect(modifyWorktreeEntry).not.toHaveBeenCalled();
    const dialog = document.querySelector('[role="alertdialog"]')!;
    const confirm = [...dialog.querySelectorAll("button")].find(
      (button) => button.textContent?.trim() === "fileTree.move",
    )!;
    await act(async () => confirm.click());
    expect(modifyWorktreeEntry).toHaveBeenCalledWith(
      "demo",
      "~/projects/demo",
      path,
      {
        kind: "move",
        directory: "destination",
      },
    );
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(onSelect).not.toHaveBeenCalled();
    expect(onStage).not.toHaveBeenCalled();
  },
);

it("ignores a drop onto a descendant folder", async () => {
  await drag(
    host.querySelector<HTMLElement>('summary[title="src"]')!,
    host.querySelector<HTMLElement>('summary[title="src/nested"]')!,
  );
  expect(document.querySelector('[role="alertdialog"]')).toBeNull();
  expect(modifyWorktreeEntry).not.toHaveBeenCalled();
});

it("keeps a folder in place while one of its files has unsaved edits", async () => {
  vi.mocked(hasPendingWorktreeDocument).mockReturnValueOnce(true);
  await drag(
    host.querySelector<HTMLElement>('summary[title="src"]')!,
    host.querySelector<HTMLElement>('summary[title="destination"]')!,
  );
  const dialog = document.querySelector('[role="alertdialog"]')!;
  const confirm = [...dialog.querySelectorAll("button")].find(
    (button) => button.textContent?.trim() === "fileTree.move",
  )!;
  await act(async () => confirm.click());
  expect(hasPendingWorktreeDocument).toHaveBeenCalledWith(
    "demo",
    "~/projects/demo",
    "src",
  );
  expect(dialog.querySelector('[role="alert"]')?.textContent).toBe(
    "fileTree.saveFirst",
  );
  expect(modifyWorktreeEntry).not.toHaveBeenCalled();
});
