// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { bindTerminalTextInput } from "../terminalKeyboard";

it.each([
  "?",
  "？",
  "！",
  "，",
  "。",
  "《",
  "》",
  "：",
  "￥",
  "€",
  "×",
  "—",
  "😀",
  "❤️",
  "👩‍💻",
  "　",
  "Ω",
])("delivers shifted %s once even without native input", (key) => {
  const textarea = document.createElement("textarea");
  const input = vi.fn();
  const keyboard = bindTerminalTextInput(textarea, { input, textarea });
  const event = new KeyboardEvent("keydown", {
    key,
    code: "Unidentified",
    keyCode: 229,
    shiftKey: true,
    cancelable: true,
  });
  keyboard.handle(event);
  expect(input).toHaveBeenCalledWith(key, true);
  expect(event.defaultPrevented).toBe(true);
  const fallback = vi.fn();
  textarea.addEventListener("input", fallback);
  textarea.dispatchEvent(
    new InputEvent("input", { inputType: "insertText", data: key }),
  );
  expect(fallback).not.toHaveBeenCalled();
  expect(input).toHaveBeenCalledTimes(1);
  keyboard.dispose();
});

it("forwards unshifted punctuation from native input", () => {
  const textarea = document.createElement("textarea");
  const input = vi.fn();
  const keyboard = bindTerminalTextInput(textarea, { input, textarea });
  const event = new KeyboardEvent("keydown", { key: "。", cancelable: true });
  expect(keyboard.handle(event)).toBe(false);
  expect(event.defaultPrevented).toBe(false);
  textarea.dispatchEvent(
    new InputEvent("input", { inputType: "insertText", data: "。" }),
  );
  expect(input).toHaveBeenCalledWith("。", true);
  keyboard.dispose();
});

it.each(["Unidentified", "Process"])(
  "accepts native text for %s without legacy key codes",
  (key) => {
    const textarea = document.createElement("textarea");
    const input = vi.fn();
    const keyboard = bindTerminalTextInput(textarea, { input, textarea });
    const event = new KeyboardEvent("keydown", { key, cancelable: true });
    expect(keyboard.handle(event)).toBe(false);
    expect(event.defaultPrevented).toBe(false);
    const data = "……——👩‍💻";
    textarea.dispatchEvent(
      new InputEvent("input", { inputType: "insertText", data }),
    );
    expect(input).toHaveBeenCalledWith(data, true);
    expect(input).toHaveBeenCalledTimes(1);
    keyboard.dispose();
  },
);
