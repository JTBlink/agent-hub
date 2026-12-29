// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { FloatingClipboard } from "../FloatingClipboard";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn() }));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.replaceChildren();
});

it("starts collapsed, retains the paste target, docks and dismisses", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(navigator, "platform", "get").mockReturnValue("MacIntel");
  const host = document.createElement("div"),
    input = document.createElement("textarea");
  document.body.append(input, host);
  const root = createRoot(host);
  act(() => root.render(<FloatingClipboard onPasteHistory={vi.fn()} />));
  const toggle = host.querySelector("button")!;
  const dock = toggle.parentElement!;
  expect([...dock.classList]).toEqual(
    expect.arrayContaining(["absolute", "top-0", "left-0", "flex-row"]),
  );
  toggle.setPointerCapture = vi.fn();
  const pointer = (type: string, x: number) =>
    toggle.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: x }));
  expect(host.querySelectorAll("button")).toHaveLength(1);
  expect(dock.classList.contains("opacity-80")).toBe(true);
  vi.spyOn(host, "getBoundingClientRect").mockReturnValue(
    new DOMRect(600, 0, 400, 300),
  );
  input.focus();
  act(() => {
    pointer("pointerdown", 20);
    pointer("pointerup", 900);
  });
  expect(dock.classList.contains("right-0")).toBe(true);
  act(() => {
    pointer("pointerdown", 900);
    pointer("pointerup", 640);
  });
  expect(localStorage.getItem("workbench.clipboard.side")).toBe("left");
  act(() => {
    pointer("pointerdown", 20);
    toggle.click();
  });
  expect(host.querySelectorAll("button")).toHaveLength(4);
  expect(dock.classList.contains("opacity-80")).toBe(false);
  const received = vi.fn((event: Event) => event.preventDefault());
  input.addEventListener("workbench-clipboard", received);
  act(() =>
    host
      .querySelector<HTMLButtonElement>('[aria-label="terminal.paste"]')!
      .click(),
  );
  expect(received).toHaveBeenCalledWith(
    expect.objectContaining({ detail: "paste" }),
  );
  expect(document.activeElement).toBe(input);
  act(() => toggle.click());
  act(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  act(() => toggle.click());
  act(() => {
    input.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true }));
  });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(dock.classList.contains("opacity-80")).toBe(true);
  expect(host.querySelectorAll("button")).toHaveLength(1);
  act(() => root.unmount());
});
