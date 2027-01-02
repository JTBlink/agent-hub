import { expect, it } from "vitest";
import { joinedDiacritic } from "./terminalGraphicsDiacritics";
import {
  createTerminalGraphicsStream,
  createTerminalPlaceholderStream,
  GRAPHICS_OSC,
} from "./terminalGraphicsStream";

it("reassembles Kitty APC prefixes split across native writes while preserving terminal output", () => {
  const convert = createTerminalGraphicsStream();
  const encode = new TextEncoder();
  const decode = new TextDecoder();
  const chunks = [
    "\x1b[2;4H\x1b",
    "_",
    "Ga=q,i=31;AAAA\x1b",
    "\\draft\x1b_Ga=d;\x1b\\",
  ];
  expect(
    chunks
      .map((chunk) => decode.decode(convert(encode.encode(chunk))))
      .join(""),
  ).toBe(
    `\x1b[2;4H\x1b]${GRAPHICS_OSC};a=q,i=31;AAAA\x1b\\draft\x1b]${GRAPHICS_OSC};a=d;\x1b\\`,
  );
});

it("joins placeholder marks wherever a write is split and leaves other text alone", () => {
  const cell = "\u{10EEEE}";
  // U+0487 is the 35th column mark and takes a cell of its own in xterm.
  const source = `é\u0305│${cell}\u0305\u0487${cell}\u{1D244}${cell}${cell}\u0305\u0305\u0305\u0305\u{10FFFF}x`;
  const mark = (index: number) => String.fromCodePoint(joinedDiacritic(index));
  const expected = `é\u0305│${cell}${mark(0)}${mark(34)}${cell}${mark(296)}${cell}${cell}${mark(0)}${mark(0)}${mark(0)}\u0305\u{10FFFF}x`;
  const bytes = new TextEncoder().encode(source);
  for (let first = 0; first <= bytes.length; first++)
    for (let second = first; second <= bytes.length; second += 3) {
      const join = createTerminalPlaceholderStream();
      const decoder = new TextDecoder();
      const text = [
        bytes.subarray(0, first),
        bytes.subarray(first, second),
        bytes.subarray(second),
      ]
        .map((chunk) => decoder.decode(join(chunk), { stream: true }))
        .join("");
      expect(text, `${first}/${second}`).toBe(expected);
    }
  const plain = new TextEncoder().encode("plain");
  expect(createTerminalPlaceholderStream()(plain)).toBe(plain);
});
