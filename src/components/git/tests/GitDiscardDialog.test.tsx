// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { GitDiscardDialog } from "../GitDiscardDialog";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

it("keeps discard confirmation accessible when the Git editor is hidden behind a terminal", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const onConfirm = vi.fn().mockResolvedValue(undefined);
  const onClose = vi.fn();
  try {
    await act(async () =>
      root.render(
        <div hidden>
          <GitDiscardDialog
            paths={["docs/demo.md"]}
            onClose={onClose}
            onConfirm={onConfirm}
          />
        </div>,
      ),
    );
    const dialog = document.querySelector('[role="alertdialog"]');
    expect(dialog).not.toBeNull();
    expect(dialog!.closest("[hidden]")).toBeNull();
    expect(dialog!.contains(document.activeElement)).toBe(true);
    expect(onConfirm).not.toHaveBeenCalled();
    const confirm = [...dialog!.querySelectorAll("button")].find(
      (button) => button.textContent === "git.discardChanges",
    )!;
    await act(async () => confirm.click());
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
