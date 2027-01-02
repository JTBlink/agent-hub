// @vitest-environment jsdom
import type { Terminal } from "@xterm/xterm";
import { expect, it } from "vitest";
import {
  createTerminalPlaceholders,
  PLACEHOLDER,
  readPlaceholder,
} from "../terminalGraphicsPlaceholders";

const first = "\u0305";
const second = "\u030d";
const third = "\u030e";

it("reads explicit tiles and lets bare placeholders follow the cell on their left", () => {
  const start = readPlaceholder(PLACEHOLDER + second + first, 42);
  expect(start).toEqual({ id: 42, row: 1, column: 0 });
  expect(readPlaceholder(PLACEHOLDER, 42, start)).toEqual({
    id: 42,
    row: 1,
    column: 1,
  });
  expect(readPlaceholder(PLACEHOLDER + second, 42, start)?.column).toBe(1);
  expect(readPlaceholder(PLACEHOLDER, 7, start)).toEqual({
    id: 7,
    row: 0,
    column: 0,
  });
  expect(readPlaceholder(PLACEHOLDER + first + first + third, 1)?.id).toBe(
    0x2000001,
  );
  expect(readPlaceholder("x", 42)).toBeUndefined();
});

it("covers each row of placeholder cells with the matching slice of the image", () => {
  const rows = [
    ["a", PLACEHOLDER + first, PLACEHOLDER, "b"],
    ["", PLACEHOLDER + second, PLACEHOLDER, ""],
  ];
  let column = 0;
  let row = 0;
  const cell = {
    getChars: () => rows[row][column],
    isFgDefault: () => false,
    getFgColor: () => 9,
  };
  let rendered = () => {};
  const terminal = {
    rows: 2,
    cols: 4,
    options: { theme: { background: "#101010" } },
    buffer: {
      active: {
        viewportY: 0,
        getNullCell: () => cell,
        getLine: (y: number) => ({
          getCell: (x: number) => {
            row = y;
            column = x;
            return cell;
          },
        }),
      },
    },
    onRender: (listener: () => void) => {
      rendered = listener;
      return { dispose() {} };
    },
  } as unknown as Terminal;
  const layer = document.createElement("div");
  Object.defineProperties(layer, {
    clientWidth: { value: 40 },
    clientHeight: { value: 40 },
  });
  let stored = true;
  const placeholders = createTerminalPlaceholders(terminal, layer, (id) =>
    stored && id === 9
      ? {
          url: "data:image/png;base64,AA",
          width: 100,
          height: 100,
          columns: 2,
          rows: 2,
        }
      : undefined,
  );
  rendered();
  const tiles = [...layer.children] as HTMLElement[];
  expect(tiles.map((tile) => [tile.style.left, tile.style.top])).toEqual([
    ["10px", "0px"],
    ["10px", "20px"],
  ]);
  expect(tiles[0].style.width).toBe("20px");
  expect(tiles[0].style.backgroundSize).toBe("20px 20px");
  expect(tiles[1].style.backgroundPosition).toBe("0px -10px");

  stored = false;
  placeholders.render();
  expect(tiles.every((tile) => tile.hidden)).toBe(true);
});
