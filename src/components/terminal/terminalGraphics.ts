import type { IBuffer, IMarker, Terminal } from "@xterm/xterm";
import {
  createTerminalGraphicsStream,
  createTerminalPlaceholderStream,
  GRAPHICS_OSC,
} from "./terminalGraphicsStream";
import { createTerminalPlaceholders } from "./terminalGraphicsPlaceholders";

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_STORAGE_BYTES = 16 * 1024 * 1024;
const MAX_IMAGES = 64;
const MAX_PIXELS = 4_000_000;
const MAX_STORAGE_PIXELS = 8_000_000;

type Options = Record<string, string | undefined>;
type Raster = { url: string; bytes: number; width: number; height: number };
type Placement = {
  image: HTMLImageElement;
  buffer: IBuffer["type"];
  marker?: IMarker;
  row: number;
  column: number;
  columns: number;
  rows: number;
};
type Transfer = { options: Options; chunks: string[]; bytes: number };

function png(data: string): Raster | undefined {
  const header = atob(data.slice(0, 32));
  if (
    !header.startsWith("\x89PNG\r\n\x1a\n") ||
    header.slice(12, 16) !== "IHDR"
  )
    return;
  const bytes = Uint8Array.from(header, (value) => value.charCodeAt(0));
  const dimensions = new DataView(bytes.buffer);
  const width = dimensions.getUint32(16);
  const height = dimensions.getUint32(20);
  if (width && height && width * height <= MAX_PIXELS)
    return {
      url: `data:image/png;base64,${data}`,
      bytes: data.length,
      width,
      height,
    };
}

/** Uncompressed RGB (f=24) or RGBA (f=32) pixels, re-encoded so the webview can draw them. */
function rawPixels(data: string, options: Options): Raster | undefined {
  const width = Number(options.s) || 0;
  const height = Number(options.v) || 0;
  const channels = options.f === "24" ? 3 : 4;
  if (!width || !height || width * height > MAX_PIXELS || options.o) return;
  const source = Uint8Array.from(atob(data), (value) => value.charCodeAt(0));
  if (source.length !== width * height * channels) return;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) return;
  const target = context.createImageData(width, height);
  for (let index = 0; index < width * height; index++) {
    target.data.set(
      source.subarray(index * channels, index * channels + 3),
      index * 4,
    );
    target.data[index * 4 + 3] =
      channels === 4 ? source[index * channels + 3] : 255;
  }
  context.putImageData(target, 0, 0);
  const url = canvas.toDataURL("image/png");
  return { url, bytes: url.length, width, height };
}

/** Render Kitty images: direct placements at the cursor and Unicode placeholder cells. */
export function createTerminalGraphics(
  terminal: Terminal,
  send: (reply: string) => void,
) {
  const screen = terminal.element?.querySelector<HTMLElement>(".xterm-screen");
  if (!screen)
    return { write: terminal.write.bind(terminal), clear() {}, dispose() {} };
  const convert = createTerminalGraphicsStream();
  const join = createTerminalPlaceholderStream();
  const layer = document.createElement("div");
  layer.className = "terminal-graphics";
  layer.setAttribute("aria-hidden", "true");
  screen.append(layer);

  const rasters = new Map<number, Raster>();
  const placements = new Map<number, Placement>();
  // One image can be shown at several sizes at once, each a placement of its own.
  const virtual = new Map<
    number,
    Map<number, { columns: number; rows: number }>
  >();
  const placeholders = createTerminalPlaceholders(
    terminal,
    layer,
    (id, columns) => {
      const raster = rasters.get(id);
      const boxes = virtual.get(id);
      if (!raster || !boxes) return;
      let rows: number | undefined;
      for (const box of boxes.values())
        if (box.columns === columns) rows = box.rows;
      return { ...raster, rows };
    },
  );
  let transfer: Transfer | undefined;
  let storage = 0;
  let pixels = 0;
  let anonymousId = 0;
  const removePlacement = (id: number) => {
    const placement = placements.get(id);
    placements.delete(id);
    placement?.marker?.dispose();
    placement?.image.remove();
  };
  const removeVirtual = (id: number, placement?: number) => {
    const boxes = virtual.get(id);
    if (!boxes) return;
    if (placement) boxes.delete(placement);
    if (!placement || !boxes.size) virtual.delete(id);
    placeholders.render();
  };
  const removeImage = (id: number) => {
    removePlacement(id);
    removeVirtual(id);
    const previous = rasters.get(id);
    if (previous) {
      storage -= previous.bytes;
      pixels -= previous.width * previous.height;
    }
    rasters.delete(id);
  };
  const clear = () => {
    for (const id of rasters.keys()) removeImage(id);
    transfer = undefined;
  };
  const render = () => {
    const { type, viewportY } = terminal.buffer.active;
    for (const [id, placement] of placements) {
      if (placement.marker?.isDisposed) {
        removePlacement(id);
        continue;
      }
      const row = (placement.marker?.line ?? placement.row) - viewportY;
      const image = placement.image;
      image.hidden =
        placement.buffer !== type ||
        row >= terminal.rows ||
        (placement.rows > 0 && row + placement.rows <= 0) ||
        placement.column >= terminal.cols;
      if (image.hidden) continue;
      image.style.left = `${(100 * placement.column) / terminal.cols}%`;
      image.style.top = `${(100 * row) / terminal.rows}%`;
      if (placement.columns)
        image.style.width = `${(100 * placement.columns) / terminal.cols}%`;
      if (placement.rows)
        image.style.height = `${(100 * placement.rows) / terminal.rows}%`;
    }
  };
  const place = (id: number, options: Options) => {
    const raster = rasters.get(id);
    if (!raster) return false;
    if (options.U === "1") {
      const boxes = virtual.get(id) ?? new Map();
      const placement = Number(options.p) || 0;
      boxes.delete(placement);
      boxes.set(placement, {
        columns: Number(options.c) || 0,
        rows: Number(options.r) || 0,
      });
      virtual.set(id, boxes);
      placeholders.render();
      return true;
    }
    if (options.C !== "1") return false;
    removePlacement(id);
    const buffer = terminal.buffer.active;
    const image = document.createElement("img");
    image.alt = "";
    image.draggable = false;
    image.src = raster.url;
    const ratio = window.devicePixelRatio || 1;
    image.style.width = `${raster.width / ratio}px`;
    image.style.height = `${raster.height / ratio}px`;
    const marker = terminal.registerMarker();
    placements.set(id, {
      image,
      buffer: buffer.type,
      marker,
      row: buffer.baseY + buffer.cursorY,
      column: buffer.cursorX,
      columns: Number(options.c) || 0,
      rows: Number(options.r) || 0,
    });
    marker?.onDispose(() => {
      if (placements.get(id)?.marker === marker) removePlacement(id);
    });
    layer.append(image);
    render();
    return true;
  };
  const reply = (id: number, options: Options, ok: boolean) => {
    if (id > 0 && options.q !== "2" && (options.q !== "1" || !ok))
      send(
        `\x1b_Gi=${id};${ok ? "OK" : "EINVAL: unsupported image placement"}\x1b\\`,
      );
  };
  const process = (data: string) => {
    const separator = data.indexOf(";");
    const options: Options = Object.fromEntries(
      data
        .slice(0, separator < 0 ? data.length : separator)
        .split(",")
        .filter((entry) => /^[A-Za-z]=[A-Za-z0-9-]{1,12}$/.test(entry))
        .map((entry) => [entry[0], entry.slice(2)]),
    );
    const id = Number(options.i) || 0;
    const payload = separator < 0 ? "" : data.slice(separator + 1);
    if (options.a === "q") {
      // Codex checks support with a single, inline RGB pixel before drawing PNGs.
      reply(
        id,
        options,
        (options.t ?? "d") === "d" &&
          options.f === "24" &&
          options.s === "1" &&
          options.v === "1" &&
          /^[A-Za-z0-9+/]{4}$/.test(payload),
      );
      return;
    }
    if (options.a === "d") {
      switch (options.d) {
        case "i":
          removePlacement(id);
          removeVirtual(id, Number(options.p) || 0);
          break;
        case "I":
          removeImage(id);
          break;
        case "a":
          for (const key of placements.keys()) removePlacement(key);
          for (const key of [...virtual.keys()]) removeVirtual(key);
          break;
        case "A":
          clear();
          break;
      }
      return;
    }
    if (options.a === "p") {
      reply(id, options, place(id, options));
      return;
    }
    if (options.a || options.f || !transfer)
      transfer = { options, chunks: [], bytes: 0 };
    const current = transfer;
    current.bytes += payload.length;
    if (
      current.bytes > MAX_IMAGE_BYTES ||
      !/^[A-Za-z0-9+/]*={0,2}$/.test(payload)
    ) {
      transfer = undefined;
      return;
    }
    current.chunks.push(payload);
    if (options.m === "1") return;
    transfer = undefined;
    const header = current.options;
    const imageId = Number(header.i) || --anonymousId;
    const raw = header.f === "24" || header.f === "32";
    if ((header.t ?? "d") !== "d" || (header.f !== "100" && !raw) || header.o) {
      reply(imageId, header, false);
      return;
    }
    const content = current.chunks.join("");
    const raster = raw ? rawPixels(content, header) : png(content);
    if (!raster) {
      reply(imageId, header, false);
      return;
    }
    // Sending an image again under its id replaces the pixels and keeps its placements.
    const kept = virtual.get(imageId);
    removeImage(imageId);
    if (kept) virtual.set(imageId, kept);
    while (
      rasters.size >= MAX_IMAGES ||
      storage + raster.bytes > MAX_STORAGE_BYTES ||
      pixels + raster.width * raster.height > MAX_STORAGE_PIXELS
    ) {
      const oldest = rasters.keys().next().value;
      if (oldest === undefined) break;
      removeImage(oldest);
    }
    rasters.set(imageId, raster);
    storage += raster.bytes;
    pixels += raster.width * raster.height;
    reply(imageId, header, header.a !== "T" || place(imageId, header));
  };

  const listeners = [
    terminal.parser.registerOscHandler(GRAPHICS_OSC, (data) => {
      try {
        process(data);
      } catch {
        transfer = undefined;
      }
      return true;
    }),
    terminal.onScroll(render),
    terminal.onResize(render),
    terminal.buffer.onBufferChange(({ type }) => {
      if (type === "normal")
        for (const [id, placement] of placements)
          if (placement.buffer === "alternate") removePlacement(id);
      render();
    }),
  ];
  return {
    write(bytes: Uint8Array, done?: () => void) {
      terminal.write(join(convert(bytes)), done);
    },
    clear,
    dispose() {
      for (const listener of listeners) listener.dispose();
      clear();
      placeholders.dispose();
      layer.remove();
    },
  };
}
