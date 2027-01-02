// Feeds a real xterm the Kitty Unicode placeholder sequences a terminal application sends for inline images.
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import "../../src/index.css";
import "../../src/components/terminal/terminal.css";
import { createTerminalGraphics } from "../../src/components/terminal/terminalGraphics";

const root = document.querySelector<HTMLElement>("#root")!;
root.className = "terminal-emulator";
root.style.cssText = "width:720px;height:420px;background:#141e27";
const terminal = new Terminal({
  cols: 80,
  rows: 24,
  theme: { background: "#141e27" },
});
terminal.open(root);
const replies: string[] = [];
const graphics = createTerminalGraphics(terminal, (reply) =>
  replies.push(reply),
);

// Four solid quadrants make a wrong slice or offset visible in a screenshot.
function quadrants(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  ["#e5484d", "#46a758", "#3e63dd", "#f5d90a"].forEach((color, index) => {
    context.fillStyle = color;
    context.fillRect(
      (index % 2) * (width / 2),
      Math.floor(index / 2) * (height / 2),
      width / 2,
      height / 2,
    );
  });
  return { canvas, context };
}
const base64 = (bytes: Uint8ClampedArray) =>
  btoa(Array.from(bytes, (value) => String.fromCharCode(value)).join(""));
// The first forty row/column diacritics; the 35th (U+0487) is one xterm gives a cell of its own.
const marks = Array.from(
  "\u0305\u030d\u030e\u0310\u0312\u033d\u033e\u033f\u0346\u034a\u034b\u034c\u0350\u0351\u0352\u0357\u035b" +
    "\u0363\u0364\u0365\u0366\u0367\u0368\u0369\u036a\u036b\u036c\u036d\u036e\u036f" +
    "\u0483\u0484\u0485\u0486\u0487\u0592\u0593\u0594\u0595\u0597",
);
// Every cell names its row and column, as Claude Code writes them.
const grid = (color: string, columns: number, rows: number) =>
  Array.from(
    { length: rows },
    (_, row) =>
      `\x1b[${color}m${Array.from({ length: columns }, (_, column) => `\u{10EEEE}${marks[row]}${marks[column]}`).join("")}\x1b[39m|`,
  ).join("\r\n");
// Only the first cell of a row is marked; the rest follow it.
const bare = (color: string, columns: number, rows: number) =>
  Array.from(
    { length: rows },
    (_, row) =>
      `\x1b[${color}m\u{10EEEE}${marks[row]}${"\u{10EEEE}".repeat(columns - 1)}\x1b[39m`,
  ).join("\r\n");

const png = quadrants(400, 120).canvas.toDataURL().split(",")[1];
const half = png.length - (png.length % 8) - 400;
const raw = quadrants(40, 40);
const pixels = base64(raw.context.getImageData(0, 0, 40, 40).data);
const wide = "38;2;1;17;112";
const output =
  "$ chunked PNG shown at two sizes\r\n" +
  `\x1b_Ga=T,U=1,q=2,f=100,i=70000,p=1,c=40,r=6,m=1;${png.slice(0, half)}\x1b\\` +
  `\x1b_Gm=0;${png.slice(half)}\x1b\\` +
  grid(wide, 40, 6) +
  "\r\n" +
  `\x1b_Ga=p,U=1,q=2,i=70000,p=2,c=10,r=2\x1b\\` +
  grid(wide, 10, 2) +
  "\r\n$ raw RGBA, palette id\r\n" +
  `\x1b_Ga=T,U=1,q=2,f=32,s=40,v=40,i=9,c=8,r=4;${pixels}\x1b\\` +
  bare("38;5;9", 8, 4) +
  "\r\n$ unknown image keeps placeholders\r\n" +
  bare("38;5;200", 4, 1) +
  "\r\n";
// Background tabs get no animation frames, so place the last image again to draw without waiting for xterm to paint.
const again = "\x1b_Ga=p,U=1,q=2,i=9,c=8,r=4\x1b\\";
graphics.write(new TextEncoder().encode(output + again), () =>
  Object.assign(window, {
    terminalGraphicsReady: true,
    replies,
    graphics,
    terminal,
  }),
);
