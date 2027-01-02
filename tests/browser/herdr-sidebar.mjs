// Run against Vite (AGENT_HUB_PREVIEW_URL, default :1420) and proxy :3456. Synthetic IPC only.
import assert from "node:assert/strict";
const previewUrl = process.env.AGENT_HUB_PREVIEW_URL ?? "http://127.0.0.1:1420";
async function request(path, body) {
  return (
    await fetch(`http://localhost:3456${path}`, {
      method: body === undefined ? "GET" : "POST",
      body,
    })
  ).json();
}
const { targetId } = await request(
  "/new",
  `${previewUrl}/tests/browser/herdr-sidebar-host.html`,
);
async function evaluate(code) {
  const r = await request(
    `/eval?target=${targetId}`,
    `(()=>{try{return eval(${JSON.stringify(code)})}catch(error){return {previewError:String(error),code:${JSON.stringify(code)}}}})()`,
  );
  assert.ok(!r.error && !r.value?.previewError, JSON.stringify(r));
  return r.value;
}
async function until(code) {
  for (let n = 0; n < 100; n++) {
    if (await evaluate(code)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Not ready: ${code}`);
}
const d = "document.querySelector('#preview').contentDocument";
const click = async (code) =>
  evaluate(`(()=>{const d=${d};${code};return true})()`);
try {
  for (const [theme, language, size] of [
    ["dark", "zh", "default"],
    ["light", "en", "xlarge"],
  ]) {
    const src = `/tests/browser/herdr-sidebar.html?shared-worktrees&theme=${theme}&language=${language}&text-size=${size}`;
    const parent = '[data-herdr-workspace-group="hc:space/demo"]';
    const child = '[data-herdr-workspace="hc:space/work-issue"]';
    await until(
      `(()=>{const f=document.querySelector('#preview');if(!f)return false;if(f.getAttribute('src')!==${JSON.stringify(src)}){f.src=${JSON.stringify(src)};return false}return f.contentDocument?.location.search===${JSON.stringify(src.slice(src.indexOf("?")))}&&!!f.contentDocument.querySelector(${JSON.stringify(parent + " " + child)})})()`,
    );
    assert.deepEqual(
      await evaluate(`(()=>{const d=${d},p=d.querySelector(${JSON.stringify(parent)}),c=p.querySelector(${JSON.stringify(child)});return {
        indented:c.getBoundingClientRect().left>p.getBoundingClientRect().left,
        branch:c.querySelector('[data-herdr-branch]').textContent,
        connector:!!c.querySelector('[data-herdr-connector]'),
        topLevel:!!d.querySelector('[data-herdr-workspace-group="hc:space/work-issue"]')
      }})()`),
      {
        indented: true,
        branch: "fix/issue-macos",
        connector: true,
        topLevel: false,
      },
    );
    const sidebar = `${d}.querySelector('aside')`;
    assert.equal(
      await evaluate(
        `(()=>{const a=${sidebar};return [...a.querySelectorAll('[role="tab"]')].every(t=>t.getBoundingClientRect().right<=a.getBoundingClientRect().right)})()`,
      ),
      true,
    );
    const agentTab = `${sidebar}.querySelector('[role="tab"][aria-controls$="panel-agents"]')`;
    assert.deepEqual(
      await evaluate(
        `[...${agentTab}.querySelectorAll('[data-agent-reminder]')].map(b=>[b.dataset.agentReminder,b.textContent.trim()])`,
      ),
      [
        ["pending", "3"],
        ["completed", "3"],
      ],
    );
    await click(
      `d.querySelector('aside [role="tab"][aria-controls$="panel-agents"]').click()`,
    );
    await until(
      `${sidebar}.querySelector('[role="tabpanel"][id$="panel-workspaces"]').getClientRects().length===0&&${sidebar}.querySelector('[role="tabpanel"][id$="panel-agents"]').getBoundingClientRect().height>500`,
    );
    const states =
      language === "zh"
        ? ["等待输入", "已完成", "工作中", "空闲"]
        : ["Needs input", "Done", "Working", "Idle"];
    assert.deepEqual(
      await evaluate(`(()=>{const d=${d},view=d.defaultView;
        return ${JSON.stringify(states)}.map(label=>{
          const mark=d.querySelector('[data-herdr-item] [role="img"][aria-label="'+label+'"]');
          if (!mark) return false;
          const before=mark.getBoundingClientRect().right;
          const row=mark.closest('button');
          row.focus();
          const actions=row.nextElementSibling;
          return view.getComputedStyle(mark).visibility==='visible' &&
            mark.getBoundingClientRect().right===before &&
            row.parentElement.querySelectorAll('button').length===2 &&
            view.getComputedStyle(actions).pointerEvents==='auto' &&
            actions.getBoundingClientRect().right < mark.getBoundingClientRect().left;
        });
      })()`),
      states.map(() => true),
    );
    const agentPanel = `${sidebar}.querySelector('[id$="panel-agents"]')`;
    const pinned = language === "zh" ? "已置顶" : "Pinned";
    const idleRow = `d.querySelector('[data-herdr-item] [role="img"][aria-label="${states[3]}"]').closest('button')`;
    const pinButton = `${idleRow}.nextElementSibling`;
    await click(`${pinButton}.focus();${pinButton}.click()`);
    await until(
      `${agentPanel}.querySelector('h3')?.textContent === ${JSON.stringify(pinned + "1")}`,
    );
    assert.equal(
      await evaluate(`${d}.activeElement.title`),
      language === "zh" ? "取消置顶" : "Unpin",
    );
    await click(`d.activeElement.click()`);
    await until(
      `${agentPanel}.querySelector('h3')?.textContent !== ${JSON.stringify(pinned + "1")}`,
    );
    assert.equal(await evaluate(`${d}.defaultView.previewOpenCalls.length`), 0);
    const reminder = await evaluate(
      `${sidebar}.querySelector('[role="tablist"] [role="status"]').textContent`,
    );
    assert.ok(
      reminder.includes(language === "zh" ? "需要处理" : "need attention"),
    );
    assert.ok(reminder.includes(language === "zh" ? "尚未查看" : "to review"));
    await click(
      `d.querySelector('aside [role="tab"][aria-controls$="panel-workspaces"]').click()`,
    );
    await until(
      `${sidebar}.querySelector('[role="tabpanel"][id$="panel-agents"]').getClientRects().length===0`,
    );
    await click(`d.querySelector(${JSON.stringify(child)}).click()`);
    await until(
      `${d}.defaultView.previewOpenCalls.some(c=>c.command==='herdr_open'&&c.args.workspaceId==='hc:space/work-issue')`,
    );
    await click(
      `d.querySelector(${JSON.stringify(parent + " button[aria-expanded]:not([aria-haspopup])")}).click()`,
    );
    await until(`!${d}.querySelector(${JSON.stringify(child)})`);
    await click(
      `d.querySelector(${JSON.stringify(parent + " button[aria-expanded]:not([aria-haspopup])")}).click()`,
    );
    await until(`!!${d}.querySelector(${JSON.stringify(child)})`);
    if (theme === "dark")
      await request(
        `/screenshot?target=${targetId}&file=/tmp/agenthub-herdr-shared-worktrees.png`,
      );
    console.log(
      `PASS ${theme} ${language} ${size}: shared worktree hierarchy, branch, open and collapse`,
    );
  }
  for (const theme of ["dark", "light"]) {
    const src = `/tests/browser/herdr-sidebar.html?shared-tabs&language=en&theme=${theme}&text-size=xlarge`;
    const space = '[data-herdr-workspace="hc:space/demo"]';
    const terminalTabs = 'main .terminal-tab-strip [role="tab"]';
    await until(
      `(()=>{const f=document.querySelector('#preview');if(!f)return false;f.style.width='960px';if(f.getAttribute('src')!==${JSON.stringify(src)}){f.src=${JSON.stringify(src)};return false}return !!f.contentDocument?.querySelector(${JSON.stringify(space)})})()`,
    );
    await click(`d.querySelector(${JSON.stringify(space)}).click()`);
    await until(
      `[...${d}.querySelectorAll(${JSON.stringify(terminalTabs)})].some(b=>b.title==='Review')`,
    );
    assert.equal(
      await evaluate(
        `${d}.querySelector('aside [role="group"][aria-label="Tabs"]') === null`,
      ),
      true,
    );
    await click(
      `d.querySelector(${JSON.stringify(terminalTabs + '[title="Review"]')}).click()`,
    );
    await until(
      `${d}.querySelector('main [role="tab"][aria-selected="true"]')?.title==='Review'`,
    );
    assert.equal(
      await evaluate(
        `[...${d}.querySelectorAll(${JSON.stringify(terminalTabs)})].filter(b=>b.title==='Review').length`,
      ),
      1,
    );
    assert.deepEqual(
      await evaluate(
        `[...${d}.querySelectorAll(${JSON.stringify(terminalTabs)})].map(b=>b.title)`,
      ),
      ["development", "Review", "Audit", "Release"],
    );
    assert.equal(
      await evaluate(`${d}.querySelectorAll('[data-terminal-pane]').length`),
      5,
    );
    assert.equal(
      await evaluate(
        `${d}.querySelectorAll('aside button[data-herdr-item][title*="test-"], aside button[data-herdr-item][title$=" · codex-1"], aside button[data-herdr-item][title="codex-1"]').length`,
      ),
      4,
    );
    await click(
      `d.querySelector('aside [role="tab"][aria-controls$="panel-agents"]').click()`,
    );
    const opensBeforeAgentClick = await evaluate(
      `${d}.defaultView.previewOpenCalls.length`,
    );
    await click(
      "d.querySelector('aside button[data-herdr-item][title*=test-fix]').click()",
    );
    await until(
      `${d}.querySelector('main [role="tab"][aria-selected="true"]')?.title==='development'`,
    );
    await until(
      `['MR !101 · CI verification','MR !102 · Repair'].every(title=>[...${d}.querySelectorAll('[data-terminal-pane-title]')].some(el=>el.textContent===title&&el.getClientRects().length>0))`,
    );
    const selectedAgent = `${d}.querySelector('aside [id$="panel-agents"] button[data-herdr-item][aria-pressed="true"]')`;
    await until(`${selectedAgent}?.title.includes('test-fix')`);
    assert.equal(
      await evaluate(`${d}.defaultView.previewOpenCalls.length`),
      opensBeforeAgentClick,
      "Selecting a known Core Agent uses the current snapshot",
    );
    assert.ok(
      await evaluate(
        `parseFloat(${d}.defaultView.getComputedStyle(${selectedAgent}, '::before').width) > 0`,
      ),
    );
    const assertPaneHighlight = async (selectedTitle, otherTitle) => {
      const styles = await evaluate(`(() => {
        const d = ${d};
        return ${JSON.stringify([selectedTitle, otherTitle])}.map(name => {
          const title = [...d.querySelectorAll('[data-terminal-pane-title]')].find(el => el.textContent === name);
          const pane = title.closest('[data-terminal-pane]');
          const style = el => d.defaultView.getComputedStyle(el);
          const veil = d.defaultView.getComputedStyle(pane, '::after');
          return {
            border: style(pane).borderTopColor,
            background: style(title).backgroundColor,
            text: style(title).color,
            veil: veil.content !== 'none' && veil.opacity === '0.15' && veil.pointerEvents === 'none',
          };
        });
      })()`);
      const [selected, other] = styles;
      assert.notEqual(selected.border, other.border);
      assert.notEqual(selected.background, other.background);
      assert.notEqual(selected.text, other.text);
      assert.equal(selected.veil, false);
      assert.equal(other.veil, true);
    };
    await assertPaneHighlight("MR !102 · Repair", "MR !101 · CI verification");
    const clickPane = async (title, surface) => {
      const { x, y } = await evaluate(`(() => {
        const frame = document.querySelector('#preview').getBoundingClientRect();
        const title = [...${d}.querySelectorAll('[data-terminal-pane-title]')]
          .find(el => el.textContent === ${JSON.stringify(title)});
        const target = ${surface} ? title.closest('[data-terminal-pane]').querySelector('.xterm-screen') : title;
        const rect = target.getBoundingClientRect();
        return { x: Math.round(frame.left + rect.left + rect.width / 2), y: Math.round(frame.top + rect.top + rect.height / 2) };
      })()`);
      const result = await request(`/clickXY?target=${targetId}&x=${x}&y=${y}`);
      assert.ok(!result.error, JSON.stringify(result));
    };
    await clickPane("MR !101 · CI verification", false);
    await until(`${selectedAgent}?.title.includes('codex-1')`);
    await assertPaneHighlight("MR !101 · CI verification", "MR !102 · Repair");
    await clickPane("MR !102 · Repair", true);
    await until(`${selectedAgent}?.title.includes('test-fix')`);
    await click(
      `d.querySelector('main nav button[aria-label="Zoom pane"]').click()`,
    );
    await until(
      `!!${d}.querySelector('main nav button[aria-label="Restore pane"]')`,
    );
    assert.equal(
      await evaluate(`(() => {
        const d = ${d};
        const title = [...d.querySelectorAll('[data-terminal-pane-title]')].find(el => el.textContent === 'MR !102 · Repair');
        const pane = title.closest('[data-terminal-pane]');
        return d.defaultView.getComputedStyle(pane, '::after').content;
      })()`),
      "none",
    );
    await click(
      `d.querySelector('main nav button[aria-label="Restore pane"]').click()`,
    );
    await click(
      `d.querySelector(${JSON.stringify(terminalTabs + '[title="Review"]')}).click()`,
    );
    await until(`!${selectedAgent}`);
    await click(
      `d.querySelector(${JSON.stringify(terminalTabs + '[title="Audit"]')}).click()`,
    );
    await until(`${selectedAgent}?.title.includes('test-audit')`);
    assert.equal(
      await evaluate(`${d}.querySelectorAll('[data-terminal-pane]').length`),
      5,
    );
    console.log(
      `PASS ${theme}: shared tabs in the terminal, titles and viewer reuse`,
    );
  }
  const reorderPage =
    "/tests/browser/herdr-sidebar.html?shared-reorder&language=en";
  const first = '[data-herdr-workspace="hc:space/demo"]';
  const second = '[data-herdr-workspace="hc:space/work-issue"]';
  await click(
    `document.querySelector('#preview').src=${JSON.stringify(reorderPage)}`,
  );
  await until(`!!${d}.querySelector(${JSON.stringify(second)})`);
  await click(`d.querySelector(${JSON.stringify(first)}).click()`);
  await until(
    `${d}.defaultView.previewOpenCalls.some(c=>c.command==='herdr_open'&&c.args.workspaceId==='hc:space/demo')`,
  );
  const opensBeforeDrag = await evaluate(
    `${d}.defaultView.previewOpenCalls.length`,
  );
  const dragShared = async (outside) => {
    const coords = await evaluate(
      `(()=>{const d=${d}; const start=d.querySelector(${JSON.stringify(first)}).getBoundingClientRect(); const target=d.querySelector(${JSON.stringify(second)}).getBoundingClientRect();return {x:start.left+start.width/2, y:start.top+start.height/2, rx:target.left+target.width/2, ry:target.top+target.height/2}})()`,
    );
    const event = (kind, x, y, buttons) =>
      `new d.defaultView.PointerEvent('pointer${kind}',{bubbles:true,pointerId:1,pointerType:'mouse',isPrimary:true,button:0,buttons:${buttons},clientX:${x},clientY:${y}})`;
    await click(
      `d.querySelector(${JSON.stringify(first)}).dispatchEvent(${event("down", coords.x, coords.y, 1)})`,
    );
    await click(`d.dispatchEvent(${event("move", coords.x, coords.y + 7, 1)})`);
    await click(`d.dispatchEvent(${event("move", coords.rx, coords.ry, 1)})`);
    await until(`!!${d}.querySelector('[data-herdr-space-insertion="after"]')`);
    const x = outside ? 600 : coords.rx;
    if (outside) {
      await click(`d.dispatchEvent(${event("move", x, coords.ry, 1)})`);
      await until(`!${d}.querySelector('[data-herdr-space-insertion]')`);
    }
    await click(`d.dispatchEvent(${event("up", x, coords.ry, 0)})`);
  };
  const coreMoves = `${d}.defaultView.previewMenuCalls.filter(c=>c.command==='herdr_manage_space')`;
  await dragShared(true);
  assert.equal(await evaluate(`${coreMoves}.length`), 0);
  await dragShared(false);
  await until(
    `${d}.querySelector('aside [data-herdr-workspace]')?.getAttribute('data-herdr-workspace')==='hc:space/work-issue'`,
  );
  assert.deepEqual(await evaluate(`${coreMoves}.map(c=>c.args.input)`), [
    {
      action: "move",
      workspace_id: "hc:space/demo",
      over_workspace_id: "hc:space/work-issue",
    },
  ]);
  assert.equal(
    await evaluate(`${d}.defaultView.previewOpenCalls.length`),
    opensBeforeDrag,
  );
  console.log(
    "PASS shared Space drag from its row, insertion marker, outside cancellation and Core reorder",
  );
  for (const [width, theme, language, size] of [
    [1440, "dark", "zh", "default"],
    [960, "light", "en", "xlarge"],
    [480, "dark", "zh-TW", "xlarge"],
  ]) {
    const src = `/tests/browser/herdr-sidebar.html?theme=${theme}&language=${language}&text-size=${size}`;
    await until(
      `(()=>{const f=document.querySelector('#preview');if(!f)return false;f.style.width='${width}px';if(f.getAttribute('src')!==${JSON.stringify(src)}){f.src=${JSON.stringify(src)};return false}const loaded=f.contentDocument;if(!loaded||loaded.location.pathname+loaded.location.search!==${JSON.stringify(src)})return false;return loaded.querySelectorAll('[data-herdr-workspace]').length===14})()`,
    );
    assert.equal(
      await evaluate(`${d}.defaultView.previewOpenCalls.length`),
      0,
      "Mounting must not switch Herdr focus",
    );
    assert.equal(
      await evaluate(
        `${d}.defaultView.previewMenuCalls.some(c=>c.command==='herdr_prepare_session')`,
      ),
      false,
      "Mounting must not prepare Herdr",
    );
    const settingsLabel =
      language === "en"
        ? "Herdr settings"
        : language === "zh"
          ? "Herdr 设置"
          : "Herdr 設定";
    await click(
      `d.querySelector('aside button[aria-label="${language === "en" ? "More Herdr actions" : language === "zh" ? "Herdr 更多操作" : "Herdr 更多操作"}"]').click()`,
    );
    await until(`!!${d}.querySelector('[role="menu"]')`);
    await click(
      `[...d.querySelectorAll('[role="menuitem"]')].find(b=>b.textContent===${JSON.stringify(settingsLabel)}).click()`,
    );
    await until(`!!${d}.querySelector('aside [role="switch"]')`);
    const settings = await evaluate(
      `(()=>{const d=${d},page=d.querySelector('aside section[aria-labelledby]'),r=page.getBoundingClientRect(),a=d.querySelector('aside').getBoundingClientRect(),toggle=page.querySelector('[role="switch"]');return {fullWidth:Math.abs(r.width-a.width)<=2,fullHeight:Math.abs(r.height-a.height)<=2,checked:toggle.getAttribute('aria-checked'),focused:page.contains(d.activeElement),overflow:d.documentElement.scrollWidth>d.defaultView.innerWidth}})()`,
    );
    assert.deepEqual(settings, {
      fullWidth: true,
      fullHeight: true,
      checked: "false",
      focused: true,
      overflow: false,
    });
    await until(
      `${d}.querySelector('aside').textContent.includes('Herdr Core 0.1.23')`,
    );
    await until(
      `${d}.querySelector('aside').textContent.includes('codex --search')`,
    );
    const updateLabel =
      language === "en"
        ? "Update to 0.1.24"
        : language === "zh"
          ? "更新到 0.1.24"
          : "更新至 0.1.24";
    const updateButton = `[...${d}.querySelectorAll('aside button')].find(b=>b.textContent===${JSON.stringify(updateLabel)})`;
    await until(`!!(${updateButton})`);
    if (width === 1440)
      await request(
        `/screenshot?target=${targetId}&file=/tmp/agenthub-herdr-settings.png`,
      );
    assert.equal(
      await evaluate(
        `${d}.defaultView.previewMenuCalls.some(c=>c.command==='herdr_update')`,
      ),
      false,
    );
    await evaluate(`(${updateButton}).click()`);
    await until(
      `${d}.querySelector('aside').textContent.includes('Herdr Core 0.1.24')`,
    );
    assert.equal(
      await evaluate(
        `${d}.defaultView.previewMenuCalls.find(c=>c.command==='herdr_update').args.checkedVersion`,
      ),
      "0.1.24",
    );
    const checkLabel =
      language === "en"
        ? "Check updates"
        : language === "zh"
          ? "检查更新"
          : "檢查更新";
    const checkButton = `[...${d}.querySelectorAll('aside button')].find(b=>b.textContent===${JSON.stringify(checkLabel)})`;
    await evaluate(`(${checkButton}).click()`);
    const coreSection = `(${checkButton}).closest('section')`;
    await until(`!!${coreSection}.querySelector('time')`);
    assert.equal(
      await evaluate(`(() => {
        const section = ${coreSection};
        const bounds = section.getBoundingClientRect();
        const heading = section.querySelector('h3').getBoundingClientRect();
        const check = (${checkButton}).getBoundingClientRect();
        const status = section.querySelector('[role="status"] span').getBoundingClientRect();
        const time = section.querySelector('time').getBoundingClientRect();
        return heading.top < check.bottom && heading.bottom > check.top &&
          Math.abs(status.top - time.top) <= 1 && status.top >= check.bottom &&
          Math.max(check.right, time.right) <= bounds.right + 1;
      })()`),
      true,
      "The installed Core version and check action occupy the first row, with status and check time below",
    );
    await click(`d.querySelector('aside [role="switch"]').click()`);
    await until(
      `${d}.defaultView.sessionStorage.getItem('preview:herdr-follow-project')==='true'`,
    );
    await click(`d.querySelector('aside [role="switch"]').click()`);
    await until(
      `${d}.defaultView.sessionStorage.getItem('preview:herdr-follow-project')==='false'`,
    );
    await click(
      `d.querySelector('aside section[aria-labelledby] header button').click()`,
    );
    console.log(
      `PASS ${width}px ${theme} ${language} ${size}: full-sidebar settings, default off, saved toggle and back navigation`,
    );
    const branchRow = await evaluate(
      `(()=>{const d=${d},row=d.querySelector('[data-herdr-workspace="w2"]'),directory=row.querySelector('[data-herdr-directory]'),branch=row.querySelector('[data-herdr-branch]'),connector=row.querySelector('[data-herdr-connector]'),rowRect=row.getBoundingClientRect(),directoryRect=directory.getBoundingClientRect(),branchRect=branch.getBoundingClientRect(),connectorRect=connector.getBoundingClientRect();return {directory:directory.textContent,branch:branch.textContent,title:row.title,label:row.getAttribute('aria-label'),singleLine:Math.abs(branchRect.top-directoryRect.top)<=1,withinRow:directoryRect.right<=rowRect.right&&branchRect.right<=rowRect.right,indent:rowRect.left>d.querySelector('[data-herdr-workspace="w1"]').getBoundingClientRect().left, iconBeforeLabel:connectorRect.right<=directoryRect.left}})()`,
    );
    assert.deepEqual(branchRow, {
      directory: "work-issue",
      branch: "fix/issue-macos",
      title: "/projects/demo-work-issue\nfix/issue-macos",
      label: "work-issue fix/issue-macos",
      singleLine: true,
      withinRow: true,
      indent: true,
      iconBeforeLabel: true,
    });
    // Open at the viewport edge: the real portal must fit at every text scale.
    await click(
      `d.querySelector('[data-herdr-workspace="w1"]').dispatchEvent(new d.defaultView.MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:d.defaultView.innerWidth-2,clientY:d.defaultView.innerHeight-2}))`,
    );
    await until(`!!${d}.querySelector('[role="menu"]')`);
    if (width === 1440)
      await request(
        `/screenshot?target=${targetId}&file=/tmp/agenthub-herdr-workspace-menu.png`,
      );
    const menu = await evaluate(
      `(()=>{const d=${d},m=d.querySelector('[role="menu"]'),r=m.getBoundingClientRect();return {items:[...m.querySelectorAll('[role="menuitem"]')].map(b=>({label:b.textContent,disabled:b.disabled})),separators:m.querySelectorAll('[role="separator"]').length,left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:d.defaultView.innerWidth,height:d.defaultView.innerHeight,focused:m.contains(d.activeElement)}})()`,
    );
    assert.equal(menu.items.length, 6, JSON.stringify(menu));
    assert.equal(
      menu.items.some((item) => item.disabled),
      false,
      JSON.stringify(menu),
    );
    assert.equal(menu.separators, 1);
    assert.equal(menu.focused, true);
    assert.ok(
      menu.left >= 0 &&
        menu.top >= 0 &&
        menu.right <= menu.width &&
        menu.bottom <= menu.height,
      JSON.stringify(menu),
    );
    assert.ok(
      menu.items.every(
        (item) => !/^(herdr|fileTree|common|git)\./.test(item.label),
      ),
    );
    await click(
      `const m=d.querySelector('[role="menu"]');m.dispatchEvent(new d.defaultView.KeyboardEvent('keydown',{key:'End',bubbles:true}))`,
    );
    assert.equal(
      await evaluate(
        `(()=>{const d=${d};return d.activeElement === [...d.querySelectorAll('[role="menuitem"]')].at(-1)})()`,
      ),
      true,
    );
    await click(`d.activeElement.click()`);
    await until(
      `${d}.defaultView.previewMenuCalls.some(c=>c.command==='plugin:clipboard-manager|write_text'&&c.args.text==='main')`,
    );
    await until(`!${d}.querySelector('[role="menu"]')`);
    assert.equal(
      await evaluate(`${d}.activeElement.getAttribute('data-herdr-workspace')`),
      "w1",
    );
    await click(
      `d.querySelector('[data-herdr-workspace="w1"]').dispatchEvent(new d.defaultView.KeyboardEvent('keydown',{key:'F10',shiftKey:true,bubbles:true}))`,
    );
    await until(`!!${d}.querySelector('[role="menu"]')`);
    await click(
      `d.querySelector('[role="menu"]').dispatchEvent(new d.defaultView.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`,
    );
    await until(`!${d}.querySelector('[role="menu"]')`);
    await click(
      `d.querySelector('[data-herdr-workspace="w1"]').dispatchEvent(new d.defaultView.KeyboardEvent('keydown',{key:'ContextMenu',bubbles:true}))`,
    );
    await until(`!!${d}.querySelector('[role="menu"]')`);
    await click(`d.querySelectorAll('[role="menuitem"]')[3].click()`);
    await until(
      `${d}.defaultView.previewMenuCalls.some(c=>c.command==='plugin:clipboard-manager|write_text'&&c.args.text==='.')`,
    );
    console.log(
      `PASS ${width}px ${theme} ${language} ${size}: project context menu grouping, edge bounds, copy relative path/branch and focus restoration`,
    );
    const openCalls = `${d}.defaultView.previewOpenCalls`;
    const beforeRepeat = await evaluate(`${openCalls}.length`);
    await click(`d.querySelector('[data-herdr-workspace="w1"]').click()`);
    await until(`${openCalls}.length===${beforeRepeat + 1}`);
    await click(`d.querySelector('[data-herdr-workspace="w2"]').click()`);
    await until(`${openCalls}.length===${beforeRepeat + 2}`);
    await until(
      `!!${d}.querySelector('nav button[aria-label="${language === "en" ? "Copy output" : language === "zh" ? "复制输出" : "複製輸出"}"]')`,
    );
    const newLabel =
      language === "en"
        ? "New Agent"
        : language === "zh"
          ? "新建 Agent"
          : "新增 Agent";
    await click(
      `d.querySelector('aside button[aria-label="${language === "en" ? "More Herdr actions" : "Herdr 更多操作"}"]').click()`,
    );
    await until(`!!${d}.querySelector('[role="menu"]')`);
    assert.equal(
      await evaluate(
        `[...${d}.querySelectorAll('[role="menuitem"]')].some(item=>item.textContent===${JSON.stringify(newLabel)})`,
      ),
      false,
      "The Herdr action menu does not offer a separate Agent creation flow",
    );
    await click(
      `d.activeElement.dispatchEvent(new d.defaultView.KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`,
    );
    await until(`!${d}.querySelector('[role="menu"]')`);
    await click(
      `const first=d.querySelector('[data-herdr-workspace]');first.focus();first.dispatchEvent(new d.defaultView.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true}))`,
    );
    assert.equal(
      await evaluate(`${d}.activeElement.getAttribute('data-herdr-workspace')`),
      "w2",
    );
    assert.equal(
      await evaluate(
        `${d}.querySelector('aside [role="tab"][aria-controls$="panel-workspaces"]').getAttribute('aria-selected')`,
      ),
      "true",
    );
    console.log(
      `PASS ${width}px ${theme} ${language} ${size}: compact Core updates, sidebar actions and keyboard navigation`,
    );
    if (width === 1440)
      await request(
        `/screenshot?target=${targetId}&file=/tmp/agent-hub-herdr-preview.png`,
      );
  }
  const workspaceIds = `(()=>{const d=${d};return [...d.querySelectorAll('[data-herdr-workspace]')].map(row=>row.getAttribute('data-herdr-workspace')).slice(0,3).join(',')})()`;
  await until(
    `(()=>{const d=${d},handle=d.querySelector('[data-herdr-workspace-drag="w3"]');return !!handle&&handle.getAttribute('aria-disabled')!=='true'})()`,
  );
  assert.equal(await evaluate(workspaceIds), "w1,w2,w3");
  const drag = await evaluate(`(()=>{
    const d=${d};
    const source=d.querySelector('[data-herdr-workspace-drag="w3"]').getBoundingClientRect();
    const target=d.querySelector('[data-herdr-workspace-group="w1"]').getBoundingClientRect();
    return {
      start:{x:source.left+source.width/2,y:source.top+source.height/2},
      end:{x:target.left+target.width/2,y:target.top+target.height/2}
    };
  })()`);
  const pointer =
    "bubbles:true,pointerId:1,pointerType:'mouse',isPrimary:true,button:0";
  await click(
    `d.querySelector('[data-herdr-workspace-drag="w3"]').dispatchEvent(new d.defaultView.PointerEvent('pointerdown',{${pointer},buttons:1,clientX:${drag.start.x},clientY:${drag.start.y}}))`,
  );
  await new Promise((resolve) => setTimeout(resolve, 20));
  for (let step = 1; step <= 8; step++) {
    const x = drag.start.x + ((drag.end.x - drag.start.x) * step) / 8;
    const y = drag.start.y + ((drag.end.y - drag.start.y) * step) / 8;
    await click(
      `d.dispatchEvent(new d.defaultView.PointerEvent('pointermove',{${pointer},buttons:1,clientX:${x},clientY:${y}}))`,
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  await click(
    `d.dispatchEvent(new d.defaultView.PointerEvent('pointerup',{${pointer},buttons:0,clientX:${drag.end.x},clientY:${drag.end.y}}))`,
  );
  await until(`${workspaceIds}==='w3,w1,w2'`);
  assert.equal(
    await evaluate(
      `${d}.defaultView.sessionStorage.getItem('preview:herdr-workspace-order')?.includes('w3')`,
    ),
    true,
  );
  await click(`d.defaultView.location.reload()`);
  await until(
    `(()=>{const d=${d};return d.querySelectorAll('[data-herdr-workspace]').length===14&&${workspaceIds}==='w3,w1,w2'})()`,
  );
  console.log(
    "PASS pointer drag: root workspace order persisted after reload and linked worktree followed its parent",
  );
  await click("d.defaultView.focus()");
  await until(
    `(()=>{const d=${d},handle=d.querySelector('[data-herdr-workspace-drag="w3"]');return !!handle&&handle.getAttribute('aria-disabled')!=='true'})()`,
  );
  await click(
    `d.querySelector('[data-herdr-workspace-drag="w3"]').focus({preventScroll:true})`,
  );
  await until(
    `${d}.activeElement?.getAttribute('data-herdr-workspace-drag')==='w3'`,
  );
  for (const [key, code] of [
    [" ", "Space"],
    ["ArrowDown", "ArrowDown"],
  ]) {
    await click(
      `d.activeElement.dispatchEvent(new d.defaultView.KeyboardEvent('keydown',{key:${JSON.stringify(key)},code:${JSON.stringify(code)},bubbles:true,cancelable:true}))`,
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  assert.equal(
    await evaluate(
      `${d}.activeElement.getAttribute('data-herdr-workspace-drag')`,
    ),
    "w3",
  );
  await click(
    `d.activeElement.dispatchEvent(new d.defaultView.KeyboardEvent('keydown',{key:' ',code:'Space',bubbles:true,cancelable:true}))`,
  );
  await until(`${workspaceIds}==='w1,w2,w3'`);
  assert.equal(
    await evaluate(
      `${d}.activeElement.getAttribute('data-herdr-workspace-drag')`,
    ),
    "w3",
  );
  console.log(
    "PASS keyboard drag: arrow keys reorder without list navigation stealing focus",
  );
  const sessionsPage =
    "/tests/browser/herdr-sidebar.html?theme=dark&language=en&text-size=xlarge&mixed-sessions=1";
  await click(
    `const frame=document.querySelector('#preview'); frame.style.width='480px'; frame.src=${JSON.stringify(sessionsPage)}`,
  );
  const sessionPicker = 'aside [role="combobox"][aria-label="Herdr session"]';
  await until(
    `(()=>{ const doc=${d}; return !!doc && doc.querySelector(${JSON.stringify(sessionPicker)})?.title==='HC · default' })()`,
  );
  await click(`d.querySelector('aside').style.width='240px'`);
  const measureSessionLabel = () =>
    evaluate(`(()=>{
    const d=${d}, picker=d.querySelector(${JSON.stringify(sessionPicker)}), label=picker.querySelector('span');
    const aside=picker.closest('aside'), tabs=[...aside.querySelectorAll('[role="tab"]')], row=picker.getBoundingClientRect();
    return {text:label.textContent, title:picker.title, singleRow:tabs.every(t=>Math.abs((t.getBoundingClientRect().top+t.getBoundingClientRect().height/2)-(row.top+row.height/2))<2), fits:tabs.every(t=>t.getBoundingClientRect().right<=aside.getBoundingClientRect().right), refresh:aside.querySelector('[title="Refresh workspaces"]')?.getBoundingClientRect().width>0};
  })()`);
  assert.deepEqual(await measureSessionLabel(), {
    text: "HC · default",
    title: "HC · default",
    singleRow: true,
    fits: true,
    refresh: true,
  });
  await click(`d.querySelector(${JSON.stringify(sessionPicker)}).click()`);
  await until(`!!${d}.querySelector('[role="listbox"]')`);
  await click(
    `[...d.querySelectorAll('[role="option"]')].find(o=>o.textContent==='TUI · default').click()`,
  );
  assert.deepEqual(await measureSessionLabel(), {
    text: "TUI · default",
    title: "TUI · default",
    singleRow: true,
    fits: true,
    refresh: true,
  });
  console.log(
    "PASS narrow HC and TUI headers display the one row with session tooltips and localized refresh action",
  );
  await click(
    `const frame=document.querySelector('#preview'); frame.src='/tests/browser/herdr-sidebar.html?attention&theme=light&language=en&text-size=xlarge'`,
  );
  await until(
    `${d}.location.search.includes('attention')&&!!${d}.querySelector('[role="tab"][aria-controls$="panel-agents"]')`,
  );
  await click(
    `d.querySelector('[role="tab"][aria-controls$="panel-agents"]').click()`,
  );
  const agentPanel = `${d}.querySelector('[role="tabpanel"][id$="panel-agents"]')`;
  await until(
    `!!${agentPanel}.querySelector('[role="img"][aria-label="Needs approval"]')`,
  );
  assert.deepEqual(
    await evaluate(
      `[... ${agentPanel}.querySelectorAll('h3')].slice(0,6).map(h=>h.firstElementChild.textContent)`,
    ),
    [
      "Needs approval",
      "Needs answer",
      "Needs authentication",
      "Error",
      "Needs attention",
      "Needs input",
    ],
  );
  assert.equal(
    await evaluate(
      `(()=>{ const row=${agentPanel}.querySelector('[data-herdr-item][title*="Shared issue title"]'); return !!row?.querySelector('[aria-label="Needs attention"]') && !!row?.querySelector('[aria-label="Working"]') && !row.textContent.includes('Action Required'); })()`,
    ),
    true,
  );
  console.log(
    "PASS Agent list shows attention while Codex still reports working and keeps the shared title",
  );
} finally {
  await request(`/close?target=${targetId}`);
}
