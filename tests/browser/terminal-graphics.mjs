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
      `JSON.stringify((()=>{const screen=document.querySelector('.xterm-screen');const cell=screen.clientWidth/80;const row=screen.clientHeight/24;return [...document.querySelectorAll('.terminal-graphics-tile')].filter(t=>!t.hidden).map(t=>({x:Math.round(parseFloat(t.style.left)/cell),y:Math.round(parseFloat(t.style.top)/row),columns:Math.round(parseFloat(t.style.width)/cell),shift:Math.round(-parseFloat(t.style.backgroundPosition.split(' ')[1])/row),image:t.style.backgroundImage.length>20}))})())`,
    ).then(JSON.parse);
  const tiles = await read();
  // Six rows of the PNG, four of the raw image; the unknown image draws nothing.
  assert.deepEqual(
    tiles.map(({ x, y, columns, shift }) => [x, y, columns, shift]),
    [
      ...[0, 1, 2, 3, 4, 5].map((row) => [0, 1 + row, 24, row]),
      ...[0, 1, 2, 3].map((row) => [0, 8 + row, 8, row]),
    ],
  );
  assert.ok(tiles.every((tile) => tile.image));
  assert.deepEqual(await evaluate("JSON.stringify(window.replies)"), "[]");
  if (process.argv[2])
    await request(
      `/screenshot?target=${targetId}&file=${encodeURIComponent(process.argv[2])}`,
    );
  // Deleting the image hands the cells back to the terminal text.
  await evaluate(
    "new Promise(r=>window.graphics.write(new TextEncoder().encode('\\x1b_Ga=d,d=I,i=9,q=2\\x1b\\\\'),()=>r(true)))",
  );
  assert.equal((await read()).length, 6);
  console.log("terminal graphics ok");
} finally {
  await request(`/close?target=${targetId}`);
}
