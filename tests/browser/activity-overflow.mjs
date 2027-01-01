// Run against the synthetic product preview with playwright-core and a Chromium executable.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin =
  process.env.AGENT_HUB_BROWSER_TEST_ORIGIN ?? "http://127.0.0.1:1420";
const b = await chromium.launch({ executablePath: process.env.CHROME });
const p = await b.newPage({ viewport: { width: 900, height: 430 } });
p.setDefaultTimeout(6000);
try {
  const bar = p.locator(".workbench-activity-bar");
  const more = bar.locator("[popovertarget]");
  const popup = bar.locator("[popover]");
  const items = bar.locator(".activity-bar-item:visible");
  for (const params of [
    "language=zh&theme=dark&text-size=xlarge",
    "language=en&theme=light",
  ]) {
    await p.setViewportSize({ width: 900, height: 430 });
    await p.goto(
      origin + "/tests/browser/product-preview.html?view=dashboard&" + params,
    );
    await more.waitFor();
    const size = await more.locator(".activity-bar-icon").boundingBox();
    assert(Math.abs(size.width - 24) < 1 && Math.abs(size.height - 24) < 1);
    assert.equal((await more.boundingBox()).height, 48);
    const bottom = await items.last().boundingBox();
    await more.click();
    await popup.waitFor();
    const box = await popup.boundingBox();
    assert(box.x >= 48 && box.y >= 0 && box.y + box.height <= 430);
    await p.waitForFunction(() => document.activeElement.closest("[popover]"));
    await p.keyboard.press("End");
    assert(
      await popup
        .locator("a,button")
        .last()
        .evaluate((n) => n === document.activeElement),
    );
    await p.keyboard.press("Escape");
    await popup.waitFor({ state: "hidden" });
    assert(await more.evaluate((n) => n === document.activeElement));
    await more.click();
    await popup.locator('a[href="/tasks"]').click();
    await bar
      .locator('a[href="/tasks"][aria-current="page"]:visible')
      .waitFor();
    assert.deepEqual(await items.last().boundingBox(), bottom);
    await p.setViewportSize({ width: 900, height: 1100 });
    await more.waitFor({ state: "detached" });
    assert(await bar.locator('a[href="/git"]').isVisible());
    console.log(params, "passed");
  }
} finally {
  await b.close();
}
