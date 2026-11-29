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
