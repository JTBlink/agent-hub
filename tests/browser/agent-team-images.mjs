// Uses synthetic clipboard events and the product preview. Never accesses the system clipboard.
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin =
  process.env.AGENT_HUB_BROWSER_TEST_ORIGIN ?? "http://127.0.0.1:1420";
const browser = await chromium.launch({ executablePath: process.env.CHROME });

async function paste(field, colors) {
  return field.evaluate(async (node, colors) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData("text/plain", "text fallback");
    for (const color of colors) {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = color;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      const png = await new Promise((resolve) => canvas.toBlob(resolve));
      clipboardData.items.add(
        new File([png], color + ".png", { type: "image/png" }),
      );
    }
    return node.dispatchEvent(
      new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData,
      }),
    );
  }, colors);
}

async function exercise(prototype, width, light) {
  const page = await browser.newPage({ viewport: { width, height: 760 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const url = prototype
    ? (process.env.AGENT_HUB_MESSAGES_PROTOTYPE ??
      origin + "/docs/prototypes/agent-messages/")
    : origin +
      "/tests/browser/product-preview.html?view=messages" +
      (light ? "&theme=light&text-size=large" : "");
  await page.goto(url);
  const input = page.getByRole("textbox", {
    name: prototype ? "消息内容" : "消息",
    exact: true,
  });
  await input.waitFor();
  const composer = page.locator(prototype ? ".compose" : ".at-compose");
  const send = composer.getByRole("button", { name: "发送", exact: true });
  const thumbs = composer.getByRole("button", { name: /打开大图预览/ });
  assert.equal(await paste(input, []), true);
  await input.fill("keep this");
  assert.equal(await paste(input, ["red", "red", "blue"]), false);
  await thumbs.nth(1).waitFor();
  assert.equal(await thumbs.count(), 2);
  assert.equal(await input.inputValue(), "keep this");
  await thumbs.first().click();
  await page.getByRole("dialog").getByRole("img").waitFor();
  await page.keyboard.press("Escape");
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  assert(await thumbs.first().evaluate((el) => document.activeElement === el));
  await composer.getByRole("button", { name: /移除图片 red/ }).click();
  assert.equal(await thumbs.count(), 1);
  const data = await thumbs.first().locator("img").getAttribute("src");
  await composer.locator('input[type="file"]').setInputFiles({
    name: "picked.png",
    mimeType: "image/png",
    buffer: Buffer.from(data.split(",")[1], "base64"),
  });
  await thumbs.nth(1).waitFor();
  await composer.getByRole("button", { name: /移除图片 picked/ }).click();
  await input.fill("");
  assert(await send.isEnabled());
  assert(await composer.evaluate((el) => el.scrollWidth <= el.clientWidth + 1));
  if (!prototype) {
    await page.evaluate(() => {
      const bridge = window.__TAURI_INTERNALS__;
      const invoke = bridge.invoke;
      let fail = true;
      bridge.invoke = async (command, args) => {
        if (
          command === "preview_request" &&
          args.request.kind === "prepare_delivery"
        ) {
          if (fail) {
            fail = false;
            throw new Error("Synthetic packet failure");
          }
          if (
            args.request.images.length !== 1 ||
            !args.request.images[0].startsWith("iVBOR")
          )
            throw new Error("Invalid PNG");
          return { attachments: ["/tmp/test-image.png"] };
        }
        if (command === "agent_team_native" && args.action === "start")
          window.testPrompt = args.prompt;
        return invoke(command, args);
      };
    });
    await composer.getByRole("button", { name: "预览发送" }).click();
    await composer.locator("details").waitFor();
    assert.equal(await thumbs.count(), 1);
    await composer.getByRole("button", { name: "返回" }).click();
    await input.press("Enter");
    await composer.getByRole("alert").waitFor();
    assert.equal(await thumbs.count(), 1);
    assert(await send.isEnabled());
  }
  await send.click();
  await thumbs.first().waitFor({ state: "detached" });
  await page.getByText("图片 × 1", { exact: true }).first().waitFor();
  if (!prototype) {
    await page.waitForFunction(() => !!window.testPrompt);
    const prompt = await page.evaluate(() => window.testPrompt);
    assert(prompt.includes("/tmp/test-image.png"));
    assert(prompt.endsWith("Request:\n图片 × 1"));
    assert.doesNotMatch(
      await page.evaluate(() => sessionStorage.getItem("agent-team-fixture")),
      /iVBOR|test-image.png/,
    );
  }
  assert.deepEqual(errors, []);
  if (!prototype) {
    await paste(input, ["green"]);
    await thumbs.first().waitFor();
    const side = page.locator(".at-nav");
    await side.getByTitle("新会话", { exact: true }).click();
    await page.locator(".at-intro").waitFor();
    assert.equal(await thumbs.count(), 0);
    await side.getByTitle("图片 × 1", { exact: true }).click();
    await composer.getByRole("button", { name: /移除图片 green/ }).waitFor();
    assert.equal(await input.inputValue(), "");
  }
  await page.close();
  console.log("Passed", prototype ? "prototype" : "chat", width);
}

try {
  await exercise(false, 1440, false);
  await exercise(false, 900, true);
  await exercise(true, 970, false);
} finally {
  await browser.close();
}
