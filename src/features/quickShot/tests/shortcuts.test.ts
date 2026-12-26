import { expect, it } from "vitest";
import { pixelRect } from "../editor/geometry";
import { chord, conflict, defaults } from "../model";
it("records exact platform modifiers without swallowing Option+A or modified variants", () => {
  const a = {
    code: "KeyA",
    ctrlKey: false,
    altKey: true,
    shiftKey: false,
    metaKey: false,
  };
  expect(conflict(chord(a), true, [])).toBe("option");
  expect(chord({ ...a, ctrlKey: true })).not.toBe(defaults(false).capture);
  expect(chord({ ...a, altKey: false, metaKey: true, shiftKey: true })).toBe(
    defaults(true).capture,
  );
  expect(conflict("Meta+K", true, ["Mod+K"])).toBe("reserved");
  expect(conflict("Shift+Meta+4", true, [])).toBe("reserved");
  expect(conflict("Ctrl+Shift+G", true, [])).toBeNull();
  expect(conflict("", true, [])).toBeNull();
});
it("crops backwards drags at native resolution and clips at display edges", () => {
  expect(
    pixelRect({ x: 70, y: 40 }, { x: -10, y: 65 }, 100, 60, 200, 120),
  ).toEqual({ x: 0, y: 80, width: 140, height: 40 });
});
