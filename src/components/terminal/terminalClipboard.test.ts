// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Terminal } from "@xterm/xterm";
import {
  bindTerminalPaste,
  bindTerminalSelectionCopy,
  terminalSelectionKeyHandler,
} from "./terminalClipboard";
import { bindTerminalTextInput } from "./terminalKeyboard";

let terminal: Terminal;
let node: HTMLDivElement;
let unbind: () => void;
beforeEach(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }));
  node = document.createElement("div");
  document.body.append(node);
  const { Terminal } = await import("@xterm/xterm");
  terminal = new Terminal();
  terminal.open(node);
  unbind = bindTerminalPaste(node, terminal).dispose;
});
afterEach(() => {
  unbind?.();
  terminal?.dispose();
  node?.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function paste(types: string[], text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: { types, items: [], getData: () => text },
  });
  node.querySelector("textarea")!.dispatchEvent(event);
  return event;
}
it("delivers multiline Unicode text once with normalized newlines and the TUI's paste markers", async () => {
  await new Promise<void>((resolve) => terminal.write("\x1b[?2004h", resolve));
  const data = vi.fn();
  terminal.onData(data);
  expect(paste(["text/plain"], "first\r\n第二行\n🙂").defaultPrevented).toBe(
    true,
  );
  expect(data).toHaveBeenCalledExactlyOnceWith(
    "\x1b[200~first\r第二行\r🙂\x1b[201~",
  );
});
it("sends the image shortcut outside bracketed paste without inserting a text alternative", async () => {
  await new Promise<void>((resolve) => terminal.write("\x1b[?2004h", resolve));
  const data = vi.fn();
  terminal.onData(data);
  paste(["image/png", "text/plain"], "image description");
  expect(data).toHaveBeenCalledExactlyOnceWith("\x16");
});

it("pastes into a shell without adding Enter or bracket markers", () => {
  const data = vi.fn();
  terminal.onData(data);
  paste(["text/plain"], "echo hello");
  expect(data).toHaveBeenCalledExactlyOnceWith("echo hello");
});

it("copies with Ctrl+C, clears with Escape, and copies and follows with Enter", async () => {
  const text = "first line\r\n  第二行";
  await new Promise<void>((resolve) =>
    terminal.write(`${text}\r\n${"output\r\n".repeat(30)}`, resolve),
  );
  const clipboard = vi.fn().mockResolvedValue(true);
  const follow = vi.spyOn(terminal, "scrollToBottom");
  const keyboard = bindTerminalTextInput(node, terminal);
  const selectionKeys = terminalSelectionKeyHandler(terminal, () =>
    clipboard(terminal.getSelection().replaceAll("\r\n", "\n")),
  );
  terminal.attachCustomKeyEventHandler((event) =>
    keyboard.handle(event, selectionKeys),
  );
  const programInput = vi.fn();
  terminal.onData(programInput);
  const keydown = (key: string, init: KeyboardEventInit = {}) =>
    terminal.textarea!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key,
        cancelable: true,
        ...init,
      }),
    );

  terminal.selectLines(0, 1);
  terminal.textarea!.dispatchEvent(
    new CompositionEvent("compositionstart", { bubbles: true }),
  );
  keydown("Enter", { keyCode: 229, isComposing: true });
  expect(clipboard).not.toHaveBeenCalled();
  expect(terminal.hasSelection()).toBe(true);
  terminal.textarea!.dispatchEvent(
    new CompositionEvent("compositionend", { bubbles: true }),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  keydown("с", { ctrlKey: true, keyCode: 67 });
  expect(clipboard).toHaveBeenCalledExactlyOnceWith("first line\n  第二行");
  expect(terminal.hasSelection()).toBe(true);

  keydown("Escape", { keyCode: 27 });
  expect(terminal.hasSelection()).toBe(false);
  expect(clipboard).toHaveBeenCalledOnce();
  expect(follow).not.toHaveBeenCalled();

  terminal.selectLines(0, 1);
  clipboard.mockResolvedValueOnce(false);
  keydown("Enter", { keyCode: 13 });
  await Promise.resolve();
  expect(terminal.hasSelection()).toBe(true);
  expect(follow).not.toHaveBeenCalled();

  keydown("Enter", { keyCode: 13 });
  await Promise.resolve();
  keydown("Enter", { keyCode: 13, repeat: true });
  expect(clipboard).toHaveBeenCalledTimes(3);
  expect(clipboard).toHaveBeenLastCalledWith("first line\n  第二行");
  expect(terminal.hasSelection()).toBe(false);
  expect(follow).toHaveBeenCalledOnce();
  expect(programInput).not.toHaveBeenCalled();

  keydown("Enter", { keyCode: 13 });
  keydown("Escape", { keyCode: 27 });
  keydown("c", { ctrlKey: true, keyCode: 67 });
  expect(programInput.mock.calls).toEqual([["\r"], ["\x1b"], ["\x03"]]);
  expect(clipboard).toHaveBeenCalledTimes(3);
});

it("copies completed selections once, skips intermediate drag ranges and cleans up subscriptions", async () => {
  await new Promise<void>((resolve) =>
    terminal.write("first second third", resolve),
  );
  const copy = vi.fn();
  const cleanup = bindTerminalSelectionCopy(node, terminal, copy);
  try {
    node.dispatchEvent(
      new MouseEvent("mousedown", { button: 0, bubbles: true }),
    );
    terminal.select(0, 0, 5);
    await Promise.resolve();
    terminal.select(0, 0, 12);
    await Promise.resolve();
    expect(copy).not.toHaveBeenCalled();
    document.dispatchEvent(new MouseEvent("mouseup", { button: 0 }));
    await Promise.resolve();
    expect(copy).toHaveBeenCalledOnce();
    expect(terminal.getSelection()).toBe("first second");
    terminal.clearSelection();
    await Promise.resolve();
    expect(copy).toHaveBeenCalledOnce();
    terminal.select(0, 0, 5);
    await Promise.resolve();
    expect(copy).toHaveBeenCalledTimes(2);
  } finally {
    cleanup();
  }
  terminal.select(6, 0, 6);
  await Promise.resolve();
  expect(copy).toHaveBeenCalledTimes(2);
});

it("copies a completed drag even when the same text was selected before", async () => {
  await new Promise<void>((resolve) => terminal.write("same same", resolve));
  let clipboard = "";
  const cleanup = bindTerminalSelectionCopy(node, terminal, () => {
    clipboard = terminal.getSelection();
  });
  try {
    for (const column of [0, 5]) {
      clipboard = "text copied elsewhere";
      node.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      terminal.select(column, 0, 4);
      await Promise.resolve();
      expect(clipboard).toBe("text copied elsewhere");
      node.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      await Promise.resolve();
      expect(terminal.getSelection()).toBe("same");
      expect(clipboard).toBe("same");
    }
  } finally {
    cleanup();
  }
});

it("keeps the clipboard intact when a drag only selects empty lines", async () => {
  const copy = vi.fn();
  const cleanup = bindTerminalSelectionCopy(node, terminal, copy);
  try {
    node.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    terminal.selectLines(0, 1);
    node.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
    await Promise.resolve();

    expect(terminal.getSelection()).toMatch(/^\r?\n$/);
    expect(copy).not.toHaveBeenCalled();
  } finally {
    cleanup();
  }
});
