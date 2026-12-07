// Requires Vite on :1420 and the shared browser CDP proxy on :3456.
// Run: node tests/browser/terminal-rendering.mjs
import assert from "node:assert/strict";

const proxy = "http://localhost:3456";
const origin = process.env.TERMINAL_TEST_ORIGIN || "http://127.0.0.1:1420";
const page = `${origin}/tests/browser/terminal-rendering.html`;
async function request(path, body) {
  const response = await fetch(`${proxy}${path}`, {
    method: body === undefined ? "GET" : "POST",
    body,
  });
  assert.ok(response.ok, `Browser proxy returned ${response.status}`);
  return response.json();
}
const { targetId } = await request("/new", `${page}?regression=${Date.now()}`);
const evaluate = (code) => request(`/eval?target=${targetId}`, code);
try {
  const deadline = Date.now() + 60000;
  while (
    !(
      await evaluate("typeof window.runTerminalRenderingRegression")
    ).value?.includes("function")
  ) {
    assert.ok(Date.now() < deadline, "Rendering fixture did not load");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await evaluate(
    'window.runTerminalRenderingRegression().then(result => window.regressionResult = result).catch(error => window.regressionResult = {error: String(error)}); "started"',
  );
  let result;
  while (!result) {
    result = (await evaluate("window.regressionResult")).value;
    assert.ok(Date.now() < deadline, "Rendering regression timed out");
    if (!result) await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.equal(result.error, undefined, result.error);
  assert.deepEqual(
    result.composerImages,
    { inline: true, relocated: true, deleted: true, probe: true },
    "Codex thumbnails must render inside the terminal at their cell positions, move and delete",
  );
  assert.equal(
    result.mediumTextReady,
    true,
    "Normal and italic terminal text must use real Medium glyphs, distinct from Regular",
  );
  assert.equal(
    result.sessionMenuFits,
    true,
    "Single-session menu must fit without scrolling",
  );
  assert.equal(
    result.noOuterInsets,
    true,
    "Terminal content has outer top or side padding",
  );
  assert.equal(
    result.gutterMatchesBackground,
    true,
    "Scrollbar gutter shows a black background",
  );
  assert.equal(
    result.gridFits,
    true,
    `Terminal grid clips the last row or column: ${JSON.stringify(result.gridMeasurements)}`,
  );
  assert.equal(
    result.cacheStable,
    true,
    "Opening a peer pane corrupted existing glyphs",
  );
  assert.equal(
    result.splitBordersContinuous,
    true,
    "Splitting a pane leaves gaps in the rendered horizontal or vertical box lines",
  );
  assert.equal(
    result.branchGraphConnected,
    true,
    "Git graph lines must connect to bends and commit nodes across adjacent cells",
  );
  assert.equal(
    result.iconsReady,
    true,
    "Private-use icons are missing from the bundled symbol font",
  );
  assert.equal(
    result.iconPixelsCorrect,
    true,
    "Terminal icons differ from the bundled symbol glyphs",
  );
  assert.equal(
    result.textGridCorrect,
    true,
    "Text cells must retain the real monospaced advance after font loading and scaling",
  );
  assert.equal(
    result.coldFontsRecovered,
    true,
    "Late fonts must replace cached fallback cell metrics",
  );
  assert.equal(
    result.iconAspectsCorrect,
    true,
    `Icons must retain their original aspect ratios: ${JSON.stringify(result.iconAspectMeasurements)}`,
  );
  assert.equal(result.created, 2, "A PTY was unexpectedly recreated");
  assert.equal(result.closed, 0, "An existing PTY was closed");
  assert.equal(
    result.webglPanes,
    2,
    "Both panes must use real WebGL renderers",
  );
  console.log(
    "PASS: bundled icons match pixels in all ANSI styles; peer pane preserves pixels; real WebGL; both PTYs retained",
  );
} finally {
  await request(`/close?target=${targetId}`);
}
