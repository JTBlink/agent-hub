import type { Terminal } from "@xterm/xterm";
import { WebglAddon } from "@xterm/addon-webgl";

/**
 * How many panes hold a renderer at once, on screen or hidden. Rebuilding one
 * blocks a tab switch for tens of milliseconds, so hidden panes keep theirs.
 * WKWebView drops the oldest WebGL context beyond 16; this leaves headroom.
 */
export const LIVE_RENDERER_BUDGET = 12;

/** Releases the renderer of each hidden pane that kept one, longest hidden first. */
const warm: Array<() => void> = [];
let shown = 0;
let trimming = false;

/**
 * A tab switch hides one pane and shows another in the same pass, in either
 * order. Trimming afterwards keeps the pane about to be shown off the list.
 */
function trimLater() {
  if (trimming) return;
  trimming = true;
  queueMicrotask(() => {
    trimming = false;
    const limit = Math.max(0, LIVE_RENDERER_BUDGET - shown);
    while (warm.length > limit) warm[0]();
  });
}

/** Keep GPU resources local to a pane, without touching its PTY/buffer. */
export function createTerminalRenderer(terminal: Terminal) {
  let renderer: WebglAddon | undefined;
  let visible = false;
  const forget = () => {
    const index = warm.indexOf(release);
    if (index >= 0) warm.splice(index, 1);
  };
  const release = () => {
    forget();
    const previous = renderer;
    renderer = undefined;
    previous?.dispose();
  };
  const build = () => {
    release();
    try {
      const next = new WebglAddon();
      renderer = next;
      next.onContextLoss(() => {
        if (renderer !== next) return;
        release();
        terminal.refresh(0, terminal.rows - 1);
      });
      terminal.loadAddon(next);
    } catch {
      release();
      // Keep the DOM renderer usable when WebGL2 is unavailable.
    }
    terminal.refresh(0, terminal.rows - 1);
  };
  return {
    setVisible(next: boolean) {
      if (visible === next) return;
      visible = next;
      shown += visible ? 1 : -1;
      if (!visible) {
        if (!renderer) return;
        warm.push(release);
        trimLater();
        return;
      }
      forget();
      // A new split can appear without another pane hiding.
      if (warm.length + shown > LIVE_RENDERER_BUDGET) trimLater();
      // xterm repaints a kept renderer by itself once it sees the pane on
      // screen, as it does for a new one.
      if (!renderer) build();
    },
    redraw() {
      // clearTextureAtlas clears an atlas shared by other terminals, leaving
      // their cached glyph positions stale. Hidden panes give up their share
      // so that they do not keep the old atlas alive for the new renderer.
      while (warm.length) warm[0]();
      if (visible) build();
    },
    dispose() {
      if (visible) shown--;
      visible = false;
      release();
    },
  };
}
