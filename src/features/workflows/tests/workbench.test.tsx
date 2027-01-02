// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { afterEach, expect, it, vi } from "vitest";
import zh from "../../../i18n/zh.json";
import { Workbench } from "../Workbench";
import { emptyBook, publish, start, type AutomationTarget } from "../engine";
import { newPlan } from "../definitions";
import type { WorkflowPort } from "../ports";

const target: AutomationTarget = {
  machine: "local",
  name: "Test",
  host: "Local",
  task: "agent_hub:test",
  revision: 1,
};
const inventory = {
  machines: [{ id: "local", name: "Local", online: true }],
  targets: [target],
};
const draft = newPlan((k) => k);
draft.steps[0].targets = [target];
const flow = publish({ draft, versions: [], id: "one" }, draft);
const data = {
  ...emptyBook(),
  flows: [flow],
  runs: [start(flow, true, inventory, [])],
};
const send = vi.fn();
const port: WorkflowPort = {
  async load() {
    return { revision: 1, data };
  },
  async inventory() {
    return inventory;
  },
  async save() {
    throw Error("WORKFLOW_CONFLICT");
  },
  async prepare() {
    return { send };
  },
  async evidence() {
    return "";
  },
};
const host = document.createElement("div");
let root: ReturnType<typeof createRoot>;
async function render(adapter: WorkflowPort = port) {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  Object.assign(HTMLDialogElement.prototype, { showModal() {}, close() {} });
  const i18n = createInstance();
  await i18n.init({ lng: "zh", resources: { zh: { translation: zh } } });
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <Workbench port={adapter} />
      </I18nextProvider>,
    ),
  );
}
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});
function button(label: string) {
  const el = Array.from(host.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === label,
  );
  expect(el, label).toBeTruthy();
  return el!;
}
async function click(label: string) {
  await act(async () => button(label).click());
}
it("recovers a conflicting draft as a new copy without losing local bindings", async () => {
  await render();
  await click("人工审批");
  await click("保存草稿");
  expect(host.querySelector('[role="alert"]')?.textContent).toContain("新草稿");
  expect(host.textContent).toContain("Local · Test");
  expect(host.querySelectorAll(".wf-node")).toHaveLength(3);
  await click("放弃修改");
  expect(host.querySelectorAll(".wf-node")).toHaveLength(2);
});
it("cancel returns focus without dispatch, confirmation reads back an uncertain request", async () => {
  await render();
  await click("运行记录");
  await act(async () =>
    host.querySelector<HTMLButtonElement>("button.wf-event")!.click(),
  );
  const review = button("核对派发");
  review.focus();
  await click("核对派发");
  await click("取消");
  expect(send).not.toHaveBeenCalled();
  expect(document.activeElement).toBe(review);
  send.mockRejectedValueOnce(Error("unknown acknowledgement"));
  await click("核对派发");
  await click("确认执行");
  expect(send).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain("unknown acknowledgement");
});

it("previews CLI edits on the current unsaved selection and refuses stale or duplicate requests", async () => {
  const { workflowApi } = await import("../../../lib/tauri");
  const { mockIPC, mockWindows, clearMocks } =
    await import("@tauri-apps/api/mocks");
  const { emit } = await import("@tauri-apps/api/event");
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  mockWindows("main");
  mockIPC(() => null, { shouldMockEvents: true });
  const reply = vi.spyOn(workflowApi, "reply").mockResolvedValue();
  async function command(action: string, fields: object = {}) {
    reply.mockClear();
    await act(async () => {
      await emit("workflow-canvas", {
        id: "req",
        command: { action, ...fields },
      });
    });
    expect(reply).toHaveBeenCalledOnce();
    return reply.mock.calls[0];
  }
  try {
    await render();
    const before = (await command("context"))[1];
    await click("人工审批");
    const [, context] = await command("context");
    expect(context).toMatchObject({ dirty: true });
    const canvas = JSON.parse(JSON.stringify(context));
    expect(canvas.selected).toBe(canvas.plan.steps[1].id);
    canvas.plan.steps[1].name = "Verify the report";
    expect(
      (
        await command("edit", {
          base: JSON.parse(JSON.stringify(before)).base,
          plan: canvas.plan,
        })
      )[2],
    ).toBe("WORKFLOW_CANVAS_CHANGED");
    const proposal = { base: canvas.base, plan: canvas.plan };
    expect((await command("edit", proposal))[1]).toMatchObject({
      status: "pending_confirmation",
    });
    expect((await command("edit", proposal))[2]).toBe("WORKFLOW_CANVAS_BUSY");
    expect(host.querySelector(".wf-graph")?.textContent).not.toContain(
      "Verify the report",
    );
    await click("取消");
    expect(host.querySelector(".wf-graph")?.textContent).not.toContain(
      "Verify the report",
    );
    await command("edit", proposal);
    await click("应用到草稿");
    expect(host.querySelector(".wf-graph")?.textContent).toContain(
      "Verify the report",
    );
    expect((await command("edit", proposal))[2]).toBe(
      "WORKFLOW_CANVAS_CHANGED",
    );
    expect(send).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.render(null));
    reply.mockRestore();
    clearMocks();
  }
});

function localJournal() {
  let state = structuredClone({ revision: 1, data });
  state.data.runs = [];
  const requests: string[] = [];
  const adapter: WorkflowPort = {
    ...port,
    async load() {
      return structuredClone(state);
    },
    async save(revision, book) {
      expect(revision).toBe(state.revision);
      const ids = book.runs
        .filter((r) => r.live)
        .flatMap((r) => [r.request, ...r.events.map((e) => e.request)])
        .filter(Boolean);
      expect(new Set(ids).size).toBe(ids.length);
      state = { revision: revision + 1, data: structuredClone(book) };
      return state.revision;
    },
    async prepare(r) {
      return {
        async send(rev) {
          expect(state.revision).toBe(rev);
          const row = state.data.runs.find(
            (item) => item.request === r.request,
          )!;
          expect(row.live).toBe(true);
          expect(row.status).toBe("ready");
          requests.push(r.request);
          row.status = "verify";
          state.revision++;
        },
      };
    },
    async evidence() {
      return "fixture log";
    },
  };
  return { adapter, requests };
}
it("keeps a rehearsal out of real approvals and does not dispatch", async () => {
  const { adapter, requests } = localJournal();
  await render(adapter);
  await click("人工审批");
  await click("单步模拟");
  expect(host.querySelector(".wf-nav b")).toBeNull();
  await click("批准");
  const run = (await adapter.load()).data.runs[0];
  expect(run.status).toBe("done");
  expect(run.events.map((e) => e.result)).toEqual(["approved"]);
  expect(requests).toHaveLength(0);
});
it("waits for verification, creates a fresh retry without sending, then persists its final output", async () => {
  const { adapter, requests } = localJournal();
  await render(adapter);
  await click("发布版本");
  await click("创建运行");
  async function verify(note: string) {
    await click("核对派发");
    await click("确认执行");
    await click("读取执行证据");
    const field = host.querySelector<HTMLTextAreaElement>(
      ".wf-current textarea",
    )!;
    const set = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      "value",
    )!.set!;
    await act(async () => {
      set.call(field, note);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(button("确认完成").disabled).toBe(true);
    await act(async () =>
      host.querySelector<HTMLInputElement>(".wf-attest input")!.click(),
    );
    expect(button("确认完成").disabled).toBe(false);
  }
  await verify("build 1 failed");
  await click("确认失败");
  await click("从失败步骤重试");
  vi.spyOn(adapter, "save").mockRejectedValueOnce(Error("save unavailable"));
  await click("创建重试记录");
  expect(document.querySelector("dialog")?.textContent).toContain(
    "save unavailable",
  );
  expect(requests).toHaveLength(1);
  await click("创建重试记录");
  expect(requests).toHaveLength(1);
  await verify("build 2 passed");
  await click("确认完成");
  expect(new Set(requests).size).toBe(2);
  const rows = (await adapter.load()).data.runs;
  expect(rows.map((r) => r.status)).toEqual(["done", "failed"]);
  expect(rows[0].recovery?.source).toBe(rows[1].id);
});

it("scrolls back to the same invalid step on every explicit locate request", async () => {
  await render();
  await click("新建工作流");
  const node = host.querySelector<HTMLButtonElement>(
    ".wf-node[data-issue=true]",
  )!;
  const locate = host.querySelector<HTMLButtonElement>(".wf-locate")!;
  const scroll = vi.fn();
  node.scrollIntoView = scroll;
  await act(async () => locate.click());
  await act(async () => locate.click());
  expect(scroll).toHaveBeenCalledTimes(2);
});

it("deletes a workflow with its records only after confirmation and never while a run is pending", async () => {
  const { adapter } = localJournal();
  await render(adapter);
  const trash = () =>
    host.querySelector<HTMLButtonElement>('button[aria-label="删除工作流"]')!;
  await click("发布版本");
  await click("创建运行");
  await click(draft.name + "v2");
  expect(trash().disabled).toBe(true);
  await click("运行记录");
  await act(async () =>
    host.querySelector<HTMLButtonElement>("button.wf-event")!.click(),
  );
  await click("停止流程");
  await click(draft.name + "v2");
  expect(trash().disabled).toBe(false);
  await act(async () => trash().click());
  await click("取消");
  expect((await adapter.load()).data.flows).toHaveLength(1);

  await act(async () => trash().click());
  vi.spyOn(adapter, "save").mockRejectedValueOnce(Error("save unavailable"));
  await click("确认删除");
  const dialog = () => host.querySelector('[role="alertdialog"]');
  expect(dialog()?.textContent).toContain("save unavailable");
  await click("确认删除");
  expect((await adapter.load()).data).toEqual(emptyBook());
  expect(dialog()).toBeNull();
});
