import type { Terminal } from "@xterm/xterm";
import { diacriticIndex } from "./terminalGraphicsDiacritics";

/** Cell that stands in for one image tile in Kitty's Unicode placeholder mode. */
export const PLACEHOLDER = "\u{10EEEE}";

export type VirtualImage = {
  url: string;
  width: number;
  height: number;
  /** Rows of the placement this wide, when the application declared one. */
  rows?: number;
};
type Tile = { id: number; row: number; column: number };
type Run = Tile & { x: number; y: number; length: number };

/** Read the image tile a placeholder cell names; omitted diacritics follow the cell on its left. */
export function readPlaceholder(
  chars: string,
  color: number,
  left?: Tile,
): Tile | undefined {
  if (!chars.startsWith(PLACEHOLDER)) return;
  const [row, column, high] = [...chars.slice(PLACEHOLDER.length)].map((mark) =>
    diacriticIndex(mark.codePointAt(0) ?? 0),
  );
  const follows =
    left !== undefined &&
    (left.id & 0xffffff) === color &&
    (row === undefined || row === left.row) &&
    column === undefined;
  if (follows && (high === undefined || high === left.id >>> 24))
    return { id: left.id, row: left.row, column: left.column + 1 };
  return {
    id: (((high ?? 0) << 24) | color) >>> 0,
    row: row ?? 0,
    column: column ?? 0,
  };
}

/** Draw stored images over the placeholder cells currently on screen. */
export function createTerminalPlaceholders(
  terminal: Terminal,
  layer: HTMLElement,
  lookup: (id: number, columns: number) => VirtualImage | undefined,
) {
  const tiles: HTMLElement[] = [];
  const render = () => {
    const buffer = terminal.buffer.active;
    const runs: Run[] = [];
    const cell = buffer.getNullCell();
    for (let y = 0; y < terminal.rows; y++) {
      const line = buffer.getLine(buffer.viewportY + y);
      let left: Tile | undefined;
      let run: Run | undefined;
      for (let x = 0; line && x < terminal.cols; x++) {
        line.getCell(x, cell);
        const tile = readPlaceholder(
          cell.getChars(),
          cell.isFgDefault() ? 0 : cell.getFgColor(),
          left,
        );
        if (
          tile &&
          run &&
          tile.id === run.id &&
          tile.row === run.row &&
          tile.column === run.column + run.length
        )
          run.length++;
        else if (tile) runs.push((run = { ...tile, x, y, length: 1 }));
        else run = undefined;
        left = tile;
      }
    }
    // Lengths stay in cells and percentages, so text zoom cannot shift a tile off its cells.
    const cellRatio =
      layer.clientWidth /
        terminal.cols /
        (layer.clientHeight / terminal.rows) || 0.5;
    let used = 0;
    for (const item of runs) {
      // A row of a placement ends at its last column, which tells placements of one image apart.
      const columns = item.column + item.length;
      const image = lookup(item.id, columns);
      if (!image) continue;
      const shape = (image.height / image.width) * cellRatio;
      const rows = image.rows || columns * shape;
      const drawnColumns = Math.min(columns, rows / shape);
      const drawnRows = drawnColumns * shape;
      const tile = (tiles[used++] ??= layer.appendChild(
        Object.assign(document.createElement("div"), {
          className: "terminal-graphics-tile",
        }),
      ));
      const picture =
        tile.querySelector("img") ??
        tile.appendChild(
          Object.assign(document.createElement("img"), {
            alt: "",
            draggable: false,
          }),
        );
      tile.hidden = false;
      Object.assign(tile.style, {
        left: `${(100 * item.x) / terminal.cols}%`,
        top: `${(100 * item.y) / terminal.rows}%`,
        width: `${(100 * item.length) / terminal.cols}%`,
        height: `${100 / terminal.rows}%`,
        backgroundColor: terminal.options.theme?.background ?? "",
      });
      if (picture.getAttribute("src") !== image.url) picture.src = image.url;
      Object.assign(picture.style, {
        left: `${(100 * ((columns - drawnColumns) / 2 - item.column)) / item.length}%`,
        top: `${100 * ((rows - drawnRows) / 2 - item.row)}%`,
        width: `${(100 * drawnColumns) / item.length}%`,
        height: `${100 * drawnRows}%`,
      });
    }
    for (const tile of tiles.slice(used)) tile.hidden = true;
  };
  const listener = terminal.onRender(render);
  return {
    render,
    dispose() {
      listener.dispose();
      for (const tile of tiles) tile.remove();
    },
  };
}
