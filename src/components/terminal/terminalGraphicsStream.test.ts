import { expect, it } from "vitest";
import {
  createTerminalGraphicsStream,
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
