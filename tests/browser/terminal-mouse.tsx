import { createRoot } from "react-dom/client";
import { Terminal } from "@xterm/xterm";
import { Toaster } from "sonner";
import { applyTextSize } from "../../src/lib/textScale";
import i18n from "../../src/i18n";
import "../../src/index.css";

// Exercise xterm mouse reporting and selection with synthetic terminal output.
const terminals: Terminal[] = [];
const copied: string[] = [];
const core = new URLSearchParams(location.search).has("core");
let ready = false;
const open = Terminal.prototype.open;
Terminal.prototype.open = function (parent) {
  terminals.push(this);
  open.call(this, parent);
};
Object.assign(window, {
  __TAURI_INTERNALS__: {
    transformCallback: () => 1,
    invoke: async (command: string, args: { text?: string }) => {
      if (command === "terminal_create")
        return {
          id: "mouse-preview",
          cwd: "<workspace>",
          core_terminal: core
            ? { session: "demo", pane_id: "hc:t1", terminal_id: "one" }
            : undefined,
        };
      if (command === "plugin:clipboard-manager|write_text" && args.text)
        copied.push(args.text);
    },
  },
});
const { TerminalPane } =
  await import("../../src/components/terminal/TerminalPane");
const pause = () => new Promise((resolve) => setTimeout(resolve, 100));
const write = (text: string) =>
  new Promise<void>((resolve) => terminals[0].write(text, resolve));

async function checkMultilineSelection() {
  const terminal = terminals[0];
  const screen = terminal.element!.querySelector<HTMLElement>(".xterm-screen")!;
  await write(
    "\x1b[?1000l\x1b[?1006l\x1b[2J\x1b[Hignored first\r\n\r\n  第二行\r\nlast ignored",
  );
  const rect = screen.getBoundingClientRect();
  const point = (column: number, row: number) => ({
    clientX: rect.left + (column * rect.width) / terminal.cols,
    clientY: rect.top + (row * rect.height) / terminal.rows,
    button: 0,
    bubbles: true,
    cancelable: true,
  });
  const first = point(8.25, 0.5);
  const last = point(4.25, 3.5);
  const multiline = "first\n\n  第二行\nlast";
  const results = [];
  for (const [start, end, mouseTracking, expected] of [
    [first, last, false, multiline],
    [last, first, false, multiline],
    [first, last, true, multiline],
    [first, point(9.25, 0.5), true, "f"],
  ] as const) {
    if (mouseTracking) await write("\x1b[?1000h\x1b[?1006h");
    const onMac = navigator.platform.startsWith("Mac");
    const modifiers = {
      altKey: mouseTracking && onMac,
      shiftKey: mouseTracking && !onMac,
    };
    const terminalInput: string[] = [];
    const input = terminal.onData((data) => terminalInput.push(data));
    const writes = copied.length;
    screen.dispatchEvent(
      new MouseEvent("mousedown", {
        ...start,
        ...modifiers,
        detail: 1,
        buttons: 1,
      }),
    );
    screen.dispatchEvent(
      new MouseEvent("mousemove", { ...end, ...modifiers, buttons: 1 }),
    );
    await Promise.resolve();
    const copiedWhileDragging = copied.length !== writes;
    screen.dispatchEvent(new MouseEvent("mouseup", { ...end, ...modifiers }));
    input.dispose();
    await pause();
    const actual = copied
      .slice(writes)
      .map((text) => text.replaceAll("\r\n", "\n"));
    const notificationText = () =>
      document.querySelector(
        '[data-sonner-toast][data-type="success"] [data-title]',
      )?.textContent;
    const notification = notificationText();
    const selected = terminal.getSelection().replaceAll("\r\n", "\n");
    results.push({
      mouseTracking,
      actual,
      selected,
      notification,
      terminalInput,
      pass:
        !copiedWhileDragging &&
        terminalInput.length === 0 &&
        selected === expected &&
        (core
          ? actual.length === 0
          : actual.length === 1 &&
            actual[0] === expected &&
            notification === i18n.t("terminal.selectionCopied")),
    });
  }
  return results;
}

async function checkCopyAndFollow() {
  const terminal = terminals[0];
  await write(
    `\x1b[?1000l\x1b[?1006l\x1b[3J\x1b[2J\x1b[H${"history\r\n".repeat(terminal.rows + 4)}`,
  );
  terminal.scrollToTop();
  await pause();
  const atTop =
    terminal.buffer.active.viewportY === 0 && terminal.buffer.active.baseY > 0;
  terminal.selectLines(0, 0);
  await pause();
  const expected = terminal.getSelection();
  const writes = copied.length;
  const terminalInput: string[] = [];
  const input = terminal.onData((data) => terminalInput.push(data));
  terminal.textarea!.dispatchEvent(
    new KeyboardEvent("keydown", {
      key: "Enter",
      keyCode: 13,
      bubbles: true,
      cancelable: true,
    }),
  );
  await pause();
  input.dispose();
  return {
    atTop,
    actual: copied.slice(writes),
    terminalInput,
    pass:
      atTop &&
      !!expected &&
      copied.length === writes + 1 &&
      copied[writes] === expected &&
      !terminal.hasSelection() &&
      terminal.buffer.active.viewportY === terminal.buffer.active.baseY &&
      terminalInput.length === 0,
  };
}

async function run() {
  const output = document.querySelector("output")!;
  const results = [];
  while (!ready) await pause();
  for (const theme of ["dark", "light"]) {
    document.documentElement.classList.toggle("dark", theme === "dark");
    for (const size of ["small", "default", "large", "xlarge"]) {
      applyTextSize(size);
      await pause();
      await write(
        "\x1b[?1000h\x1b[?1006h\x1b[2J\x1b[HMouse target\r\n│ separator\r\n│ content",
      );
      const screen =
        terminals[0].element!.querySelector<HTMLElement>(".xterm-screen")!;
      const rect = screen.getBoundingClientRect();
      for (const [col, row] of [
        [10, 3],
        [30, 10],
        [2, terminals[0].rows - 2],
      ]) {
        let actual = "";
        const subscription = terminals[0].onData((data) => {
          actual += data;
        });
        const event = {
          bubbles: true,
          cancelable: true,
          button: 0,
          clientX: rect.left + ((col - 0.5) * rect.width) / terminals[0].cols,
          clientY: rect.top + ((row - 0.5) * rect.height) / terminals[0].rows,
        };
        screen.dispatchEvent(
          new MouseEvent("mousedown", { ...event, buttons: 1 }),
        );
        document.dispatchEvent(new MouseEvent("mouseup", event));
        subscription.dispose();
        const expected = `\x1b[<0;${col};${row}M`;
        results.push({
          theme,
          size,
          col,
          row,
          actual,
          pass: actual.startsWith(expected),
        });
      }
    }
  }
  applyTextSize("default");
  await pause();
  const selection = await checkMultilineSelection();
  const copyAndFollow = await checkCopyAndFollow();
  const result = {
    pass: [...results, ...selection, copyAndFollow].every((item) => item.pass),
    results,
    selection,
    copyAndFollow,
  };
  output.textContent = JSON.stringify(result);
  output.dataset.pass = String(result.pass);
}
createRoot(document.getElementById("root")!).render(
  <>
    <button onClick={() => void run()}>Run mouse regression</button>
    <output aria-label="Mouse regression result" />
    <Toaster />
    <div style={{ display: "flex", width: 900, height: 480 }}>
      <TerminalPane
        projectId="demo"
        active
        onReady={(control) => {
          ready = control !== null;
        }}
      />
    </div>
  </>,
);
