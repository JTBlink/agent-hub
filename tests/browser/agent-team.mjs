// Run against the synthetic product preview with playwright-core and a Chromium executable.
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const { chromium } = createRequire(import.meta.url)("playwright-core");
const origin =
  process.env.AGENT_HUB_BROWSER_TEST_ORIGIN ?? "http://127.0.0.1:1420";
const b = await chromium.launch({ executablePath: process.env.CHROME });
const p = await b.newPage({ viewport: { width: 1440, height: 850 } });
p.setDefaultTimeout(10000);
const errors = [];
p.on("pageerror", (e) => errors.push(e.message));
p.on("console", (m) => {
  if (m.type() === "error" && !m.location().url.includes("favicon"))
    errors.push(m.text().slice(0, 200));
});
const url = origin + "/tests/browser/product-preview.html?view=agents";
const l = (s) => p.locator(s),
  btn = (name) => p.getByRole("button", { name, exact: true }),
  click = (name) => btn(name).click(),
  verify = async (loc, txt) =>
    assert(
      (await loc.innerText()).includes(txt),
      txt + " " + (await loc.innerText()).slice(0, 175),
    ),
  main = l(".at-main"),
  side = l(".at-nav:visible, .bot-chats:visible"),
  nav = (name) =>
    side
      .locator("button.at-row, button.bot-open")
      .filter({ hasText: name })
      .first()
      .click(),
  choose = async (label, value) => {
    await l('button[aria-label="' + label + '"]').click();
    await p.getByRole("option", { name: value }).first().click();
  },
  check = async (name) =>
    main.locator("label.at-check").filter({ hasText: name }).first().click();
try {
  await p.goto(url);
  await side.waitFor();
  await verify(side, "任务");
  await verify(side, "Coco");
  await verify(side, "AutoTeam");
  assert.equal(await side.locator(".at-row .at-face").count(), 2);
  const header = l(
    ".workbench-sidebar-panel .app-sidebar-header:visible",
  ).first();
  const tasks = header.getByRole("link", { name: /^任务/ });
  const verifyWorkspaceTools = async () => {
    await header.getByRole("combobox", { name: "Herdr 会话" }).waitFor();
    for (const name of ["删除会话", "刷新工作空间", "Herdr 更多操作"]) {
      await header.getByRole("button", { name, exact: true }).waitFor();
    }
  };
  const chatHome = () =>
    side.getByRole("link", { name: "聊天", exact: true }).click();
  await chatHome();
  await side.getByText("单聊", { exact: true }).waitFor();
  await side.getByRole("button", { name: "单聊 Coco", exact: true }).waitFor();
  await verifyWorkspaceTools();
  await tasks.focus();
  await p.keyboard.press("Enter");
  await side.getByText("AutoTeam").waitFor();
  const switchMode = async (name) =>
    main.getByRole("tab", { name, exact: true }).click();
  const message = main.getByRole("textbox", { name: "消息", exact: true });
  await nav("Coco");
  await click("对话");
  await side.getByText("成员管理").waitFor();
  await choose("执行模式", /终端托管/);
  await message.fill("Hello Coco");
  await message.press("Enter");
  await main.getByText("Hello Coco", { exact: true }).waitFor();
  await main.getByText("Preview · Terminal output", { exact: true }).waitFor();
  await main.getByTitle("复制回复").waitFor();
  const column = await main.locator(".at-stream .at-body").boundingBox();
  const inputBox = await main.locator(".at-compose").boundingBox();
  assert(
    Math.abs(column.x - inputBox.x) < 2 &&
      Math.abs(column.width - inputBox.width) < 2,
  );
  await message.fill("unsent draft");
  await message.press("Shift+Enter");
  assert.equal(await message.inputValue(), "unsent draft\n");
  await tasks.click();
  await side.getByText("AutoTeam").waitFor();
  await chatHome();
  await message.waitFor();
  assert.equal(await message.inputValue(), "unsent draft\n");
  await main.getByTitle("新会话", { exact: true }).click();
  await main.locator(".at-intro").waitFor();
  assert.equal(await message.inputValue(), "");
  await message.fill("separate");
  await click("搜索会话");
  await side.getByTitle("Hello Coco", { exact: true }).click();
  await main.locator(".at-mine").waitFor();
  assert.equal(await message.inputValue(), "unsent draft\n");
  await message.fill("unsent draft");
  await switchMode("终端");
  await main.locator(".at-terminal .xterm").waitFor();
  await switchMode("聊天");
  assert.equal(await message.inputValue(), "unsent draft");
  await message.fill("Follow up");
  await message.press("Enter");
  await main.getByText("Follow up", { exact: true }).waitFor();
  const deliveries = await p.evaluate(() =>
    JSON.parse(
      sessionStorage.getItem("agent-team-fixture"),
    ).data.threads[0].messages.map(
      (m) => m.deliveries[0].target.local.target.terminal_id,
    ),
  );
  assert.equal(deliveries.length, 2);
  assert.equal(deliveries[0], deliveries[1]);
  await click("返回");
  await side.getByText("AutoTeam").waitFor();
  // Only the selected project notes may enter the prompt.
  await click("Bot 设置");
  await check("demo-web");
  await check("demo-api");
  await p.getByLabel("项目记忆 · demo-web").fill("WEB NOTES");
  await p.getByLabel("项目记忆 · demo-api").fill("API NOTES");
  await p.getByLabel("长期记忆").fill("SHORT ANSWERS");
  await click("保存");
  await verify(main, "demo-web");
  await p.reload();
  await main.waitFor();
  await nav("Coco");
  await verify(main, "demo-api");
  const activity = async (name) => {
    if (name === "小队") await tasks.click();
    else await chatHome();
    await l(
      name === "小队" ? ".at-nav:visible" : ".bot-chats:visible",
    ).waitFor();
    assert.equal(await l('a[data-sidebar-panel="agent-team"]').count(), 0);
  };
  await click("对话");
  await side.getByText("单聊", { exact: true }).waitFor();
  assert(!(await side.innerText()).includes("AutoTeam"));
  await choose("执行项目", /demo-api/);
  await main
    .locator(".at-environment")
    .getByText("main", { exact: true })
    .waitFor();
  await verify(main.locator(".at-environment"), "studio");
  await main.getByLabel("消息", { exact: true }).fill("Check status");
  await click("预览发送");
  await verify(main, "API NOTES");
  assert(!(await main.innerText()).includes("WEB NOTES"));
  await check("长期记忆");
  assert(!(await main.innerText()).includes("SHORT ANSWERS"));
  await click("确认发送 · 1");
  await click("读取最新回复");
  await verify(main, "Terminal output");
  await click("保存回复摘录");
  await main.locator(".at-result textarea").fill("saved sample");
  await click("保存");
  await click("返回");
  await side.getByText("AutoTeam").waitFor();
  await verify(main, "Check status");

  await nav("新建 Bot");
  await p.getByLabel("名称", { exact: true }).fill("Review");
  await p.getByLabel("职责与工作方式").fill("Review only");
  await choose("执行机器", /build-01/);
  await check("demo-api");
  await choose("远端工作区", /demo-web/);
  await check("加入小队");
  await click("保存");
  await verify(main, "Review");
  // A paired Bot responds directly in chat. The terminal transport reads only tagged replies.
  await click("对话");
  await verify(side.locator('.bot-open[title="Review"]'), "远程 · build-01");
  const remoteInput = main.getByLabel("消息", { exact: true });
  const toolbar = main.locator(".at-chat-head");
  for (const label of ["历史", "详情", "设置"]) await verify(toolbar, label);
  await toolbar.getByTitle("会话详情").click();
  await main.locator(".at-details").waitFor();
  await toolbar.getByTitle("会话详情").click();
  await remoteInput.fill("Remote chat");
  await remoteInput.press("Enter");
  await main.locator(".at-answer").getByText("Partial reply").waitFor();
  const meter = main.getByRole("button", { name: "上下文", exact: true });
  await meter.hover();
  await main.getByRole("tooltip").getByText("32.2k/500k (6%)").waitFor();
  await click("允许一次");
  await main.locator(".at-answer").getByText("Approved result").waitFor();
  await meter.focus();
  await main.getByRole("tooltip").getByText("33.2k/500k (7%)").waitFor();
  await p.keyboard.press("Escape");
  const actions = main.locator(".at-turn-actions").last();
  await actions.locator("time").waitFor();
  for (const label of ["复制回复", "回到本轮提问", "从本轮创建新会话"])
    await actions.getByTitle(label, { exact: true }).waitFor();
  await actions.getByTitle("从本轮创建新会话").click();
  assert.match(
    await remoteInput.inputValue(),
    /Remote chat[\s\S]+Approved result/,
  );
  await remoteInput.fill("");
  await meter.hover();
  await main.getByRole("tooltip").getByText("模型尚未报告用量").waitFor();
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
  );
  await main
    .locator('.at-compose input[type="file"]')
    .setInputFiles({ name: "demo.png", mimeType: "image/png", buffer: png });
  await main.getByRole("button", { name: /移除图片/ }).waitFor();
  await remoteInput.fill("Remote image");
  await remoteInput.press("Enter");
  await verify(main, "即将发送 1 张图片至 build-01");
  await click("确认发送 · 1");
  await main.getByText(/执行机尚未支持原生图片/).waitFor();
  assert.equal(await remoteInput.inputValue(), "Remote image");
  await p.evaluate(() => {
    sessionStorage.setItem("bot-images", "enabled");
    const bridge = window.__TAURI_INTERNALS__,
      invoke = bridge.invoke;
    bridge.invoke = async (cmd, args) => {
      if (
        cmd === "agent_team_native" &&
        args.action === "start" &&
        typeof args.prompt === "object"
      )
        window.inlinePng =
          args.prompt.images?.[0]?.startsWith("iVBOR") &&
          args.prompt.text.endsWith("Request:\nRemote image");
      return invoke(cmd, args);
    };
  });
  await remoteInput.press("Enter");
  await click("确认发送 · 1");
  await main.getByText("Partial reply", { exact: true }).waitFor();
  assert(
    await p.evaluate(
      () =>
        window.inlinePng &&
        !sessionStorage.getItem("agent-team-fixture").includes("iVBOR"),
    ),
  );
  await click("允许一次");
  await main.getByText("Approved result", { exact: true }).waitFor();
  await main.getByTitle("新会话", { exact: true }).click();
  await choose("执行模式", /终端托管/);
  await remoteInput.fill("Remote terminal");
  await remoteInput.press("Enter");
  await main.locator(".at-answer").getByText("Verified remote reply").waitFor();
  assert(!(await main.innerText()).includes("Preview · build-01"));
  await remoteInput.fill("Second message");
  await remoteInput.press("Enter");
  await main
    .locator(".at-answer")
    .getByText("Verified remote reply · Second message")
    .waitFor();
  await p.reload();
  await nav("Review");
  await click("对话");
  await main
    .locator(".at-answer")
    .getByText("Verified remote reply · Remote terminal")
    .waitFor();
  await main
    .locator(".at-answer")
    .getByText("Verified remote reply · Second message")
    .waitFor();
  // Closing the actual terminal must not prevent read-only recovery or silently resend.
  await p.evaluate(() => {
    const data = JSON.parse(sessionStorage.getItem("agent-team-fixture"));
    const messages = data.data.threads[0].messages;
    sessionStorage.setItem(
      "bot-finished",
      messages[0].deliveries[0].target.pane.tab,
    );
    delete messages[0].deliveries[0].turn;
    const failed = structuredClone(messages[1]);
    failed.id = crypto.randomUUID();
    failed.body = "Send rejected";
    failed.at++;
    const row = failed.deliveries[0];
    row.id = crypto.randomUUID();
    row.state = "failed";
    row.warning = "Target changed";
    delete row.target;
    delete row.turn;
    messages.push(failed);
    sessionStorage.setItem("agent-team-fixture", JSON.stringify(data));
    sessionStorage.removeItem("bot-remote-tabs");
  });
  await p.reload();
  await nav("Review");
  await click("对话");
  await main.getByText("Saved reply · Remote terminal").waitFor();
  await main.getByText("Saved reply · Second message").waitFor();
  assert.equal(await main.getByRole("alert").count(), 0);
  await click("重新编辑");
  assert.equal(await remoteInput.inputValue(), "Send rejected");
  await remoteInput.fill("Keep this draft");
  await remoteInput.press("Enter");
  await click("转到新会话");
  assert.equal(await remoteInput.inputValue(), "Keep this draft");
  assert.equal(
    await p.evaluate(
      () =>
        JSON.parse(sessionStorage.getItem("agent-team-fixture")).data.threads[0]
          .messages.length,
    ),
    3,
  );
  await remoteInput.fill("");
  await p.evaluate(() => sessionStorage.removeItem("bot-finished"));
  await click("返回");
  await nav("Review");
  // No implicit broadcast, and a handoff cannot expand its audience.
  await click("新建群聊");
  await main.locator(".at-row").filter({ hasText: "Coco" }).click();
  await main.locator(".at-row").filter({ hasText: "Review" }).click();
  await click("保存");
  await choose("执行项目", /demo-api/);
  await verify(
    side.locator('.bot-open[aria-current="page"]'),
    "含远程 · build-01",
  );
  await choose("执行模式", /终端托管/);
  await verify(main.locator('button[aria-label="回复方式"]'), "Coco");
  await choose("回复方式", /仅被 @ 时回复/);
  await main.getByLabel("消息", { exact: true }).fill("Just a note");
  await click("保存");
  await verify(main, "Just a note");
  await click("改由 Coco 默认回复");
  await main
    .locator('button[aria-label="回复方式"]')
    .getByText("Coco")
    .waitFor();
  await main.getByLabel("消息", { exact: true }).fill("@all status");
  await click("预览发送");
  await click("确认发送 · 2");
  await l(".at-result").last().waitFor();
  assert.equal(await l(".at-result").count(), 2);
  await btn("读取最新回复").last().click();
  await verify(main, "Preview · build-01");
  const msg = main.getByLabel("消息", { exact: true });
  await switchMode("终端");
  await choose("终端成员", /Review/);
  await main.locator(".at-terminal .xterm").waitFor();
  await switchMode("聊天");
  await msg.fill("@");
  await msg.press("ArrowDown");
  await msg.press("Enter");
  assert.equal(await msg.inputValue(), "@Review ");
  await msg.fill("@Unknown check");
  assert(await btn("保存").isDisabled());
  await msg.fill("@Coco follow-up");
  await click("预览发送");
  await verify(main, "继续原会话");
  await click("确认发送 · 1");
  await verify(main, "follow-up");
  await msg.fill("@Review follow-up");
  await verify(main.locator(".at-environment"), "build-01");
  assert(!(await main.locator(".at-environment").innerText()).includes("main"));
  await click("预览发送");
  await verify(main, "继续原会话");
  await click("确认发送 · 1");
  await btn("读取最新回复").last().click();
  await verify(main, "Preview · build-01");
  await btn("保存回复摘录").last().click();
  await main.locator(".at-result textarea").last().fill("pass @everyone");
  await main
    .locator(".at-result")
    .last()
    .getByRole("button", { name: "保存", exact: true })
    .click();
  await click("引用并接力");
  await click("预览发送");
  await click("确认发送 · 1");
  await verify(main, "pass @everyone");

  await activity("小队");
  assert(!(await side.innerText()).includes("Coco · Review"));
  // Review an existing execution, then return and accept a separate assignment.
  await nav("AutoTeam");
  await click("关联任务");
  await main.locator("input[type=checkbox]").first().check();
  await click("保存");
  await click("运行记录");
  await btn("查看输出").first().click();
  await verify(main, "128");
  await btn("加入验收").first().click();
  await verify(main, "待验收");
  await verify(tasks.locator("span"), "1");
  await main.locator("textarea").first().fill("verified");
  await click("确认验收并归档");
  await verify(main, "已归档");
  assert.equal(await tasks.locator("span").count(), 0);
  await nav("AutoTeam");
  await click("分派任务");
  await choose("执行项目", /demo-api/);
  await choose("并行只读核验", /Review/);
  await main.getByLabel("消息", { exact: true }).fill("Inspect");
  await click("预览发送");
  await click("确认发送 · 2");
  await verify(main, "执行进度");
  await main.locator("textarea").first().fill("Check twice");
  await click("退回修正");
  await click("预览发送");
  await click("确认发送 · 2");
  await verify(main, "上轮记录");
  await main.locator("textarea").first().fill("Reports OK");
  await click("确认验收并归档");
  await verify(main, "已归档");
  await p.goto(url + "&theme=light&text-size=large");
  await p.setViewportSize({ width: 920, height: 760 });
  await main.waitFor();
  await nav("AutoTeam");
  assert(await main.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
  assert.equal(await l("dialog[open]").count(), 0);
  await activity("聊天");
  await nav("Coco · Review");
  assert(
    await main
      .locator(".at-compose")
      .evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
  );
  await main.getByText("Just a note", { exact: true }).waitFor();
  const stream = main.locator(".at-stream .at-scroll");
  await p.waitForFunction(
    () => document.querySelector(".at-stream .at-scroll")?.scrollTop > 40,
  );
  await stream.hover();
  await p.mouse.wheel(0, -800);

  await main.getByTitle("回到最新消息").click();
  assert(
    await stream.evaluate(
      (e) => e.scrollHeight - e.clientHeight - e.scrollTop < 2,
    ),
  );
  await main.getByTitle("群聊设置", { exact: true }).click();
  await click("解散群聊");
  await click("确认删除");
  await l('.bot-open[title="Coco"][aria-current="page"]').waitFor();
  await tasks.click();
  await side.getByText("AutoTeam").waitFor();
  await nav("Review");
  await click("Bot 设置");
  await click("删除 Bot");
  await click("确认删除");
  await verify(main, "Coco");
  assert.equal(await side.locator(".at-row .at-face").count(), 2);
  await p.reload();
  await side.waitFor();
  assert.equal(await side.locator(".at-row .at-face").count(), 2);
  await p.evaluate(() => sessionStorage.clear());
  await p.goto(
    origin + "/tests/browser/product-preview.html?view=worktree&workspace-chat",
  );
  const entry = l('.bot-open[title="Coco"]');
  const visibleStrip = l(".terminal-tab-strip:visible");
  await visibleStrip.getByRole("tab", { name: "终端 1" }).waitFor();
  const squad = tasks;
  await squad.click();
  await side.getByText("AutoTeam").waitFor();
  await verifyWorkspaceTools();
  await header.getByLabel("Herdr 更多操作").click();
  await p.getByRole("menu").getByText("Herdr 设置", { exact: true }).click();
  await header.getByRole("button", { name: "返回" }).click();
  await side.getByText("AutoTeam").waitFor();
  await header.getByTitle("工作空间", { exact: true }).click();
  await entry.click();
  await message.waitFor();
  await visibleStrip
    .getByRole("tab", { name: "Coco", selected: true })
    .waitFor();
  await choose("执行模式", /终端托管/);
  await message.fill("跨工作区草稿");
  await header.getByTitle("工作空间", { exact: true }).click();
  await visibleStrip
    .getByRole("tab", { name: "终端 1", selected: true })
    .waitFor();
  await entry.click();
  await message.waitFor();
  assert.equal(await message.inputValue(), "跨工作区草稿");
  await message.fill("同步测试");
  await message.press("Enter");
  await main.getByText("同步测试", { exact: true }).waitFor();
  await main
    .getByText("Preview · Terminal output", { exact: true })
    .first()
    .waitFor();
  await switchMode("终端");
  await main.locator(".at-terminal .xterm").waitFor();
  const sent = await p.evaluate(() => {
    const th = JSON.parse(sessionStorage.getItem("agent-team-fixture")).data
      .threads[0];
    const at = th.messages.at(-1).at;
    const turn = th.messages.at(-1).deliveries[0].turn;
    sessionStorage.setItem(
      "agent-session-snapshot",
      JSON.stringify({
        live: true,
        sessionId: "session-1",
        cursor: "1",
        turns: [
          {
            id: "one",
            at,
            body: "",
            progress: "",
            tag: turn,
            status: "done",
            finishedAt: at + 2000,
            answer: "**同步成功**",
          },
          {
            id: "two",
            at: at + 3000,
            body: "TUI 直接发送",
            tag: null,
            progress: "",
            status: "done",
            finishedAt: at + 5000,
            answer: "结果如下\n\n```ts\nconst value = 42;\n```",
          },
        ],
      }),
    );
    return th.messages.length;
  });
  await switchMode("聊天");
  await main.getByText("TUI 直接发送", { exact: true }).waitFor();
  await main
    .locator("strong")
    .filter({ hasText: "同步成功" })
    .first()
    .waitFor();
  await main.locator(".at-code pre").waitFor();
  assert.equal(await main.getByText("同步测试", { exact: true }).count(), 1);
  await main.getByTitle("引用回复", { exact: true }).last().click();
  assert((await message.inputValue()).includes("const value = 42"));
  await main.getByTitle("新会话", { exact: true }).click();
  await visibleStrip
    .getByRole("tab", { name: "新会话", selected: true })
    .waitFor();
  await message.fill("临时草稿");
  await visibleStrip.getByRole("tab", { name: "新会话" }).press("Delete");
  await visibleStrip
    .getByRole("tab", { name: "Coco", selected: true })
    .waitFor();
  assert((await message.inputValue()).includes("const value = 42"));
  const updateLive = (live) =>
    p.evaluate((live) => {
      const key = "agent-session-snapshot";
      const before = JSON.parse(sessionStorage.getItem(key));
      sessionStorage.setItem(key, JSON.stringify({ ...before, live }));
      window.dispatchEvent(new Event("focus"));
    }, live);
  const resume = main.getByRole("button", { name: "转到新会话" });
  await updateLive(false);
  await resume.waitFor();
  assert(await main.locator(".at-send").isDisabled());
  await updateLive(true);
  await resume.waitFor({ state: "hidden" });
  assert(await main.locator(".at-send").isEnabled());
  assert((await message.inputValue()).includes("const value = 42"));
  assert.equal(
    await p.evaluate(
      () =>
        JSON.parse(sessionStorage.getItem("agent-team-fixture")).data.threads[0]
          .messages.length,
    ),
    sent,
  );
  await main.getByTitle("新会话", { exact: true }).click();
  await verify(main.locator('button[aria-label="执行模式"]'), "原生聊天");
  const models = main.getByRole("button", { name: /^选择模型/ });
  const search = p.getByRole("combobox", { name: /搜索模型/ });
  await message.fill("Native request");
  await models.click();
  await search.fill("Sol");
  await search.press("Enter");
  await verify(models, "Sol Low");
  await models.click();
  await p.getByRole("slider", { name: "推理强度" }).press("ArrowRight");
  await click("Fast");
  await p.keyboard.press("Escape");
  await verify(models, "Sol Medium Fast");
  assert.equal(await message.inputValue(), "Native request");
  await message.press("Enter");
  await main.getByText("Partial reply", { exact: true }).waitFor();
  assert.equal(
    await main.getByRole("tab", { name: "终端", exact: true }).count(),
    0,
  );
  await header.getByTitle("工作空间", { exact: true }).click();
  await entry.click();
  await main.getByText("Review sample action").waitFor();
  await click("允许一次");
  await main.getByText("Approved result").waitFor();
  await verify(models, "Sol Medium Fast");
  assert.deepEqual(
    await p.evaluate(
      () =>
        JSON.parse(sessionStorage.getItem("agent-team-fixture")).data.threads[0]
          .messages[0].deliveries[0].choice,
    ),
    {
      tool: "codex",
      model: "sol",
      label: "Sol",
      effort: "medium",
      serviceTier: "priority",
    },
  );
  await message.fill("Second native request");
  await message.press("Enter");
  await click("停止");
  await main.getByText("Stopped result").waitFor();
  await p.evaluate(() => {
    const key = "agent-team-fixture";
    const record = JSON.parse(sessionStorage.getItem(key));
    record.data.threads[0].messages.at(-1).deliveries[0].state = "sending";
    sessionStorage.setItem(key, JSON.stringify(record));
  });
  await p.reload();
  await entry.click();
  await main.getByText("Approved result").waitFor();
  await main.getByText("Stopped result").waitFor();
  assert.equal(
    await p.evaluate(
      () =>
        Object.keys(sessionStorage).filter((k) => k.startsWith("native-"))
          .length,
    ),
    2,
  );
  await p.waitForFunction(
    () =>
      JSON.parse(
        sessionStorage.getItem("agent-team-fixture"),
      ).data.threads[0].messages.at(-1).deliveries[0].state === "sent",
  );
  // An ordinary post wakes the first picked member, even when the directory lists Coco first.
  await p.evaluate(() => sessionStorage.clear());
  await p.goto(url);
  await nav("新建 Bot");
  await p.getByLabel("名称", { exact: true }).fill("Reviewer");
  await p.getByLabel("职责与工作方式").fill("Review");
  await click("保存");
  await click("新建群聊");
  for (const name of ["Reviewer", "Coco"])
    await main.locator(".at-row").filter({ hasText: name }).click();
  await click("保存");
  await message.fill("都能发言吗");
  await message.press("Enter");
  await main.getByText("Partial reply", { exact: true }).waitFor();
  const roomPosts = () =>
    p.evaluate(() =>
      JSON.parse(
        sessionStorage.getItem("agent-team-fixture"),
      ).data.threads[0].messages.map((m) => m.deliveries.map((d) => d.name)),
    );
  assert.deepEqual(await roomPosts(), [["Reviewer"]]);
  await click("允许一次");
  await main.getByText("Approved result").waitFor();
  await message.fill("@Coco 你好");
  await verify(main.locator('button[aria-label="回复方式"]'), "Coco 回复");
  await message.press("Enter");
  await main.getByText("Partial reply", { exact: true }).waitFor();
  assert.deepEqual(await roomPosts(), [["Reviewer"], ["Coco"]]);
  await click("停止");
  await main.getByText("Stopped result").waitFor();
  await message.fill("继续");
  await main.getByTitle("引用回复", { exact: true }).last().click();
  assert((await message.inputValue()).endsWith("@Coco 继续"));
  await message.fill("");
  await choose("回复方式", /全员回复/);
  await message.fill("现在呢");
  await click("预览发送");
  await click("确认发送 · 2");
  await main.getByText("Partial reply", { exact: true }).last().waitFor();
  assert.deepEqual(await roomPosts(), [
    ["Reviewer"],
    ["Coco"],
    ["Reviewer", "Coco"],
  ]);
  // Handshake failures leave the draft intact. Switching to HC never submits it.
  await p.evaluate(() => sessionStorage.clear());
  await p.goto(url);
  await nav("Coco");
  await click("Bot 设置");
  await choose("执行工具", /OpenCode/);
  await click("检测接入能力 · ACP");
  await main.getByText("连接正常，支持恢复会话").waitFor();
  await click("保存");
  await click("对话");
  await p.evaluate(() => sessionStorage.setItem("agent-probe", "timeout"));
  await message.fill("Do not resend");
  await message.press("Enter");
  await main.getByText(/检测超时/).waitFor();
  assert.equal(await message.inputValue(), "Do not resend");
  await choose("执行模式", /终端托管/);
  await btn("启动终端").waitFor();
  assert.equal(
    await p.evaluate(
      () =>
        JSON.parse(sessionStorage.getItem("agent-team-fixture")).data.threads
          .length,
    ),
    0,
  );
  await click("启动终端");
  await main.locator(".at-terminal .xterm").waitFor();
  const record = await p.evaluate(
    () =>
      JSON.parse(sessionStorage.getItem("agent-team-fixture")).data.threads[0],
  );
  assert.equal(record.messages.length, 1);
  assert(record.messages[0].terminalOnly && !record.native);
  assert(!JSON.stringify(record).includes("Do not resend"));
  assert.deepEqual(errors, []);
} finally {
  await b.close();
}
