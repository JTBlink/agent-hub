// With the web-access CDP proxy on :3456, run against a served homepage build:
// node homepage/tests/homepage-centering.mjs http://localhost:4173/
import assert from "node:assert/strict";

const homepage = process.argv[2] ?? "http://localhost:4173/";
const sections = [
  ".site-header",
  ".hero-layout",
  ".workbench",
  ".agents",
  ".features",
  "#fleet",
  ".faq",
  ".download-panel",
  ".site-footer",
];

async function request(path, body) {
  const response = await fetch(`http://localhost:3456${path}`, {
    method: body === undefined ? "GET" : "POST",
    body,
  });
  const result = await response.json();
  assert.ok(response.ok && !result.error, JSON.stringify(result));
  return result;
}

const { targetId } = await request("/new", homepage);
const evaluate = async (code) =>
  (await request(`/eval?target=${targetId}`, code)).value;

try {
  await evaluate(`new Promise(resolve => {
    const frame = document.createElement("iframe");
    frame.id = "homepage-viewport";
    frame.style.cssText = "position:fixed;top:0;left:0;border:0;height:900px";
    frame.onload = () => resolve(true);
    frame.src = location.href;
    document.body.append(frame);
  })`);

  for (const width of [1440, 1920, 1101, 1100, 768, 601, 600, 390, 320]) {
    const { viewportWidth, clientWidth, scrollWidth, bounds } =
      await evaluate(`(async () => {
      const frame = document.querySelector("#homepage-viewport");
      frame.style.width = "${width}px";
      const page = frame.contentDocument;
      await page.fonts.ready;
      const { clientWidth, scrollWidth } = page.documentElement;
      const bounds = ${JSON.stringify(sections)}.map(selector => {
        const { left, right } = page.querySelector(selector).getBoundingClientRect();
        return { selector, left, right: clientWidth - right };
      });
      return { viewportWidth: frame.contentWindow.innerWidth, clientWidth, scrollWidth, bounds };
    })()`);

    assert.equal(viewportWidth, width, "The homepage viewport was not resized");
    // A native vertical scrollbar occupies part of the viewport.
    assert.equal(scrollWidth, clientWidth, `${width}px: horizontal overflow`);
    const [header] = bounds;
    assert.ok(header.left > 0, `${width}px: missing side gutter`);
    for (const { selector, left, right } of bounds) {
      assert.ok(
        Math.abs(left - right) < 1,
        `${width}px: ${selector} is off-center`,
      );
      assert.ok(
        Math.abs(left - header.left) < 1,
        `${width}px: ${selector} starts at ${left}px, header starts at ${header.left}px`,
      );
    }
  }
  console.log("Homepage sections share centered edges at all nine widths.");

  const { opened, closeFocused, closed, returnedToTrigger } =
    await evaluate(`(() => {
    const page = document.querySelector("#homepage-viewport").contentDocument;
    const trigger = page.querySelector(".product-preview:not([hidden]) [data-screenshot]");
    const viewer = page.querySelector(".screenshot-viewer");
    const closeButton = viewer.querySelector("button");
    page.querySelector("[data-preview]").focus({ preventScroll: true });
    trigger.click();
    const opened = viewer.open;
    const closeFocused = page.activeElement === closeButton;
    closeButton.click();
    return { opened, closeFocused, closed: !viewer.open, returnedToTrigger: page.activeElement === trigger };
  })()`);
  assert.ok(opened, "The screenshot opens in the page");
  assert.ok(closeFocused, "The close button receives initial focus");
  assert.ok(closed, "The close button dismisses the screenshot");
  assert.ok(
    returnedToTrigger,
    "Closing the screenshot returns focus to its trigger",
  );
  console.log("The screenshot viewer returns focus to its trigger at 320px.");
} finally {
  await request(`/close?target=${targetId}`);
}
