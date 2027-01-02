// With Vite running and playwright-core available, run CHROME=<path> node tests/browser/automation-detail-layout.mjs.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin =
  process.env.AGENT_HUB_BROWSER_TEST_ORIGIN ?? "http://127.0.0.1:1420";
const browser = await chromium.launch({ executablePath: process.env.CHROME });
try {
  const page = await browser.newPage();
  for (const [width, params] of [
    [1400, "theme=dark&language=zh"],
    [900, "theme=light&language=en&text-size=xlarge"],
    [720, "theme=light&language=en&text-size=xlarge"],
  ]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(
      `${origin}/tests/browser/product-preview.html?view=automation&${params}`,
    );
    const name = "每日项目备份";
    if (width === 720) {
      await page.locator(".group-tree .fold").first().click();
      await page.locator(".group-tree .member").first().click();
    } else {
      await page
        .getByRole("table")
        .getByRole("button", { name, exact: true })
        .click();
    }
    await page.getByRole("heading", { name, exact: true }).waitFor();
    const summary = page.locator(".scope-bar small");
    assert.equal(
      await summary.getAttribute("title"),
      await summary.textContent(),
    );
    const scope = await page.locator(".scope-bar").boundingBox();
    const task = await page
      .locator('.app-page nav [aria-current="page"]')
      .boundingBox();
    const editor = await page
      .locator(".app-page button:has(.codicon-vscode)")
      .boundingBox();
    for (const item of [scope, editor]) {
      assert.ok(
        Math.abs(item.y + item.height / 2 - (task.y + task.height / 2)) < 2,
        `At ${width}px the scope, task and VS Code action must share one row`,
      );
    }
    assert.ok(scope.x + scope.width <= task.x && task.width > 0);
    assert.ok(
      task.x + task.width <= editor.x && editor.x + editor.width <= width,
    );
    const overview = page.locator("#automation-detail-tab-overview");
    const before = await overview.boundingBox();
    await page.setViewportSize({ width, height: 1300 });
    const after = await overview.boundingBox();
    assert.ok(
      Math.abs(after.y - before.y) < 1,
      `At ${width}px the overview moved from ${before.y} to ${after.y} when the window grew taller`,
    );
  }
} finally {
  await browser.close();
}
