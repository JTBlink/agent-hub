import React from "react";
import { HerdrSessionPicker } from "../../src/features/herdr/components/HerdrSessionPicker";
import { createRoot } from "react-dom/client";
import { Terminal } from "@xterm/xterm";
import "../../src/i18n";
import "../../src/index.css";
import { remeasureTerminalFont } from "../../src/components/terminal/terminalFonts";
import type { Channel } from "@tauri-apps/api/core";
import type { TerminalEvent } from "../../src/lib/terminalApi";

// Real emulators/renderers and product panes; IPC never starts a real process.
// Keep the render loop running when automation opens this fixture in a background tab.
window.requestAnimationFrame = (callback) =>
  window.setTimeout(() => callback(performance.now()), 16);
window.cancelAnimationFrame = (id) => window.clearTimeout(id);
let created = 0;
let closed = 0;
let writeDelay = 0;
let written = "";
let writeCalls = 0;
const outputChannels: Channel<TerminalEvent>[] = [];
const graphicsReplies: string[] = [];
let parsedOutput = 0;
Object.assign(window, {
  __TAURI_INTERNALS__: {
    transformCallback: () => 1,
    invoke: async (command: string, args: Record<string, unknown>) => {
      if (command === "terminal_create") {
        outputChannels.push(args.events as Channel<TerminalEvent>);
        return { id: `preview-${++created}`, cwd: "<workspace>" };
      }
      if (command === "terminal_close") closed++;
      if (command === "terminal_ack" && args.id === "preview-1")
        parsedOutput = Number(args.seq);
      if (command === "terminal_write" && typeof args.data === "string") {
        if (args.data.startsWith("\x1b_G")) {
          graphicsReplies.push(args.data);
          return;
        }
        writeCalls++;
        await new Promise((resolve) => setTimeout(resolve, writeDelay));
        await write(terminals[0], args.data);
        written += args.data;
      }
    },
  },
});
const terminals: Terminal[] = [];
const open = Terminal.prototype.open;
Terminal.prototype.open = function (parent) {
  terminals.push(this);
  open.call(this, parent);
  this.options.cursorBlink = false;
};
const { TerminalPane } =
  await import("../../src/components/terminal/TerminalPane");
const root = createRoot(document.getElementById("root")!);
const pause = () => new Promise((resolve) => setTimeout(resolve, 100));
const render = (second: boolean, visible = true) => {
  root.render(
    <div
      style={{ display: visible ? "flex" : "none", height: 480, width: 1000 }}
    >
      {[0, ...(second ? [1] : [])].map((index) => (
        <TerminalPane
          key={index}
          projectId={`demo-${index}`}
          active={visible && index === 0}
          visible={visible}
          onReady={() => {}}
        />
      ))}
    </div>,
  );
};
async function captureTerminal(terminal: Terminal): Promise<HTMLCanvasElement> {
  return new Promise((resolve) => {
    const subscription = terminal.onRender(() => {
      subscription.dispose();
      const source = Array.from(
        terminal.element!.querySelectorAll("canvas"),
      ).find((canvas) => canvas.getContext("webgl2"))!;
      const canvas = document.createElement("canvas");
      canvas.width = source.width;
      canvas.height = source.height;
      canvas.getContext("2d")!.drawImage(source, 0, 0);
      resolve(canvas);
    });
    terminal.refresh(0, terminal.rows - 1);
  });
}

const boxTopRow = 1;
const boxLines = ["┌──────────┐", "│          │", "└──────────┘"];
const graphTopRow = boxTopRow + boxLines.length;
const graphLines = [
  "\uf5d6\uf5d0\uf5d7",
  "\uf5d1 \uf5fb",
  "\uf5d8\uf5d0\uf5d9",
];
const highlight = (lines: string[]) =>
  `\x1b[38;2;255;0;255m${lines.join("\r\n")}\x1b[0m`;
const fixtureBorders = highlight([...boxLines, ...graphLines]);

function measureStrokes(
  terminal: Terminal,
  canvas: HTMLCanvasElement,
  firstRow: number,
  lines: string[],
) {
  const cellWidth = canvas.width / terminal.cols;
  const cellHeight = canvas.height / terminal.rows;
  const width = Math.ceil(lines[0].length * cellWidth);
  const top = Math.floor(firstRow * cellHeight);
  const height = Math.ceil((firstRow + lines.length) * cellHeight) - top;
  const { data } = canvas.getContext("2d")!.getImageData(0, top, width, height);
  const ink = (x: number, y: number) => {
    const offset = (y * width + x) * 4;
    const green = data[offset + 1];
    return data[offset] - green > 45 && data[offset + 2] - green > 45;
  };
  return { ink, cellWidth, cellHeight, width, height };
}

function findStroke(start: number, end: number, pixel: (n: number) => boolean) {
  for (let point = Math.floor(start); point < Math.ceil(end); point++) {
    if (pixel(point)) return point;
  }
  return undefined;
}

function hasContinuousBox(terminal: Terminal, canvas: HTMLCanvasElement) {
  const { ink, cellWidth, cellHeight, width, height } = measureStrokes(
    terminal,
    canvas,
    boxTopRow,
    boxLines,
  );
  // Locate the magenta strokes at their midpoints, then sample each edge
  // through its intersections with the adjoining edges.
  const horizontalMidpoint = Math.floor(width / 2);
  const verticalMidpoint = Math.floor(height / 2);
  const left = findStroke(0, Math.ceil(cellWidth), (x) =>
    ink(x, verticalMidpoint),
  );
  const right = findStroke(width - Math.ceil(cellWidth), width, (x) =>
    ink(x, verticalMidpoint),
  );
  const topEdge = findStroke(0, Math.ceil(cellHeight), (y) =>
    ink(horizontalMidpoint, y),
  );
  const bottom = findStroke(height - Math.ceil(cellHeight), height, (y) =>
    ink(horizontalMidpoint, y),
  );
  if (
    left === undefined ||
    right === undefined ||
    topEdge === undefined ||
    bottom === undefined
  )
    return false;

  return (
    [topEdge, bottom].every(
      (y) => findStroke(left, right + 1, (x) => !ink(x, y)) === undefined,
    ) &&
    [left, right].every(
      (x) => findStroke(topEdge, bottom + 1, (y) => !ink(x, y)) === undefined,
    )
  );
}

function hasConnectedInk(
  width: number,
  height: number,
  ink: (x: number, y: number) => boolean,
) {
  const unvisited = new Set<number>();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (ink(x, y)) unvisited.add(y * width + x);
    }
  }
  const first = unvisited.values().next().value;
  if (first === undefined) return false;
  unvisited.delete(first);
  const queue = [first];
  for (const point of queue) {
    const x = point % width;
    const y = Math.floor(point / width);
    for (let row = y - 1; row <= y + 1; row++) {
      // Include diagonals because curved strokes cross anti-aliased corners.
      for (
        let col = Math.max(0, x - 1);
        col <= Math.min(width - 1, x + 1);
        col++
      ) {
        const neighbor = row * width + col;
        if (unvisited.delete(neighbor)) queue.push(neighbor);
      }
    }
  }
  return unvisited.size === 0;
}

function branchGraphJoinsAcrossCells(
  terminal: Terminal,
  canvas: HTMLCanvasElement,
) {
  const { ink, cellWidth, cellHeight } = measureStrokes(
    terminal,
    canvas,
    graphTopRow,
    graphLines,
  );
  const joins = [1, 2].every((boundary) => {
    const x = Math.round(boundary * cellWidth);
    const y = Math.round(boundary * cellHeight);
    return [0, 2].every(
      (index) =>
        findStroke(
          index * cellHeight,
          (index + 1) * cellHeight,
          (row) => ink(x - 1, row) && ink(x, row),
        ) !== undefined &&
        findStroke(
          index * cellWidth,
          (index + 1) * cellWidth,
          (col) => ink(col, y - 1) && ink(col, y),
        ) !== undefined,
    );
  });
  return (
    joins &&
    graphLines.every((line, row) =>
      [...line].every((glyph, column) => {
        if (glyph === " ") return true;
        const left = Math.round(column * cellWidth);
        const top = Math.round(row * cellHeight);
        return hasConnectedInk(
          Math.round((column + 1) * cellWidth) - left,
          Math.round((row + 1) * cellHeight) - top,
          (x, y) => ink(left + x, top + y),
        );
      }),
    )
  );
}
const write = (terminal: Terminal, data: string) =>
  new Promise<void>((resolve) => terminal.write(data, resolve));

async function rendersComposerImages(terminal: Terminal) {
  const channel = outputChannels[0];
  let seq = 0;
  const feed = async (...chunks: string[]) => {
    for (const chunk of chunks) {
      channel.onmessage({ kind: "output", seq: ++seq, data: btoa(chunk) });
    }
    for (let attempt = 0; parsedOutput < seq && attempt < 8; attempt++)
      await pause();
    if (parsedOutput < seq)
      throw new Error(
        `Terminal parsed ${parsedOutput} of ${seq} graphics chunks`,
      );
  };
  const png =
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==";
  const image = () =>
    terminal.element!.querySelector<HTMLImageElement>(".xterm-screen img");
  await feed(
    "\x1b",
    "_Gi=31,s=1,v=1,a=q,t=d,f=24;AAAA\x1b\\\x1b[4;3H",
    `\x1b_Ga=T,t=d,f=100,c=6,r=3,q=2,i=7,m=1,C=1;${png.slice(0, 40)}\x1b\\`,
    `\x1b_Gm=0,q=2;${png.slice(40)}\x1b\\\x1b[8;3H[Image #1]`,
  );
  const rendered = image();
  if (!rendered)
    throw new Error(
      `No inline image. Replies: ${JSON.stringify(graphicsReplies)}. Grid: ${terminal.buffer.active.getLine(7)?.translateToString(true)}`,
    );
  for (let attempt = 0; !rendered.complete && attempt < 8; attempt++)
    await pause();
  const screen = terminal
    .element!.querySelector(".xterm-screen")!
    .getBoundingClientRect();
  const tile = rendered.getBoundingClientRect();
  const cw = screen.width / terminal.cols;
  const ch = screen.height / terminal.rows;
  const inline =
    Math.abs(tile.left - screen.left - 2 * cw) < 1 &&
    Math.abs(tile.top - screen.top - 3 * ch) < 1 &&
    Math.abs(tile.width - 6 * cw) < 1 &&
    Math.abs(tile.height - 3 * ch) < 1;
  await feed(
    "\x1b_Ga=d,d=i,i=7,q=2;\x1b\\\x1b[5;4H\x1b_Ga=p,i=7,c=6,r=3,C=1,q=2;\x1b\\",
  );
  const moved = image();
  const relocated =
    moved !== rendered &&
    moved &&
    Math.abs(moved.getBoundingClientRect().left - screen.left - 3 * cw) < 1;
  await feed("\x1b_Ga=d,d=I,i=7,q=2;\x1b\\");
  while (!graphicsReplies.length) await pause();
  return {
    inline: inline && rendered.naturalWidth === 1,
    relocated: !!relocated,
    deleted: !image(),
    probe: graphicsReplies.includes("\x1b_Gi=31;OK\x1b\\"),
  };
}

// Compare real pixels to an independent font face: matching a CSS weight alone
// would also pass if a missing Medium file silently fell back to Regular.
async function usesMediumText(terminal: Terminal): Promise<boolean> {
  const canvas = document.createElement("canvas");
  canvas.width = 480;
  canvas.height = 48;
  const context = canvas.getContext("2d")!;
  const pixels = (font: string) => {
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.font = font;
    context.fillText("Il1 O0 {} [] != -> git status", 0, 32);
    return canvas.toDataURL();
  };
  const stack = terminal.options.fontFamily;
  const regularStack = getComputedStyle(
    document.documentElement,
  ).getPropertyValue("--font-family-code");
  for (const italic of [false, true]) {
    const reference = new FontFace(
      "MediumReference",
      `url("/fonts/JetBrainsMono-Medium${italic ? "Italic" : ""}.woff2")`,
      { weight: "500", style: italic ? "italic" : "normal" },
    );
    document.fonts.add(await reference.load());
    try {
      const style = italic ? "italic " : "";
      await document.fonts.load(`${style}400 24px ${stack}`, "M");
      const actual = pixels(
        `${style}${terminal.options.fontWeight} 24px ${stack}`,
      );
      if (
        actual !== pixels(`${style}500 24px MediumReference`) ||
        actual === pixels(`${style}400 24px ${regularStack}`)
      )
        return false;
    } finally {
      document.fonts.delete(reference);
    }
  }
  return true;
}
// Independent source ratios catch non-uniform scaling even when a generated
// reference and the product happen to share the same distorted font bytes.
const iconAspectMeasurements: {
  style: string;
  glyph: string;
  width: number;
  height: number;
  expected: number;
}[] = [];
function iconAspectsCorrect(stack: string): boolean {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const context = canvas.getContext("2d")!;
  return ["500", "700", "italic 500", "italic 700"].every((style) =>
    [
      ["\uf002", 1],
      ["\uf013", 1938 / 2048],
      ["\uf07b", 2048 / 1792],
      ["\ue73e", 2048 / 1296],
    ].every(([glyph, ratio]) => {
      context.clearRect(0, 0, 128, 128);
      context.font = `${style} 48px ${stack}`;
      context.fillText(String(glyph), 10, 96);
      const data = context.getImageData(0, 0, 128, 128).data;
      let left = 128,
        right = -1,
        top = 128,
        bottom = -1;
      for (let y = 0; y < 128; y++)
        for (let x = 0; x < 128; x++) {
          if (data[(y * 128 + x) * 4 + 3] > 64) {
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }
        }
      iconAspectMeasurements.push({
        style,
        glyph: String(glyph),
        width: right - left + 1,
        height: bottom - top + 1,
        expected: Number(ratio),
      });
      return (
        right >= left &&
        Math.abs((right - left + 1) / (bottom - top + 1) - Number(ratio)) < 0.13
      );
    }),
  );
}

// A font arriving after open() must replace the cached fallback cell width.
async function coldFontsRecover(): Promise<boolean> {
  const host = document.createElement("div");
  document.body.append(host);
  const probe = new Terminal({
    fontFamily: '"LateTerminalReference", serif',
    fontSize: 15,
    cols: 20,
    rows: 2,
  });
  open.call(probe, host);
  const width = () =>
    parseFloat(
      probe.element!.querySelector<HTMLElement>(".xterm-screen")!.style.width,
    ) / probe.cols;
  const before = width();
  const face = new FontFace(
    "LateTerminalReference",
    `url("${new URL("../../src/fonts/terminal-icons/assets/AgentHubTerminal-Medium.woff2", import.meta.url).href}")`,
  );
  document.fonts.add(await face.load());
  try {
    const stillCached = width();
    remeasureTerminalFont(probe);
    return (
      Math.abs(before - 9) > 1 &&
      stillCached === before &&
      Math.abs(width() - 9) < 1
    );
  } finally {
    probe.dispose();
    host.remove();
    document.fonts.delete(face);
  }
}

Object.assign(window, {
  runTerminalInputRegression: async () => {
    render(false);
    while (created < 1) await pause();
    const terminal = terminals[0];
    const textarea = terminal.textarea!;
    writeDelay = 25;
    let generated = "";
    const generatedInput = terminal.onData((data) => {
      generated += data;
    });
    const started = performance.now();
    const key = (
      key: string,
      code = "",
      shiftKey = false,
      keyCode = key.toUpperCase().charCodeAt(0),
    ) => {
      const event = new KeyboardEvent("keydown", {
        key,
        code,
        shiftKey,
        keyCode,
        bubbles: true,
        cancelable: true,
      });
      textarea.dispatchEvent(event);
      if (!event.defaultPrevented) {
        textarea.dispatchEvent(
          keyCode === 0 || keyCode === 229
            ? new InputEvent("input", {
                inputType: "insertText",
                data: key,
                bubbles: true,
                composed: true,
              })
            : new KeyboardEvent("keypress", {
                key,
                keyCode,
                charCode: key.charCodeAt(0),
                bubbles: true,
                cancelable: true,
              }),
        );
      }
      textarea.dispatchEvent(new KeyboardEvent("keyup", { key, keyCode }));
    };
    const command = "git branch ".repeat(8);
    for (const character of command) key(character);
    key("a", "KeyA", false, 0);
    key("b", "KeyB", false, 229);
    // Some IMEs emit native input even after xterm handled keypress.
    key("-", "Minus", false, 189);
    textarea.dispatchEvent(
      new InputEvent("input", {
        inputType: "insertText",
        data: "-",
        bubbles: true,
        composed: true,
      }),
    );
    key("A", "KeyA", true);
    key("Process", "KeyB", true, 229);
    key("Process", "Digit1", true, 229);
    key("Process", "Slash", true, 229);
    for (const text of ["cl", "ear", "中文", "输入"]) {
      const first = new KeyboardEvent("keydown", {
        key: "n",
        code: "KeyN",
        keyCode: 78,
        bubbles: true,
        cancelable: true,
      });
      textarea.dispatchEvent(first);
      if (first.defaultPrevented)
        throw new Error("Initial letter blocked native IME startup");
      textarea.dispatchEvent(
        new CompositionEvent("compositionstart", { bubbles: true }),
      );
      textarea.dispatchEvent(
        new CompositionEvent("compositionupdate", {
          data: text,
          bubbles: true,
        }),
      );
      textarea.value = text;
      textarea.dispatchEvent(
        new CompositionEvent("compositionend", { data: text, bubbles: true }),
      );
      for (const inputType of ["insertCompositionText", "insertText"]) {
        textarea.value = text;
        textarea.dispatchEvent(
          new InputEvent("input", {
            inputType,
            data: text,
            bubbles: true,
            composed: true,
          }),
        );
      }
    }
    for (const [key, keyCode] of [
      ["Tab", 9],
      ["Enter", 13],
      ["ArrowLeft", 37],
    ] as const) {
      for (const type of ["keydown", "keyup"]) {
        textarea.dispatchEvent(
          new KeyboardEvent(type, {
            key,
            keyCode,
            shiftKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      }
    }
    // Let xterm flush its composition timers before checking for duplicates.
    await pause();
    const expected = command + "ab-AB!?clear中文输入\x1b[Z\r\x1b[1;2D";
    generatedInput.dispose();
    while (
      written.length < expected.length &&
      performance.now() - started < 15000
    )
      await pause();
    return {
      complete: generated === expected && written === expected,
      received: generated,
      displayed: terminal.buffer.active
        .getLine(0)!
        .translateToString(true)
        .startsWith("git branch git branch"),
      characters: expected.length,
      writeCalls,
      elapsed: Math.round(performance.now() - started),
      created,
      closed,
    };
  },
  runTerminalRenderingRegression: async () => {
    document.documentElement.dataset.stage = "initial";
    render(false);
    while (created < 1) await pause();
    // Every icon must be supplied by the explicit bundled symbol family, including
    // supplementary-plane symbols and all ANSI styles, without OS fallback.
    const icons = [
      "\ue60b",
      "\uf07b",
      "\uf002", // Sidebar search
      "\uf126", // Sidebar source control
      "\uf06e", // Sidebar review
      "\uf013", // Sidebar settings
      "\uf07c",
      "\uf48a",
      "\uea7f",
      "\uea80",
      "\ueb37",
      "\ueac5",
      "\uf5d0", // Git graph line
      "\uf5dc", // Git graph junction
      "\uf5ef", // Git graph commit
      "\uf60d", // Git graph four-way commit
      "\udb80\udc01",
    ];
    const iconsReady = (
      await Promise.all(
        ["", "500 ", "bold ", "italic ", "italic 500 ", "bold italic "].flatMap(
          (style) =>
            icons.map(async (icon) => {
              const faces = await document.fonts.load(
                `${style}14px "AgentHub Terminal"`,
                icon,
              );
              return faces.some(
                (face) =>
                  face.family === "AgentHub Terminal" &&
                  face.status === "loaded",
              );
            }),
        ),
      )
    ).every(Boolean);
    const canvas = document.createElement("canvas");
    canvas.width = 64;
    canvas.height = 64;
    const context = canvas.getContext("2d")!;
    const pixels = (font: string, glyph: string) => {
      context.clearRect(0, 0, 64, 64);
      context.font = font;
      context.fillText(glyph, 8, 40);
      return canvas.toDataURL();
    };
    const stack = terminals[0].options.fontFamily;
    const iconPixelsCorrect = (
      await Promise.all(
        ["", "500 ", "bold ", "italic ", "italic 500 ", "bold italic "].map(
          async (style, index) => {
            const family = `IconReference${index}`;
            const face = new FontFace(
              family,
              `url("${new URL(`../../src/fonts/terminal-icons/assets/AgentHubTerminal-${style.includes("bold") ? "Bold" : "Medium"}${style.includes("italic") ? "Italic" : ""}.woff2`, import.meta.url).href}")`,
              {
                style: style.includes("italic") ? "italic" : "normal",
                weight: style.includes("bold")
                  ? "700"
                  : style.includes("500")
                    ? "500"
                    : "400",
              },
            );
            document.fonts.add(await face.load());
            try {
              return icons.every(
                (icon) =>
                  pixels(`${style}24px ${stack}`, icon) ===
                    pixels(`${style}24px ${family}`, icon) &&
                  pixels(`${style}24px ${family}`, icon) !==
                    pixels(`${style}24px ${family}`, "\udbff\udffd"),
              );
            } finally {
              document.fonts.delete(face);
            }
          },
        ),
      )
    ).every(Boolean);
    const first = terminals[0];
    const mediumTextReady = await usesMediumText(first);
    await write(
      first,
      `\x1b[?25l\x1b[31mABCDEFGHIJKLMNOPQRSTUVWXYZ\x1b[0m\r\n${fixtureBorders}\r\n╭── pane ──╮\r\n│ stable   │\r\n╰──────────╯\r\n JSON    folder    markdown\r\n new file    new folder    refresh    collapse\r\n files    search    Git    review    settings\r\n\x1b[1m \x1b[0m  \x1b[3m \x1b[0m  \x1b[1;3m \x1b[0m`,
    );
    // Reserve both pane widths from the start, so only cache changes are tested.
    first.element!.parentElement!.parentElement!.style.width = "500px";
    first.element!.parentElement!.parentElement!.style.flex = "none";
    await pause();
    const before = (await captureTerminal(first)).toDataURL();
    document.documentElement.dataset.stage = "second";
    render(true);
    while (created < 2) await pause();
    await write(
      terminals[1],
      `\x1b[?25l\x1b[32mZYXWVUTSRQPONMLKJIHGFEDCBA\x1b[0m\r\n${fixtureBorders}`,
    );
    await captureTerminal(terminals[1]);
    const cacheStable = before === (await captureTerminal(first)).toDataURL();
    let splitBordersContinuous = true;
    let branchGraphConnected = true;
    let gridFits = true;
    let noOuterInsets = true;
    let textGridCorrect = true;
    const gridMeasurements: unknown[] = [];
    for (const scale of [1, 1.2]) {
      document.documentElement.style.zoom = String(scale);
      document.documentElement.style.setProperty("--app-scale", String(scale));
      await pause();
      for (const terminal of terminals) {
        const canvas = await captureTerminal(terminal);
        splitBordersContinuous =
          hasContinuousBox(terminal, canvas) && splitBordersContinuous;
        branchGraphConnected =
          branchGraphJoinsAcrossCells(terminal, canvas) && branchGraphConnected;
        const screen = terminal
          .element!.querySelector(".xterm-screen")!
          .getBoundingClientRect();
        const container =
          terminal.element!.parentElement!.getBoundingClientRect();
        // JetBrains Mono advances exactly 600 / 1000 em. Test the actual
        // terminal cell width, not just whether an incorrectly spaced grid fits.
        textGridCorrect &&=
          Math.abs(
            screen.width / terminal.cols - terminal.options.fontSize! * 0.6,
          ) < 1;
        noOuterInsets &&=
          Math.abs(screen.left - container.left) < 1 &&
          Math.abs(screen.top - container.top) < 1;
        gridMeasurements.push({
          scale,
          rows: terminal.rows,
          cols: terminal.cols,
          screen: {
            right: screen.right,
            bottom: screen.bottom,
            height: screen.height,
          },
          container: { right: container.right, bottom: container.bottom },
        });
        gridFits &&=
          screen.bottom <= container.bottom + 1 &&
          container.bottom - screen.bottom <
            screen.height / terminal.rows + 1 &&
          screen.right <= container.right - 11;
      }
    }
    let gutterMatchesBackground = true;
    for (const dark of [false, true]) {
      document.documentElement.classList.toggle("dark", dark);
      await pause();
      for (const terminal of terminals) {
        // TUIs may change their default background through OSC 11.
        terminal.options.theme = {
          ...terminal.options.theme,
          background: "#000000",
        };
        const container = terminal.element!.parentElement!;
        const gutter = terminal.element!.querySelector(
          ".xterm-scrollable-element",
        )!;
        gutterMatchesBackground &&=
          getComputedStyle(gutter).backgroundColor ===
          getComputedStyle(container).backgroundColor;
      }
    }
    const pickerHost = document.createElement("div");
    pickerHost.className = "flex w-64 items-center";
    document.body.append(pickerHost);
    const picker = createRoot(pickerHost);
    picker.render(
      <HerdrSessionPicker
        session="default"
        inventory={{
          installed: true,
          sessions: [{ name: "default", default: true, running: true }],
        }}
        disabled={false}
        onChange={() => {}}
        onRefresh={() => {}}
      />,
    );
    await pause();
    pickerHost.querySelector<HTMLButtonElement>('[role="combobox"]')!.click();
    await pause();
    const menu = document.querySelector<HTMLElement>('[role="listbox"]')!;
    const sessionMenuFits = menu.scrollHeight === menu.clientHeight;
    picker.unmount();
    pickerHost.remove();
    const result = {
      composerImages: await rendersComposerImages(first),
      mediumTextReady,
      sessionMenuFits,
      noOuterInsets,
      gutterMatchesBackground,
      gridFits,
      gridMeasurements,
      textGridCorrect,
      coldFontsRecovered: await coldFontsRecover(),
      cacheStable,
      splitBordersContinuous,
      branchGraphConnected,
      iconsReady,
      iconPixelsCorrect,
      iconAspectsCorrect: iconAspectsCorrect(first.options.fontFamily!),
      iconAspectMeasurements,
      created,
      closed,
      webglPanes: Array.from(document.querySelectorAll(".xterm canvas")).filter(
        (canvas) =>
          canvas instanceof HTMLCanvasElement && canvas.getContext("webgl2"),
      ).length,
    };
    document.documentElement.dataset.stage = "done";
    return result;
  },
});
