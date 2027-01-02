// Run with Vite and the shared web-access proxy :3456: node tests/browser/terminal-graphics.mjs [screenshot path]
import assert from "node:assert/strict";
const origin =
  process.env.AGENT_HUB_BROWSER_TEST_ORIGIN ?? "http://127.0.0.1:1420";
async function request(path, body) {
  const response = await fetch(`http://localhost:3456${path}`, {
    method: body === undefined ? "GET" : "POST",
    body,
  });
  const result = await response.json();
  assert.ok(response.ok && !result.error, JSON.stringify(result));
  return result;
}
const { targetId } = await request(
  "/new",
  `${origin}/tests/browser/terminal-graphics.html`,
);
const evaluate = async (code) =>
  (await request(`/eval?target=${targetId}`, code)).value;
try {
  const end = Date.now() + 10000;
  while (!(await evaluate("!!window.terminalGraphicsReady"))) {
    assert.ok(Date.now() < end, "Terminal graphics did not render");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const read = () =>
    evaluate(
      `JSON.stringify([...document.querySelectorAll('.terminal-graphics-tile')].filter(t=>!t.hidden).map(t=>{const n=(v,of)=>Math.round(parseFloat(v)*of/100);const img=t.querySelector('img');return [n(t.style.left,80),n(t.style.top,24),n(t.style.width,80),Math.round(-parseFloat(img.style.top)/100),img.naturalWidth>0]}))`,
    ).then(JSON.parse);
  const rows = (top, count, columns, shift = (row) => row) =>
    Array.from({ length: count }, (_, row) => [
      0,
      top + row,
      columns,
      shift(row),
      true,
    ]);
  // Column 35 uses a diacritic xterm would otherwise give its own cell, pushing the row past its edge.
  assert.equal(
    await evaluate(
      "[1,6].map(y=>window.terminal.buffer.active.getLine(y).getCell(40).getChars()).join('')",
    ),
    "||",
  );
  // The unknown image draws nothing.
  const drawn = [...rows(1, 6, 40), ...rows(7, 2, 10), ...rows(10, 4, 8)];
  assert.deepEqual(await read(), drawn);
  assert.deepEqual(await evaluate("JSON.stringify(window.replies)"), "[]");
  if (process.argv[2])
    await request(
      `/screenshot?target=${targetId}&file=${encodeURIComponent(process.argv[2])}`,
    );
  const send = (command) =>
    evaluate(
      `new Promise(r=>window.graphics.write(new TextEncoder().encode('\\x1b_G${command}\\x1b\\\\'),()=>r(true)))`,
    );
  // While the image has another placement, cells of a removed one keep drawing at their own width.
  await send("a=d,d=i,i=70000,p=1,q=2");
  assert.deepEqual(await read(), drawn);
  // Deleting an image hands its cells back to the terminal text.
  await send("a=d,d=I,i=9,q=2");
  assert.equal((await read()).length, 8);
  console.log("terminal graphics ok");
} finally {
  await request(`/close?target=${targetId}`);
}
