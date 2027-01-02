import type { Terminal } from "@xterm/xterm";

/** Cell that stands in for one image tile in Kitty's Unicode placeholder mode. */
export const PLACEHOLDER = "\u{10EEEE}";

// Row/column diacritics from the Kitty graphics protocol, in index order.
const DIACRITICS =
  "305 30d 30e 310 312 33d 33e 33f 346 34a 34b 34c 350 351 352 357 35b 363 " +
  "364 365 366 367 368 369 36a 36b 36c 36d 36e 36f 483 484 485 486 487 592 " +
  "593 594 595 597 598 599 59c 59d 59e 59f 5a0 5a1 5a8 5a9 5ab 5ac 5af 5c4 " +
  "610 611 612 613 614 615 616 617 657 658 659 65a 65b 65d 65e 6d6 6d7 6d8 " +
  "6d9 6da 6db 6dc 6df 6e0 6e1 6e2 6e4 6e7 6e8 6eb 6ec 730 732 733 735 736 " +
  "73a 73d 73f 740 741 743 745 747 749 74a 7eb 7ec 7ed 7ee 7ef 7f0 7f1 7f3 " +
  "816 817 818 819 81b 81c 81d 81e 81f 820 821 822 823 825 826 827 829 82a " +
  "82b 82c 82d 951 953 954 f82 f83 f86 f87 135d 135e 135f 17dd 193a 1a17 " +
  "1a75 1a76 1a77 1a78 1a79 1a7a 1a7b 1a7c 1b6b 1b6d 1b6e 1b6f 1b70 1b71 " +
  "1b72 1b73 1cd0 1cd1 1cd2 1cda 1cdb 1ce0 1dc0 1dc1 1dc3 1dc4 1dc5 1dc6 " +
  "1dc7 1dc8 1dc9 1dcb 1dcc 1dd1 1dd2 1dd3 1dd4 1dd5 1dd6 1dd7 1dd8 1dd9 " +
  "1dda 1ddb 1ddc 1ddd 1dde 1ddf 1de0 1de1 1de2 1de3 1de4 1de5 1de6 1dfe " +
  "20d0 20d1 20d4 20d5 20d6 20d7 20db 20dc 20e1 20e7 20e9 20f0 2cef 2cf0 " +
  "2cf1 2de0 2de1 2de2 2de3 2de4 2de5 2de6 2de7 2de8 2de9 2dea 2deb 2dec " +
  "2ded 2dee 2def 2df0 2df1 2df2 2df3 2df4 2df5 2df6 2df7 2df8 2df9 2dfa " +
  "2dfb 2dfc 2dfd 2dfe 2dff a66f a67c a67d a6f0 a6f1 a8e0 a8e1 a8e2 a8e3 " +
  "a8e4 a8e5 a8e6 a8e7 a8e8 a8e9 a8ea a8eb a8ec a8ed a8ee a8ef a8f0 a8f1 " +
  "aab0 aab2 aab3 aab7 aab8 aabe aabf aac1 fe20 fe21 fe22 fe23 fe24 fe25 " +
  "fe26 10a0f 10a38 1d185 1d186 1d187 1d188 1d189 1d1aa 1d1ab 1d1ac 1d1ad " +
  "1d242 1d243 1d244";
const indexes = new Map(
  DIACRITICS.split(" ").map((code, index) => [parseInt(code, 16), index]),
);

export type VirtualImage = {
  url: string;
  width: number;
  height: number;
  columns: number;
  rows: number;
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
    indexes.get(mark.codePointAt(0) ?? 0),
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
  lookup: (id: number) => VirtualImage | undefined,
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
    const width = layer.clientWidth / terminal.cols;
    const height = layer.clientHeight / terminal.rows;
    const ratio = window.devicePixelRatio || 1;
    let used = 0;
    for (const item of runs) {
      const image = lookup(item.id);
      if (!image) continue;
      const boxWidth =
        (image.columns || Math.ceil(image.width / ratio / width)) * width;
      const boxHeight =
        (image.rows || Math.ceil(image.height / ratio / height)) * height;
      const scale = Math.min(boxWidth / image.width, boxHeight / image.height);
      const drawnWidth = image.width * scale;
      const drawnHeight = image.height * scale;
      const tile = (tiles[used++] ??= layer.appendChild(
        document.createElement("div"),
      ));
      tile.className = "terminal-graphics-tile";
      tile.hidden = false;
      Object.assign(tile.style, {
        left: `${item.x * width}px`,
        top: `${item.y * height}px`,
        width: `${item.length * width}px`,
        height: `${height}px`,
        backgroundColor: terminal.options.theme?.background ?? "",
        backgroundImage: `url("${image.url}")`,
        backgroundSize: `${drawnWidth}px ${drawnHeight}px`,
        backgroundPosition: `${(boxWidth - drawnWidth) / 2 - item.column * width}px ${(boxHeight - drawnHeight) / 2 - item.row * height}px`,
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
