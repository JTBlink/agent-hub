import {
  type Flow,
  type Step,
  type Kind,
  isStart,
  insert,
  nextId,
  step,
  remove,
} from "./model.ts";
export const prompts = [
  "每个工作日 09:00 检查待处理 Issue，让 Codex 分析优先级，人工确认后输出日报",
  "每 30 分钟扫描构建结果，如果构建失败则让 Codex 分析原因，否则记录通过",
  "手动触发，并行执行单元测试和集成测试，汇合后输出报告",
];
const clock =
  /每\s*[1-9]\d*\s*(?:分钟|小时)|每(?:个?工作日|天)\s*(?:[01]?\d|2[0-3])[:：][0-5]\d|每小时\s*[0-5]?\d\s*分/;
function classify(text: string): Kind {
  if (/人工|审批/.test(text)) return "approval";
  if (/Codex|Claude|分析|修复|总结|整理|生成/i.test(text)) return "agent";
  if (/skill/i.test(text)) return "skill";
  if (/MCP/i.test(text)) return "mcp";
  if (/输出|通知|报告|归档/.test(text)) return "output";
  return "script";
}
function action(id: string, raw: string): Step {
  const text = raw.trim().replace(/^(再|然后|接着|让|用|执行)\s*/, "");
  const kind = classify(text);
  const n = step(
    id,
    kind,
    text.replace(/^(Codex|Claude Code|Skill|MCP)\s*/i, "").slice(0, 24) || text,
    text,
  );
  if (kind === "agent" && /Claude/i.test(text)) n.agent = "Claude Code";
  return n;
}
export function createFromText(text: string): Flow {
  const schedule = text.match(clock)?.[0];
  if (!schedule && !/手动触发/.test(text))
    throw Error("请说明如何开始，例如「手动触发」或「每 15 分钟」。");
  const first = step(
    "n1",
    schedule ? "schedule" : "manual",
    schedule ? "定时触发" : "手动触发",
    schedule || "输入任务目标",
  );
  const flow: Flow = { name: "新工作流", nodes: [first], edges: [] };
  let tail = first;
  const add = (n: Step, source = tail, path?: "yes" | "no") => {
    flow.nodes.push(n);
    flow.edges.push({ from: source.id, to: n.id, path });
    tail = n;
    return n;
  };
  const body = text
    .replace(schedule || "手动触发", "")
    .replace(/^(新建|创建)(一个)?(工作流)?[：:]?/, "")
    .replace(/人工确认后/g, "人工确认，")
    .trim();
  const parts = body
    .split(/[，,。；;\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (!parts.length) throw Error("请补充要执行的动作。");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part.startsWith("如果")) {
      const match = part.match(/^如果(.+?)则(.+)$/);
      const other = parts[++i]?.match(/^否则(.+)$/);
      if (!match || !other || i !== parts.length - 1)
        throw Error("请以「如果…则…，否则…」结束流程。");
      const gate = add(
        step(nextId(flow), "condition", match[1] + "？", match[1]),
      );
      for (const [path, desc] of [
        ["yes", match[2]],
        ["no", other[1]],
      ] as const) {
        const task = add(action(nextId(flow), desc), gate, path);
        if (task.kind !== "output")
          add(
            step(
              nextId(flow),
              "output",
              "记录结果",
              "保存" + task.name + "的结果",
            ),
          );
      }
    } else if (part.startsWith("并行")) {
      const items = part
        .replace(/^并行(执行)?/, "")
        .split(/[和、]/)
        .filter(Boolean);
      if (items.length < 2)
        throw Error("请写出至少两个并行步骤，用「和」分隔。");
      const fork = add(step(nextId(flow), "parallel", "并行执行", part));
      const branches = items.map((name) =>
        add(step(nextId(flow), "script", name, name), fork),
      );
      const join = add(
        step(nextId(flow), "join", "汇合", "等待所有分支完成"),
        branches[0],
      );
      for (const n of branches.slice(1))
        flow.edges.push({ from: n.id, to: join.id });
    } else {
      const n = action(nextId(flow), part.replace(/^汇合后/, ""));
      if (n.kind === "output" && i !== parts.length - 1) n.kind = "script";
      add(n);
    }
  }
  if (tail.kind !== "output")
    add(step(nextId(flow), "output", "输出结果", "汇总本轮处理记录"));
  flow.name = flow.nodes[1].name.slice(0, 18);
  return flow;
}
function target(flow: Flow, ref: string, selected?: string) {
  const key = ref.trim().replace(/^在/, "").trim();
  const hits = flow.nodes.filter((n) => key === n.name || key === n.id);
  const found = hits.length
    ? hits
    : flow.nodes.filter((n) =>
        !key || /^(这一步|当前步骤|所选节点)$/.test(key)
          ? n.id === selected
          : n.name.toLowerCase().includes(key.toLowerCase()),
      );
  if (found.length !== 1)
    throw Error("请先选中一个步骤，或用完整步骤名指定修改位置。");
  return found[0];
}
export function editText(flow: Flow, text: string, selected?: string) {
  let next = structuredClone(flow);
  const changes: string[] = [];
  for (const command of text
    .split(/[，,。；;\n]/)
    .map((v) => v.trim())
    .filter(Boolean)) {
    const time = command.match(clock)?.[0];
    const add = command.match(
      /^(.*?)(?:之)?(前|后)(?:添加|增加|插入|加)(?:一个|一步)?(.+)$/,
    );
    const update = command.match(
      /^(?:将|把)?(.+?)(?:的)?(改名为|改为|改成|重命名为|设置为)(.+)$/,
    );
    const field = command.match(
      /^(?:把|将)?(.+?)(?:的)?(做法|提示词|执行内容|结果|输出|异常处理|重试次数)(?:改为|改成|设置为)(.+)$/,
    );
    if (field) {
      const n = target(next, field[1], selected);
      const value = field[3].trim();
      if (!value) throw Error("请补充更新内容");
      if (field[2] === "重试次数") {
        if (n.kind !== "agent" || !/^([0-9]|10)次?$/.test(value))
          throw Error("Agent 节点重试次数为 0 到 10");
        n.retries = parseInt(value, 10);
      } else if (field[2] === "异常处理") n.failure = value;
      else if (["结果", "输出"].includes(field[2])) n.result = value;
      else n.value = value;
      changes.push("已修改「" + n.name + "」的" + field[2]);
    } else if (
      time &&
      /^(改成|改为|调整为|将频率改为|把频率改成)?(一次)?(检查)?(一次)?$/.test(
        command.replace(time, "").replaceAll(" ", ""),
      )
    ) {
      const trigger = next.nodes.find(isStart);
      if (!trigger) throw Error("请先添加触发器");
      trigger.kind = "schedule";
      trigger.name = "定时触发";
      trigger.value = time;
      changes.push("日程改为" + time);
    } else if (add) {
      const n = target(next, add[1], selected);
      const item = action(nextId(next), add[3]);
      if (add[2] === "前") {
        const inputs = next.edges.filter((e) => e.to === n.id);
        if (inputs.length !== 1 || item.kind === "output")
          throw Error("请选中只有一个前置步骤的节点。");
        next.nodes.push(item);
        inputs[0].to = item.id;
        next.edges.push({ from: item.id, to: n.id });
      } else next = insert(next, n.id, item);
      changes.push(n.name + add[2] + "加入「" + item.name + "」");
    } else if (/^删除/.test(command)) {
      const n = target(next, command.slice(2), selected);
      if (
        isStart(n) ||
        n.kind === "output" ||
        next.edges.filter((e) => e.from === n.id).length !== 1 ||
        next.edges.filter((e) => e.to === n.id).length !== 1
      )
        throw Error("请在画布中手动调整分支或起止节点。");
      next = remove(next, n.id);
      changes.push("移除「" + n.name + "」");
    } else if (update) {
      const n = target(next, update[1], selected);
      const value = update[3].trim();
      if (update[2].includes("名")) {
        changes.push(n.name + " → " + value);
        n.name = value;
      } else if (/^(用|使用)?\s*(Codex|Claude Code)\s*(执行)?$/i.test(value)) {
        if (
          isStart(n) ||
          ["condition", "approval", "parallel", "join", "output"].includes(
            n.kind,
          )
        )
          throw Error("请选中一个执行步骤。");
        n.kind = "agent";
        n.retries ??= 0;
        n.agent = /codex/i.test(value) ? "Codex" : "Claude Code";
        changes.push(n.name + " 交给 " + n.agent);
      } else {
        n.value = value;
        changes.push(
          "更新「" +
            n.name +
            "」的" +
            (n.kind === "schedule" ? "日程" : "执行内容"),
        );
      }
    } else
      throw Error(
        "还无法识别「" +
          command +
          "」。试试「这一步改名为检查回执」或「这一步前加人工审批」。",
      );
  }
  if (!changes.length) throw Error("请输入调整内容");
  return { flow: next, changes };
}
