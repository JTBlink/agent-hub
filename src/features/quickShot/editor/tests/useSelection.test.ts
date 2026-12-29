// @vitest-environment jsdom
import { act, createElement, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import type { PointerEvent } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useSelection } from "../useSelection";

afterEach(() => {
  vi.unstubAllGlobals();
});

it("shows when a rectangle can be dragged and releases the cursor on cancellation", () => {
  const frame = document.createElement("canvas");
  frame.width = innerWidth;
  frame.height = innerHeight;
  const crop = { x: 0, y: 0, width: 300, height: 200 };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const root = createRoot(document.createElement("div"));
  let editor!: ReturnType<typeof useSelection>;
  function Harness() {
    const selection = useSelection(frame, crop, vi.fn());
    useLayoutEffect(() => {
      editor = selection;
    });
    return null;
  }
  act(() => root.render(createElement(Harness)));
  const event = (x: number, type = "pointermove") =>
    ({
      clientX: x,
      clientY: x,
      target: frame,
      currentTarget: { setPointerCapture: vi.fn() },
      type,
    }) as unknown as PointerEvent<HTMLDivElement>;
  act(() => editor.select("rect"));
  act(() => editor.down(event(20)));
  act(() => editor.update(event(100)));
  act(() => editor.up(event(100, "pointerup")));
  act(() => editor.hoverMark(event(50)));
  expect(editor.cursor).toBe("grab");
  act(() => editor.down(event(50)));
  expect(editor.dragCursor).toBe("grabbing");
  act(() => editor.up(event(50, "pointerup")));
  expect(editor.cursor).toBe("grab");
  act(() => editor.down(event(50)));
  act(() => editor.up(event(50, "pointercancel")));
  expect(editor.dragCursor).toBeUndefined();
  act(() => editor.hoverMark(event(150)));
  expect(editor.cursor).toBe("crosshair");
  act(() => root.unmount());
});
