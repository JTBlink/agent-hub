import { diacriticIndex, joinedDiacritic } from "./terminalGraphicsDiacritics";

// xterm does not expose an APC handler. Feed Kitty APC as a private OSC so its
// handler runs at the exact cursor position in the ordered terminal stream.
export const GRAPHICS_OSC = 7777;
const osc = new TextEncoder().encode(`\x1b]${GRAPHICS_OSC};`);
const escape = 0x1b;
const underscore = 0x5f;
const graphics = 0x47;

export function createTerminalGraphicsStream() {
  let tail = new Uint8Array(0);
  return (bytes: Uint8Array) => {
    let input = bytes;
    if (tail.length) {
      input = new Uint8Array(tail.length + bytes.length);
      input.set(tail);
      input.set(bytes, tail.length);
      tail = new Uint8Array(0);
    }
    const positions: number[] = [];
    let end = input.length;
    for (
      let index = input.indexOf(escape);
      index !== -1;
      index = input.indexOf(escape, index + 1)
    ) {
      if (
        index + 1 === end ||
        (input[index + 1] === underscore && index + 2 === end)
      ) {
        tail = input.slice(index);
        end = index;
        break;
      }
      if (input[index + 1] === underscore && input[index + 2] === graphics)
        positions.push(index);
    }
    if (!positions.length) return input.subarray(0, end);
    const output = new Uint8Array(end + positions.length * (osc.length - 3));
    let start = 0;
    let offset = 0;
    for (const position of positions) {
      const prefix = input.subarray(start, position);
      output.set(prefix, offset);
      offset += prefix.length;
      output.set(osc, offset);
      offset += osc.length;
      start = position + 3;
    }
    output.set(input.subarray(start, end), offset);
    return output;
  };
}

const placeholder = [0xf4, 0x8e, 0xbb, 0xae];
const MARKS = 3;

/**
 * Rewrite the row, column and id marks after each Kitty placeholder (U+10EEEE) into
 * code points xterm always joins to that cell. Other output passes through untouched.
 */
export function createTerminalPlaceholderStream() {
  let tail = new Uint8Array(0);
  // Marks the last placeholder may still take when a write ended right after it.
  let pending = 0;
  return (bytes: Uint8Array) => {
    if (!tail.length && !pending && !bytes.includes(placeholder[0]))
      return bytes;
    let input = bytes;
    if (tail.length) {
      input = new Uint8Array(tail.length + bytes.length);
      input.set(tail);
      input.set(bytes, tail.length);
      tail = new Uint8Array(0);
    }
    const output = new Uint8Array(input.length * 2);
    let size = 0;
    let index = 0;
    const copy = (end: number) => {
      output.set(input.subarray(index, end), size);
      size += end - index;
      index = end;
    };
    // Returns false when the write ends inside a mark, which then waits for the rest.
    const marks = () => {
      for (; pending; pending--) {
        if (index === input.length) return true;
        const lead = input[index];
        const length =
          lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 0;
        if (!length) break;
        if (index + length > input.length) return false;
        let codePoint = lead & (0xff >> (length + 1));
        for (let offset = 1; offset < length; offset++)
          codePoint = (codePoint << 6) | (input[index + offset] & 0x3f);
        const mark = diacriticIndex(codePoint);
        if (mark === undefined) break;
        const joined = joinedDiacritic(mark);
        output.set(
          [
            0xf0 | (joined >> 18),
            0x80 | ((joined >> 12) & 0x3f),
            0x80 | ((joined >> 6) & 0x3f),
            0x80 | (joined & 0x3f),
          ],
          size,
        );
        size += 4;
        index += length;
      }
      pending = 0;
      return true;
    };
    let complete = marks();
    while (complete && index < input.length) {
      const start = input.indexOf(placeholder[0], index);
      if (start < 0) {
        copy(input.length);
        break;
      }
      copy(start);
      const rest = input.subarray(start, start + placeholder.length);
      if (!rest.every((value, offset) => value === placeholder[offset])) {
        copy(start + 1);
        continue;
      }
      if (rest.length < placeholder.length) break;
      copy(start + placeholder.length);
      pending = MARKS;
      complete = marks();
    }
    tail = input.slice(index);
    return output.subarray(0, size);
  };
}
