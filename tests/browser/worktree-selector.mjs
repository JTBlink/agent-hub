// Requires Vite (AGENT_HUB_PREVIEW_URL, default :1420) and the CDP proxy :3456.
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
  `${previewUrl}/tests/browser/product-preview.html?view=worktree`,
);
async function evaluate(code) {
  const result = await request(`/eval?target=${targetId}`, code);
  assert.equal(result.error, undefined, JSON.stringify(result));
  return result.value;
}
async function until(code) {
  for (let i = 0; i < 100; i++) {
    if (await evaluate(code)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`Preview not ready: ${code}`);
}
try {
  await until("!!document.querySelector('footer')");
  await evaluate(
    `document.querySelector('#root').style.visibility='hidden';const frame=document.createElement('iframe');frame.id='worktree-preview';frame.style.cssText='position:fixed;inset:0;width:960px;height:760px;border:0';document.body.append(frame);true`,
  );
  const doc = "document.querySelector('#worktree-preview').contentDocument";
  for (const long of [false, true]) {
    await evaluate(
      `document.querySelector('#worktree-preview').src='/tests/browser/product-preview.html?view=worktree${long ? "&longWorktrees" : ""}';true`,
    );
    await until(
      `(()=>{const d=${doc};return d?.readyState==='complete'&&d.location.search.includes('longWorktrees')===${long}&&!!d.querySelector('footer')&&!!d.querySelector('header button[role=combobox][aria-label="切换工作树"]:enabled')})()`,
    );
    for (const theme of ["light", "dark"]) {
      for (const scale of [1, 1.2]) {
        await evaluate(
          `(()=>{const d=${doc};d.documentElement.classList.toggle('dark',${theme === "dark"});d.documentElement.style.zoom='${scale}';d.documentElement.style.setProperty('--app-scale','${scale}');d.querySelector('header button[role=combobox][aria-label="切换工作树"]').click();return true})()`,
        );
        await until(`!!${doc}.querySelector('[role=listbox]')`);
        const centers = await evaluate(
          `(() => {
            const header = ${doc}.querySelector("header");
            const controls = header.querySelectorAll(
              'button[aria-label="切换项目"], button[aria-label="切换工作树"], button[aria-label="VS Code 打开"]'
            );
            return [header, ...controls].map(element => {
              const rect = element.getBoundingClientRect();
              return rect.top + rect.height / 2;
            });
          })()`,
        );
        assert.equal(centers.length, 4);
        assert.ok(
          centers.every((y) => Math.abs(y - centers[0]) < 0.5),
          JSON.stringify(centers),
        );
        const metrics = await evaluate(
          `(()=>{const d=${doc},m=d.querySelector('[role=listbox]'),r=m.getBoundingClientRect(),w=d.defaultView,items=[...m.querySelectorAll('[role=option]')];return {count:items.length,fits:r.left>=0&&r.right<=w.innerWidth&&r.bottom<=w.innerHeight,scroll:m.scrollHeight>m.clientHeight+1,rowsFit:items.every(e=>e.getBoundingClientRect().height<=36*${scale}+1),labelsFit:items.every(e=>{const s=e.lastElementChild;return s.scrollWidth<=s.clientWidth+1}),headerHeight:d.querySelector('header').getBoundingClientRect().height}})()`,
        );
        assert.equal(metrics.count, long ? 11 : 4);
        assert.equal(metrics.fits, true, JSON.stringify(metrics));
        assert.equal(metrics.scroll, false, JSON.stringify(metrics));
        assert.equal(metrics.rowsFit, true, JSON.stringify(metrics));
        assert.equal(metrics.labelsFit, true, JSON.stringify(metrics));
        assert.ok(
          Math.abs(metrics.headerHeight - 36) < 0.2,
          JSON.stringify(metrics),
        );
        await evaluate(
          `(()=>{const d=${doc};d.querySelector('header button[role=combobox][aria-label="切换工作树"]').dispatchEvent(new d.defaultView.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));return true})()`,
        );
        await until(`!${doc}.querySelector('[role=listbox]')`);
        await evaluate(
          `(()=>{const d=${doc},b=d.querySelector('header button[role=combobox][aria-label="切换工作树"]');b.click();return true})()`,
        );
        await until(`!!${doc}.querySelector('[role=listbox]')`);
        await evaluate(
          `[...${doc}.querySelectorAll('[role=option]')].at(-1).click();true`,
        );
        await until(`!!${doc}.querySelector('dialog[open] input')`);
        const modal = await evaluate(
          `(()=>{const d=${doc},m=d.querySelector('dialog'),r=m.getBoundingClientRect(),w=d.defaultView;return {fits:r.left>=0&&r.right<=w.innerWidth&&r.top>=0&&r.bottom<=w.innerHeight,focused:d.activeElement===m.querySelector('input')}})()`,
        );
        assert.equal(modal.fits, true, JSON.stringify(modal));
        assert.equal(modal.focused, true);
        await evaluate(
          `(()=>{const d=${doc};d.querySelector('dialog').dispatchEvent(new d.defaultView.Event('cancel',{cancelable:true}));return true})()`,
        );
        await until(`!${doc}.querySelector('dialog')`);
        assert.equal(
          await evaluate(
            `${doc}.activeElement===${doc}.querySelector('header button[role=combobox][aria-label="切换工作树"]')`,
          ),
          true,
        );
      }
    }
  }
  console.log(
    "PASS: complete worktree labels and all worktree and create rows at 960px, both themes, 100%/120%, with unchanged titlebar height.",
  );
} finally {
  await request(`/close?target=${targetId}`);
}
