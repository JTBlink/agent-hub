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
const marks = ["\u0305", "\u030d", "\u030e", "\u0310", "\u0312", "\u033d"];
const cells = (color: string, columns: number, rows: number) =>
  Array.from(
    { length: rows },
    (_, row) =>
      `\x1b[${color}m\u{10EEEE}${marks[row]}${"\u{10EEEE}".repeat(columns - 1)}\x1b[39m`,
  ).join("\r\n");

const png = quadrants(240, 120).canvas.toDataURL().split(",")[1];
const half = png.length - (png.length % 8) - 400;
const raw = quadrants(40, 40);
const pixels = base64(raw.context.getImageData(0, 0, 40, 40).data);
const output =
  "$ chunked PNG, truecolor id\r\n" +
  `\x1b_Ga=T,U=1,q=2,f=100,i=70000,c=24,r=6,m=1;${png.slice(0, half)}\x1b\\` +
  `\x1b_Gm=0;${png.slice(half)}\x1b\\` +
  cells("38;2;1;17;112", 24, 6) +
  "\r\n$ raw RGBA, palette id\r\n" +
  `\x1b_Ga=T,U=1,q=2,f=32,s=40,v=40,i=9,c=8,r=4;${pixels}\x1b\\` +
  cells("38;5;9", 8, 4) +
  "\r\n$ unknown image keeps placeholders\r\n" +
  cells("38;5;200", 4, 1) +
  "\r\n";
// Background tabs get no animation frames, so re-place both images to draw without waiting for xterm to paint.
const again =
  "\x1b_Ga=p,U=1,q=2,i=70000,c=24,r=6\x1b\\\x1b_Ga=p,U=1,q=2,i=9,c=8,r=4\x1b\\";
graphics.write(new TextEncoder().encode(output + again), () =>
  Object.assign(window, { terminalGraphicsReady: true, replies, graphics }),
);
