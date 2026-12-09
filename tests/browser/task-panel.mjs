// Synthetic task UI: run Vite on :1420 and the shared web-access proxy on :3456.
// Run: node tests/browser/task-panel.mjs. Set TASK_PREVIEW_ORIGIN to use a different Vite port.
import assert from "node:assert/strict";
const preview = `${process.env.TASK_PREVIEW_ORIGIN ?? "http://127.0.0.1:1420"}/tests/browser/product-preview.html?view=tasks`;
async function request(path, body) {
  const response = await fetch(`http://localhost:3456${path}`, {
    method: body === undefined ? "GET" : "POST",
    body,
  });
  const content = await response.text();
  if (!response.ok) throw new Error(`${path}: ${response.status} ${content}`);
  return content ? JSON.parse(content) : null;
}
const { targetId } = await request("/new", preview);
async function evaluate(code) {
  const result = await request(`/eval?target=${targetId}`, code);
  if (result.error) throw new Error(JSON.stringify(result));
  return result.value;
}
async function until(code) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate(code)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Task preview not ready: ${code}`);
}
const click = (selector) =>
  evaluate(`document.querySelector(${JSON.stringify(selector)}).click();true`);
const clickText = (selector, text) =>
  evaluate(
    `(()=>{const n=[...document.querySelectorAll(${JSON.stringify(selector)})].find(n=>n.textContent.trim()===${JSON.stringify(text)});if(!n)throw new Error('Missing '+${JSON.stringify(text)});n.click();return true})()`,
  );
const chooseProvider = async (label) => {
  await click('[role="combobox"][aria-label="平台"]');
  await clickText('[role="option"]', label);
};
async function assertToolbarLayout(doc = "document") {
  const layout = await evaluate(
    `(()=>{const d=${doc};
      const control=(selector,label)=>d.querySelector(selector+'[aria-label="'+label+'"]');
      const select=label=>control('[role="combobox"]',label);
      const row=[...d.querySelectorAll('tbody tr')].find(row=>row.querySelector('[data-task-title]'));
      const list=row.closest('table').parentElement;
      const center=node=>{const r=node.getBoundingClientRect();return (r.top+r.bottom)/2};
      const sameRow=nodes=>nodes.every(node=>Math.abs(center(node)-center(nodes[0]))<1);
      const separated=nodes=>nodes.slice(1).every((node,index)=>nodes[index].getBoundingClientRect().right<=node.getBoundingClientRect().left);
      const scope=[select('平台'),control('[role="radiogroup"]','任务类型'),select('项目'),control('button','登录账号')];
      const filters=[control('[role="radiogroup"]','远端状态'),select('个人筛选'),control('button','筛选条件'),d.querySelector('input[maxlength="256"]')];
      return {scope:sameRow(scope)&&separated(scope),filters:sameRow(filters)&&separated(filters),ordered:center(scope[0])<center(filters[0]),fits:list.scrollWidth<=list.clientWidth&&scope.at(-1).getBoundingClientRect().right<=d.defaultView.innerWidth,context:row.cells[0].textContent.startsWith('#')&&!!row.cells[1].querySelector('button[aria-label^="在 "]')&&row.cells[1].textContent.includes('未关闭')};
    })()`,
  );
  assert.deepEqual(layout, {
    scope: true,
    filters: true,
    ordered: true,
    fits: true,
    context: true,
  });
}
let savedTaskView;
const savedStarts = new Map();
try {
  await until(
    `!!document.querySelector('[role="combobox"][aria-label="项目"]')`,
  );
  for (const id of ["project-0", "project-1"]) {
    const key = `agent-hub.taskStart:${id}`;
    savedStarts.set(
      key,
      await evaluate(`localStorage.getItem(${JSON.stringify(key)})`),
    );
    await evaluate(`localStorage.removeItem(${JSON.stringify(key)});true`);
  }
  savedTaskView = await evaluate("localStorage.getItem('agent-hub.taskView')");
  await evaluate(
    `localStorage.setItem('agent-hub.taskView',JSON.stringify({provider:'github',projectId:'project-0',filters:{kind:'issue',state:'open',personal:'all',text:'is:issue is:open'}}));true`,
  );
  await request(`/navigate?target=${targetId}`, preview);
  await until(
    `document.querySelector('[role="combobox"][aria-label="平台"]')?.textContent.includes('GitHub')&&document.querySelectorAll('tbody tr').length===3`,
  );
  await click('[role="combobox"][aria-label="平台"]');
  assert.deepEqual(
    await evaluate(
      `Array.from(document.querySelectorAll('[role="option"]')).map(n=>n.textContent.trim())`,
    ),
    ["全部平台", "GitHub", "GitLab"],
  );
  await clickText('[role="option"]', "GitHub");
  await until(
    `document.querySelector('button[aria-label="登录账号"]')?.innerText.includes('@demo')`,
  );
  assert.ok(
    await evaluate(
      `document.querySelector('button[aria-label="登录账号"]').title.includes('GitHub · github.com · @demo')`,
    ),
  );
  await evaluate(
    `document.querySelector('button[aria-label="登录账号"]').focus();true`,
  );
  await click('button[aria-label="登录账号"]');
  await until(
    `document.querySelector('dialog[open]')?.innerText.includes('@demo')`,
  );
  assert.equal(
    await evaluate(
      `!!document.querySelector('section[aria-label="仓库连接"]')`,
    ),
    false,
  );
  await clickText("dialog button", "切换账号");
  await until(
    `document.querySelector('dialog')?.innerText.includes('@reviewer')`,
  );
  await clickText('dialog [role="radio"]', "GitLab");
  await until(
    `document.querySelector('dialog')?.innerText.includes('gitlab.example.invalid · 当前账号')`,
  );
  await clickText("dialog button", "添加账号");
  await until(
    `document.querySelectorAll('dialog [role="combobox"]').length===2`,
  );
  assert.ok(
    await evaluate(
      `document.querySelectorAll('dialog [role="combobox"]')[1].innerText.includes('Auth 登录')`,
    ),
  );
  await evaluate(
    `document.querySelectorAll('dialog [role="combobox"]')[1].click();true`,
  );
  await clickText('dialog [role="option"]', "访问令牌（Token）");
  await until(`!!document.querySelector('dialog input[type="password"]')`);
  await request(
    `/screenshot?target=${targetId}&file=/tmp/agent-hub-platform-accounts-dark.png`,
  );
  // Token sign-in uses synthetic IPC; no actual credentials or CLI authentication changes.
  await evaluate(
    `(()=>{const inputs=document.querySelectorAll('dialog input');const set=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;set.call(inputs[0],'git-secondary.example.invalid');inputs[0].dispatchEvent(new Event('input',{bubbles:true}));set.call(inputs[1],'fixture-token');inputs[1].dispatchEvent(new Event('input',{bubbles:true}));return true})()`,
  );
  await clickText("dialog button", "登录并验证");
  await until(
    `document.querySelector('dialog')?.innerText.includes('git-secondary.example.invalid · 当前账号') && document.querySelector('dialog [role="combobox"]')?.innerText.includes('git-secondary.example.invalid') && !document.querySelector('dialog input[type="password"]') && document.querySelector('dialog').getAttribute('aria-busy') !== 'true'`,
  );
  assert.ok(
    await evaluate(
      `document.querySelector('dialog [role="combobox"]').innerText.includes('git-secondary.example.invalid')`,
    ),
  );
  await click('dialog [role="combobox"]');
  await until(`document.querySelectorAll('dialog [role="option"]').length===3`);
  assert.ok(
    await evaluate(
      `document.querySelector('dialog').contains(document.querySelector('[role="option"]'))`,
    ),
  );
  assert.ok(
    await evaluate(
      `[...document.querySelectorAll('dialog [role="option"]')].at(-1).innerText.includes('gitlab.com · 未登录')`,
    ),
  );
  await clickText('dialog [role="option"]', "gitlab.example.invalid · @demo");
  await until(
    `document.querySelector('dialog')?.innerText.includes('gitlab.example.invalid · 当前账号')`,
  );
  await clickText("dialog button", "添加账号");
  await until(
    `document.querySelectorAll('dialog [role="combobox"]').length===2`,
  );
  await evaluate(
    `document.querySelectorAll('dialog [role="combobox"]')[1].click();true`,
  );
  await clickText('dialog [role="option"]', "Auth 登录");
  await clickText("dialog button", "登录并验证");
  await until(`!!document.querySelector('dialog .terminal-emulator canvas')`);
  await clickText("dialog button", "取消授权");
  await until(
    `!document.querySelector('dialog .terminal-emulator') && !document.querySelector('dialog button[aria-label="关闭"]').disabled`,
  );
  await clickText('dialog [role="radio"]', "GitHub");
  await until(
    `document.querySelector('dialog')?.innerText.includes('@reviewer')`,
  );
  await clickText("dialog button", "添加账号");
  await until(`!!document.querySelector('dialog form')`);
  await clickText("dialog button", "登录并验证");
  await until(
    `document.querySelector('dialog [aria-label="设备授权验证码"]')?.innerText.includes('DEMO-1234')`,
  );
  assert.equal(
    await evaluate(
      `document.querySelector('dialog button[aria-label="关闭"]').disabled`,
    ),
    true,
  );
  await evaluate(
    `document.querySelector('dialog').dispatchEvent(new Event('cancel',{bubbles:true,cancelable:true}));document.querySelector('dialog').click();true`,
  );
  assert.ok(await evaluate(`document.querySelector('dialog').open`));
  await evaluate(
    `(()=>{window.dispatchEvent(new Event('blur'));document.querySelector('dialog').close();Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});window.dispatchEvent(new Event('focus'));delete document.visibilityState;return true})()`,
  );
  assert.ok(
    await evaluate(
      `document.querySelector('dialog').open && document.querySelector('dialog [aria-label="设备授权验证码"]').innerText.includes('DEMO-1234')`,
    ),
  );
  await request(
    `/screenshot?target=${targetId}&file=/tmp/agent-hub-auth-device-flow.png`,
  );
  await clickText("dialog button", "取消授权");
  await until(
    `!document.querySelector('dialog .terminal-emulator') && !document.querySelector('dialog button[aria-label="关闭"]').disabled`,
  );
  await click('dialog button[aria-label="关闭"]');
  assert.equal(
    await evaluate(`document.activeElement?.getAttribute('aria-label')`),
    "登录账号",
  );
  const iconSize = await evaluate(
    `(()=>{const h=document.querySelector('.workbench-activity-bar svg.activity-bar-icon'),other=document.querySelector('.workbench-activity-bar .codicon.activity-bar-icon');const r=h.getBoundingClientRect(),b=h.querySelector('path').getBBox();return {width:r.width,height:r.height,other:other.getBoundingClientRect().width,markWidth:b.width*r.width/h.viewBox.baseVal.width}})()`,
  );
  assert.equal(iconSize.width, iconSize.other, JSON.stringify(iconSize));
  assert.equal(iconSize.height, 24, JSON.stringify(iconSize));
  assert.ok(iconSize.markWidth <= 16, JSON.stringify(iconSize));
  await request(
    `/screenshot?target=${targetId}&file=/tmp/agent-hub-sidebar.png`,
  );
  await assertToolbarLayout();
  const stateGroup = '[role="radiogroup"][aria-label="远端状态"]';
  await until(
    `document.querySelector('${stateGroup}').textContent.includes('未关闭 (3)') && document.querySelector('${stateGroup}').textContent.includes('已关闭 (1)')`,
  );
  await clickText(`${stateGroup} [role="radio"]`, "已关闭 (1)");
  await until(
    `document.querySelector('input[maxlength="256"]').value.includes('is:closed')&&document.querySelectorAll('tbody tr').length===1`,
  );
  const quickFilter = '[role="combobox"][aria-label="个人筛选"]';
  await click(quickFilter);
  assert.deepEqual(
    await evaluate(
      `[...document.querySelectorAll('[role="option"]')].map(n=>n.textContent.trim())`,
    ),
    ["全部任务", "指派给我", "我创建的", "提及我", "最近活动"],
  );
  await clickText('[role="option"]', "提及我");
  await until(
    `document.querySelector('input[maxlength="256"]').value==='is:issue is:closed mentions:@me'`,
  );
  await click(quickFilter);
  await clickText('[role="option"]', "最近活动");
  await until(
    `document.querySelector('input[maxlength="256"]').value==='is:issue updated:>@today-1w sort:updated-desc'`,
  );
  await evaluate(
    `(()=>{const n=document.querySelector('input[maxlength="256"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(n,'is:issue is:open author:demo label:"needs review"');n.dispatchEvent(new Event('input',{bubbles:true}));return true})()`,
  );
  await until(`document.querySelectorAll('tbody tr').length===3`);
  await click('tbody tr button[aria-label^="修改任务"]');
  const githubActions = await evaluate(
    `document.querySelector('[role="menu"]').innerText`,
  );
  for (const action of ["关闭为已完成", "关闭为不计划处理", "作为重复任务关闭"])
    assert.ok(githubActions.includes(action), githubActions);
  await evaluate(
    `document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`,
  );
  await click("tbody [data-task-title]");
  await until(
    `!!document.querySelector('aside textarea[placeholder="添加评论…"]')`,
  );
  const details = await evaluate(
    `(()=>{const a=document.querySelector('aside[aria-label="任务详情"]');return {title:a.querySelector('h2').textContent,body:a.querySelector('article').innerText,comments:a.querySelectorAll('article').length}})()`,
  );
  assert.ok(details.title.includes("#121"), JSON.stringify(details));
  assert.ok(
    details.body.includes("Expected behavior"),
    JSON.stringify(details),
  );
  assert.ok(details.comments >= 2, JSON.stringify(details));
  await request(
    `/screenshot?target=${targetId}&file=/tmp/agent-hub-task-details.png`,
  );
  const taskDetails = 'aside[aria-label="任务详情"]';
  const startIcon = 'button[aria-label="定位到 Agent 启动配置"]';
  const launchForm = 'form[aria-label="Agent 启动配置"]';
  const taskStart = `${taskDetails} ${launchForm}`;
  await until(
    `document.querySelector('${taskStart} button[type="submit"]')?.disabled===false`,
  );
  assert.equal(
    await evaluate(
      `!!document.querySelector('${taskDetails} button[aria-label="在平台打开"]')`,
    ),
    false,
  );
  await click(`${taskDetails} ${startIcon}`);
  assert.equal(
    await evaluate("document.activeElement?.textContent.trim()"),
    "Agent 启动配置",
  );
  const launch = await evaluate(
    `(()=>{const form=document.querySelector('${taskStart}');const prompt=form.querySelector('textarea');return {dialog:!!document.querySelector('dialog[open]'),details:!!form.closest('aside').querySelector('article'),previewOpen:prompt.closest('details').open,prompt:prompt.value,worktree:form.querySelector('input[type="checkbox"]').checked}})()`,
  );
  assert.equal(launch.dialog, false);
  assert.equal(launch.details, true);
  assert.equal(launch.previewOpen, false);
  assert.ok(
    launch.prompt.includes("Expected behavior") &&
      launch.prompt.includes("github.com"),
    JSON.stringify(launch),
  );
  assert.equal(launch.worktree, false);
  await clickText(`${taskStart} summary`, "选择 Skill");
  await until(
    `!!document.querySelector('${taskStart} fieldset input[type="checkbox"]')`,
  );
  const skillName = await evaluate(
    `document.querySelector('${taskStart} fieldset input[type="checkbox"]').closest('label').querySelector('.font-medium').textContent`,
  );
  await click(`${taskStart} fieldset input[type="checkbox"]`);
  await clickText(`${taskStart} summary`, "完整任务提示词");
  await clickText(`${taskStart} summary`, "编辑提示词模板");
  await evaluate(
    `(()=>{const n=document.querySelector('${taskStart} textarea[aria-label="提示词模板"]');Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set.call(n,'Verify issue acceptance and regressions.');n.dispatchEvent(new Event('input',{bubbles:true}));return true})()`,
  );
  await request(
    `/screenshot?target=${targetId}&file=/tmp/agent-hub-task-start.png`,
  );
  await click(`${taskDetails} button[aria-label="返回"]`);
  assert.equal(
    await evaluate(`!!document.querySelector('${taskDetails}')`),
    false,
  );
  await click("tbody [data-task-title]");
  await until(
    `document.querySelector('${taskStart} .agent-delivery-card pre')?.textContent.startsWith('Verify issue acceptance and regressions.')`,
  );
  const savedPrompt = await evaluate(
    `document.querySelector('${taskStart} .agent-delivery-card pre').textContent`,
  );
  assert.ok(savedPrompt.includes(`$${skillName}`));
  assert.ok(!savedPrompt.includes("SKILL.md"));
  await click(`${taskDetails} button[aria-label="返回"]`);
  await chooseProvider("GitLab");
  await until(
    `document.querySelector('[role="combobox"][aria-label="项目"]')?.textContent.includes('全部项目') && !!document.querySelector('tbody tr button[aria-label^="在 GitLab"]')`,
  );
  assert.deepEqual(
    await evaluate(
      `JSON.parse(localStorage.getItem('agent-hub.taskView')).projectIds`,
    ),
    [],
  );
  await click('[role="combobox"][aria-label="项目"]');
  assert.ok(
    await evaluate(
      `![...document.querySelectorAll('[role="option"]')].some(option => option.textContent.trim() === 'demo-web')`,
    ),
  );
  await clickText('[role="option"]', "demo-api");
  await click('[role="combobox"][aria-label="项目"]');
  await chooseProvider("全部平台");
  await click('[role="combobox"][aria-label="项目"]');
  await clickText('[role="option"]', "demo-web");
  await until(`!!document.querySelector('ul[aria-label="已选 2 个项目"]')`);
  const selectedProjects = await evaluate(
    `(()=>{const p=document.querySelector('[role="combobox"][aria-label="项目"]'),list=document.querySelector('ul[aria-label="已选 2 个项目"]');return {title:p.title, sameRow:list.closest('header') === p.closest('header'), names:[...list.children].map(item=>item.innerText)}})()`,
  );
  assert.equal(selectedProjects.title, "demo-web, demo-api");
  assert.equal(selectedProjects.sameRow, true);
  assert.ok(selectedProjects.names.some((name) => name.includes("demo-web")));
  assert.ok(selectedProjects.names.some((name) => name.includes("demo-api")));
  await click('[role="combobox"][aria-label="项目"]');
  await chooseProvider("GitLab");
  await until(
    `document.querySelector('[role="combobox"][aria-label="项目"]')?.textContent.trim() === 'demo-api' && !!document.querySelector('tbody tr button[aria-label^="在 GitLab"]')`,
  );
  assert.deepEqual(
    await evaluate(
      `JSON.parse(localStorage.getItem('agent-hub.taskView')).projectIds`,
    ),
    ["project-1"],
  );
  await click('tbody tr button[aria-label^="修改任务"]');
  const gitlabActions = await evaluate(
    `document.querySelector('[role="menu"]').innerText`,
  );
  assert.ok(
    gitlabActions.includes("未关闭") && gitlabActions.includes("已关闭"),
    gitlabActions,
  );
  assert.ok(!gitlabActions.includes("关闭为已完成"), gitlabActions);
  await evaluate(
    `document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`,
  );
  const gitlabRow = await evaluate(
    "document.querySelector('tbody tr').innerText",
  );
  assert.match(gitlabRow, /优先级 · High/);
  assert.match(gitlabRow, /严重程度 · S2/);
  assert.match(gitlabRow, /3\/5/);
  await click('tbody button[aria-label="按标签筛选：parser"]');
  await until(
    `document.querySelector('input[maxlength="256"]').value.includes('label:parser')&&!!document.querySelector('tbody button[aria-label="按标签筛选：parser"][aria-pressed="true"]')`,
  );
  await click('tbody button[aria-label="按标签筛选：parser"]');
  await until(
    `!document.querySelector('input[maxlength="256"]').value.includes('label:parser')`,
  );
  const authorFilter = 'tbody button[aria-label="按作者筛选：demo"]';
  if (
    await evaluate(
      `document.querySelector('${authorFilter}').getAttribute('aria-pressed')==='true'`,
    )
  ) {
    await click(authorFilter);
    await until(
      `!document.querySelector('input[maxlength="256"]').value.includes('author:demo')`,
    );
  }
  await click(authorFilter);
  await until(
    `document.querySelector('input[maxlength="256"]').value.includes('author:demo')`,
  );
  await click("tbody [data-task-title]");
  await until(
    `!!document.querySelector('aside textarea[placeholder="添加评论…"]')`,
  );
  assert.ok(
    await evaluate(
      `!!document.querySelector('aside [title^="gitlab.example.invalid/"]')`,
    ),
  );
  await until(`!!document.querySelector('${taskStart}')`);
  await click(`${taskDetails} button[aria-label="返回"]`);
  await click('[role="radio"][aria-label="MR"]');
  await until(
    `[...document.querySelectorAll('tbody tr')].some(row=>row.innerText.includes('流水线')&&row.innerText.includes('失败'))`,
  );
  await click('tbody button[aria-label="更多任务操作"]');
  await clickText('[role="menu"] [role="menuitem"]', "评审改动");
  await until(`!!document.querySelector('${taskStart}')`);
  assert.match(
    await evaluate(`document.querySelector('${taskDetails} h2').innerText`),
    /!\d+$/,
  );
  assert.match(
    await evaluate(
      `document.querySelector('${taskStart} [role="combobox"][aria-label="PR / MR 操作"]').innerText`,
    ),
    /评审改动/,
  );
  await evaluate(
    `localStorage.setItem('agent-hub.taskView',JSON.stringify({provider:'all',projectId:'project-0',filters:{kind:'issue',state:'open',personal:'all',text:'is:issue is:open'}}));true`,
  );
  await evaluate(
    `(()=>{const f=document.createElement('iframe');f.id='task-preview';f.src='/tests/browser/product-preview.html?view=tasks&theme=light&text-size=xlarge';f.style.cssText='width:760px;height:720px;border:0';document.body.replaceChildren(f);return true})()`,
  );
  await until(
    `!!document.querySelector('#task-preview')?.contentDocument?.querySelector('tbody [data-task-title]')`,
  );
  const doc = "document.querySelector('#task-preview').contentDocument";
  await assertToolbarLayout(doc);
  await evaluate(
    `${doc}.querySelector('[role="combobox"][aria-label="项目"]').click();true`,
  );
  const projectMenu = await evaluate(
    `(()=>{const d=${doc},m=d.querySelector('[role="listbox"]'),r=m.getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom,width:d.defaultView.innerWidth,height:d.defaultView.innerHeight,zoom:d.documentElement.style.zoom,overflow:d.documentElement.scrollWidth>d.defaultView.innerWidth,multiple:m.getAttribute('aria-multiselectable')}})()`,
  );
  assert.ok(
    projectMenu.left >= 0 &&
      projectMenu.right <= projectMenu.width &&
      projectMenu.bottom <= projectMenu.height,
    JSON.stringify(projectMenu),
  );
  assert.equal(projectMenu.overflow, false);
  assert.equal(projectMenu.zoom, "1.2");
  assert.equal(projectMenu.multiple, "true");
  await evaluate(
    `(()=>{const d=${doc};[...d.querySelectorAll('[role="option"]')].find(n=>n.textContent.trim()==='demo-api').click();return true})()`,
  );
  await until(
    `!!${doc}.querySelector('[role="combobox"] [aria-label="已选 2 个项目"]')`,
  );
  await assertToolbarLayout(doc);
  assert.ok(
    await evaluate(
      `(()=>{const p=${doc}.querySelector('[role="combobox"][aria-label="项目"]'),b=p.querySelector('[aria-label="已选 2 个项目"]');const trigger=p.getBoundingClientRect(),badge=b.getBoundingClientRect();return badge.width>0&&badge.left>=trigger.left&&badge.right<=trigger.right})()`,
    ),
  );
  await evaluate(
    `(()=>{const frame=document.querySelector('#task-preview');frame.style.width='746px';for(const name of frame.contentDocument.querySelectorAll('button[aria-label="登录账号"] .truncate'))name.textContent='@demo-engineering-account';return true})()`,
  );
  await assertToolbarLayout(doc);
  await evaluate(
    `document.querySelector('#task-preview').style.width='760px';true`,
  );
  await request(
    `/screenshot?target=${targetId}&file=/tmp/agent-hub-task-projects-light.png`,
  );
  await evaluate(
    `(()=>{const d=${doc};d.querySelector('[role="combobox"][aria-label="项目"]').dispatchEvent(new d.defaultView.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true})()`,
  );
  await evaluate(
    `${doc}.querySelector('button[aria-label="筛选条件"]').click();true`,
  );
  const menu = await evaluate(
    `(()=>{const d=${doc},m=d.querySelector('[role="menu"]'),r=m.getBoundingClientRect(),b=d.querySelector('button[aria-label="筛选条件"]').getBoundingClientRect(),s=d.querySelector('input[maxlength="256"]').getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom,width:d.defaultView.innerWidth,height:d.defaultView.innerHeight,filter:(b.top+b.bottom)/2,search:(s.top+s.bottom)/2,zoom:d.documentElement.style.zoom,overflow:d.documentElement.scrollWidth>d.defaultView.innerWidth}})()`,
  );
  assert.ok(
    menu.left >= 0 && menu.right <= menu.width && menu.bottom <= menu.height,
    JSON.stringify(menu),
  );
  assert.equal(menu.overflow, false, JSON.stringify(menu));
  assert.equal(menu.zoom, "1.2");
  assert.ok(Math.abs(menu.filter - menu.search) < 1, JSON.stringify(menu));
  await evaluate(
    `${doc}.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));${doc}.querySelector('tbody [data-task-title]').click();true`,
  );
  await until(`!!${doc}.querySelector('aside[aria-label="任务详情"]')`);
  await evaluate(
    `${doc}.querySelector('${taskDetails} ${startIcon}').click();true`,
  );
  await until(
    `${doc}.querySelector('${taskStart} button[type="submit"]')?.disabled===false`,
  );
  const smallPanel = await evaluate(
    `(()=>{const d=${doc},form=d.querySelector('${taskStart}'),button=form.querySelector('button[type="submit"]');button.scrollIntoView({block:'center'});const r=button.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:d.defaultView.innerWidth,height:d.defaultView.innerHeight,overflow:form.scrollWidth>form.clientWidth}})()`,
  );
  assert.ok(
    smallPanel.left >= 0 &&
      smallPanel.right <= smallPanel.width &&
      smallPanel.top >= 0 &&
      smallPanel.bottom <= smallPanel.height,
    JSON.stringify(smallPanel),
  );
  assert.equal(smallPanel.overflow, false, JSON.stringify(smallPanel));
  await request(
    `/screenshot?target=${targetId}&file=/tmp/agent-hub-task-start-light.png`,
  );
  await evaluate(
    `document.querySelector('#task-preview').src='/tests/browser/product-preview.html?view=tasks&theme=light&text-size=xlarge&many-projects';true`,
  );
  await until(
    `${doc}.querySelector('[role="combobox"][aria-label="项目"]')?.textContent.includes('demo-project-1')`,
  );
  await evaluate(
    `${doc}.querySelector('[role="combobox"][aria-label="项目"]').click();true`,
  );
  for (let index = 2; index <= 12; index++) {
    await evaluate(
      `(()=>{const d=${doc};[...d.querySelectorAll('[role="option"]')].find(n=>n.textContent.trim()===${JSON.stringify("demo-project-" + index)}).click();return true})()`,
    );
  }
  await evaluate(
    `(()=>{const d=${doc};d.querySelector('[role="combobox"][aria-label="项目"]').dispatchEvent(new d.defaultView.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true})()`,
  );
  await until(`!!${doc}.querySelector('ul[aria-label="已选 12 个项目"]')`);
  const overflowingProjects = await evaluate(
    `(()=>{const d=${doc},list=d.querySelector('ul[aria-label="已选 12 个项目"]');return {count:list.children.length,scroll:list.scrollWidth,width:list.clientWidth,overflow:d.documentElement.scrollWidth>d.defaultView.innerWidth,tabIndex:list.tabIndex}})()`,
  );
  assert.equal(overflowingProjects.count, 12);
  assert.ok(
    overflowingProjects.scroll > overflowingProjects.width,
    JSON.stringify(overflowingProjects),
  );
  assert.equal(overflowingProjects.overflow, false);
  assert.equal(overflowingProjects.tabIndex, 0);
  await request(
    `/screenshot?target=${targetId}&file=/tmp/agent-hub-task-repository-chips-light.png`,
  );
  await evaluate(
    `${doc}.querySelector('button[aria-label="登录账号"]').click();true`,
  );
  await until(
    `!!${doc}.querySelector('dialog[open]') && ${doc}.querySelector('dialog').innerText.includes('@demo')`,
  );
  await evaluate(
    `(()=>{const d=${doc};[...d.querySelectorAll('dialog button')].find(button=>button.textContent.trim()==='添加账号').click();return true})()`,
  );
  await until(`${doc}.querySelector('dialog').innerText.includes('Auth 登录')`);
  const accountLayout = await evaluate(
    `(()=>{const d=${doc},m=d.querySelector('dialog'),r=m.getBoundingClientRect();return {left:r.left,right:r.right,bottom:r.bottom,width:d.defaultView.innerWidth,height:d.defaultView.innerHeight,overflow:d.documentElement.scrollWidth>d.defaultView.innerWidth}})()`,
  );
  assert.ok(
    accountLayout.left >= 0 &&
      accountLayout.right <= accountLayout.width &&
      accountLayout.bottom <= accountLayout.height,
    JSON.stringify(accountLayout),
  );
  assert.equal(accountLayout.overflow, false);
  await request(
    `/screenshot?target=${targetId}&file=/tmp/agent-hub-platform-accounts-light.png`,
  );
  await evaluate(
    `${doc}.querySelector('dialog button[aria-label="关闭"]').click();true`,
  );
  console.log(
    "Task UI passed: independent platform accounts, token login, site and account switching, filters, GitHub/GitLab menus and details, remembered Skills/template, full prompt, matching sidebar icon size, light theme and 120% text.",
  );
} catch (error) {
  console.error(error);
  await request(
    `/screenshot?target=${targetId}&file=/tmp/agent-hub-auth-preview-failure.png`,
  );
  console.error(
    await evaluate(
      `document.querySelector('#task-preview')?.contentDocument?.body.innerText ?? document.body.innerText`,
    ),
  );
  throw error;
} finally {
  for (const [key, value] of savedStarts)
    await evaluate(
      value === null
        ? `localStorage.removeItem(${JSON.stringify(key)});true`
        : `localStorage.setItem(${JSON.stringify(key)},${JSON.stringify(value)});true`,
    );
  if (savedTaskView !== undefined)
    await evaluate(
      savedTaskView === null
        ? "localStorage.removeItem('agent-hub.taskView');true"
        : `localStorage.setItem('agent-hub.taskView',${JSON.stringify(savedTaskView)});true`,
    );
  await request(`/close?target=${targetId}`);
}
