export const kinds = {
  schedule: ["定时触发", "周期或本地时间", "每 15 分钟"],
  manual: ["手动触发", "输入说明", "输入任务目标"],
  agent: ["Agent", "任务提示词", "结合上游输入执行任务，返回结论和证据。"],
  skill: ["Skill", "Skill 标识", "code-review"],
  script: ["脚本", "执行说明", "node scripts/check.mjs"],
  mcp: ["MCP 工具", "工具名称", "issues.list"],
  condition: ["条件分支", "判断条件", "上游检查通过"],
  parallel: ["并行", "分支说明", "同时启动独立检查"],
  join: ["汇合", "汇合规则", "等待所有有效分支完成"],
  approval: ["人工审批", "确认事项", "确认是否继续"],
  output: ["输出结果", "交付内容", "汇总处理结果"],
} as const;
export type Kind = keyof typeof kinds;
export type Step = {
  id: string;
  kind: Kind;
  name: string;
  value: string;
  agent?: string;
  retries?: number;
  result?: string;
  failure?: string;
  x?: number;
  y?: number;
};
export type Edge = { from: string; to: string; path?: "yes" | "no" };
export type Flow = { name: string; nodes: Step[]; edges: Edge[] };
export function step(
  id: string,
  kind: Kind,
  name: string,
  value: string,
): Step {
  return {
    id,
    kind,
    name,
    value,
    ...(kind === "agent" ? { agent: "Codex", retries: 0 } : {}),
  };
}
export function connect(
  flow: Flow,
  from: string,
  to: string,
  path?: Edge["path"],
): Flow {
  const src = flow.nodes.find((n) => n.id === from),
    dst = flow.nodes.find((n) => n.id === to);
  if (!src || !dst) throw Error("节点不存在");
  if (src.kind === "output" || isStart(dst))
    throw Error("起点不能接收输入，输出节点不能继续连接");
  if (flow.edges.some((e) => e.from === from && e.to === to))
    throw Error("该连线已存在");
  if (src.kind === "condition" && !path) throw Error("请选择条件出口");
  if (
    src.kind !== "parallel" &&
    flow.edges.some((e) => e.from === from && e.path === path)
  )
    throw Error("出口已连接，请先断开旧连线");
  const next = { ...flow, edges: [...flow.edges, { from, to, path }] };
  layers(next);
  return next;
}
export function isStart(node: Step) {
  return node.kind === "manual" || node.kind === "schedule";
}
export function layers(flow: Flow) {
  const rows: Step[][] = [],
    done = new Set<string>();
  while (done.size < flow.nodes.length) {
    const group = flow.nodes.filter(
      (n) =>
        !done.has(n.id) &&
        flow.edges.every((e) => e.to !== n.id || done.has(e.from)),
    );
    if (!group.length) throw Error("这条连线会形成循环");
    rows.push(group);
    group.forEach((n) => done.add(n.id));
  }
  return rows;
}
export function validate(flow: Flow) {
  if (flow.nodes.length > 100 || flow.edges.length > 300)
    return "工作流超过原型容量限制";
  if (!flow.name.trim()) return "请填写工作流名称";
  if (flow.nodes.filter(isStart).length !== 1) return "工作流需要一个触发器";
  for (const n of flow.nodes) {
    const out = flow.edges.filter((e) => e.from === n.id);
    if (!n.name.trim() || !n.value.trim()) return "请补全节点名称与配置";
    if (!isStart(n) && !flow.edges.some((e) => e.to === n.id))
      return "请连接「" + n.name + "」的输入";
    if (n.kind === "condition" && out.length !== 2)
      return "请连接「" + n.name + "」的是、否两个出口";
    if (n.kind === "parallel" && out.length < 2)
      return "「" + n.name + "」至少需要两条并行分支";
    if (n.kind === "join" && flow.edges.filter((e) => e.to === n.id).length < 2)
      return "汇合节点至少需要两个输入";
    if (n.kind !== "output" && !out.length)
      return "请为「" + n.name + "」连接后续节点";
  }
  return "";
}
// Execute one topological layer at a time. Branch decisions are explicit synthetic inputs.
export type Decisions = Record<string, boolean>;
export function simulate(flow: Flow, decisions: Decisions) {
  const reached = new Set(flow.nodes.filter(isStart).map((n) => n.id));
  const batches: Step[][] = [];
  for (const row of layers(flow)) {
    const active = row.filter((n) => reached.has(n.id));
    if (!active.length) continue;
    batches.push(active);
    const pending = active.find(
      (n) =>
        (n.kind === "condition" || n.kind === "approval") &&
        decisions[n.id] === undefined,
    );
    if (pending) return { batches, pending, stopped: false };
    if (active.some((n) => n.kind === "approval" && !decisions[n.id]))
      return { batches, stopped: true };
    for (const n of active)
      for (const e of flow.edges) {
        if (
          e.from === n.id &&
          (!e.path || decisions[n.id] === (e.path === "yes"))
        )
          reached.add(e.to);
      }
  }
  return { batches, stopped: false };
}
export function exportDefinition(flow: Flow) {
  return {
    version: 1,
    name: flow.name,
    nodes: flow.nodes.map(
      ({ id, kind, name, value, agent, retries, result, failure }) => ({
        id,
        kind,
        name,
        value,
        agent,
        retries,
        result,
        failure,
      }),
    ),
    edges: flow.edges,
  };
}
export function skillText(flow: Flow) {
  const body = layers(flow)
    .flat()
    .map((n) => {
      const next = flow.edges
        .filter((e) => e.from === n.id)
        .map(
          (e) =>
            (e.path === "yes" ? "是 → " : e.path === "no" ? "否 → " : "") +
            e.to,
        );
      const info = describe(flow, n);
      return `### ${n.id} · ${n.name}\n\n${kinds[n.kind][0]}${n.agent ? " · " + n.agent + " · 最多重试 " + (n.retries ?? 0) + " 次" : ""}：${n.value}\n\n输入：${info.input}\n\n输出：${info.result}\n\n异常：${info.failure}\n\n${next.join("，") || "结束"}`;
    });
  return `---\nname: automation-workflow\ndescription: ${JSON.stringify(flow.name)}\n---\n\n# ${flow.name}\n\n在既有权限内按节点跳转。时间仅描述计划，使用本文件不会注册定时器。未获批准时在审批节点停止，外部操作结果不明时先回读。\n\n${body.join("\n\n")}\n`;
}

export function describe(flow: Flow, n: Step) {
  const incoming = flow.edges
    .filter((e) => e.to === n.id)
    .map(
      (e) =>
        flow.nodes.find((s) => s.id === e.from)!.name +
        (e.path === "yes" ? "（是）" : e.path === "no" ? "（否）" : ""),
    );
  const outgoing = flow.edges
    .filter((e) => e.from === n.id)
    .map(
      (e) =>
        (e.path === "yes" ? "是 → " : e.path === "no" ? "否 → " : "") +
        flow.nodes.find((s) => s.id === e.to)!.name,
    );
  return {
    executor: n.agent || kinds[n.kind][0],
    input: incoming.join("、") || (isStart(n) ? "流程入口" : "尚未连接"),
    action: n.value,
    result:
      n.result ||
      (outgoing.length
        ? "交给 " + outgoing.join("；")
        : n.kind === "output"
          ? "保存本轮结果"
          : "尚未连接后续步骤"),
    failure:
      n.failure ||
      (n.kind === "approval"
        ? "拒绝后停止后续步骤"
        : n.retries
          ? "明确失败最多重试 " + n.retries + " 次，结果未知时先核对"
          : "暂停并保留现场，核对结果后继续"),
  };
}
export function parseDefinition(raw: string): Flow {
  const data = JSON.parse(raw);
  if (
    data?.version !== 1 ||
    typeof data.name !== "string" ||
    !Array.isArray(data.nodes) ||
    !Array.isArray(data.edges) ||
    data.nodes.length > 100 ||
    data.edges.length > 300
  )
    throw Error("请选择版本 1 的工作流 JSON（最多 100 个节点）");
  const flow: Flow = { name: data.name, nodes: [], edges: [] };
  for (const n of data.nodes) {
    if (
      !n ||
      typeof n.id !== "string" ||
      !/^n[1-9]\d*$/.test(n.id) ||
      flow.nodes.some((s) => s.id === n.id) ||
      !Object.hasOwn(kinds, n.kind) ||
      typeof n.kind !== "string" ||
      typeof n.name !== "string" ||
      typeof n.value !== "string" ||
      [n.agent, n.result, n.failure].some(
        (x) => x !== undefined && typeof x !== "string",
      ) ||
      (n.retries !== undefined &&
        (!Number.isInteger(n.retries) || n.retries < 0 || n.retries > 10))
    )
      throw Error("节点 ID 或字段不合法");
    const { id, kind, name, value, agent, retries, result, failure } = n;
    flow.nodes.push({ id, kind, name, value, agent, retries, result, failure });
  }
  for (const edge of data.edges) {
    if (
      !edge ||
      (edge.path !== undefined &&
        (!["yes", "no"].includes(edge.path) ||
          flow.nodes.find((n) => n.id === edge.from)?.kind !== "condition"))
    )
      throw Error("条件出口不合法");
    flow.edges = connect(flow, edge.from, edge.to, edge.path).edges;
  }
  const error = validate(flow);
  if (error) throw Error(error);
  return flow;
}
export function nextId(flow: Flow) {
  let i = 1;
  while (flow.nodes.some((n) => n.id === "n" + i)) i++;
  return "n" + i;
}
export function insert(
  flow: Flow,
  after: string,
  n: Step,
  path?: Edge["path"],
): Flow {
  const prev = flow.nodes.find((x) => x.id === after);
  if (!prev || prev.kind === "output" || isStart(n))
    throw Error("请在输出之前插入普通节点");
  const out = flow.edges.filter((e) => e.from === after);
  const edge =
    prev.kind === "parallel" ? undefined : out.find((e) => e.path === path);
  if (edge && n.kind === "output") throw Error("请先断开当前出口");
  let next = connect(
    {
      ...flow,
      nodes: [...flow.nodes, n],
      edges: flow.edges.filter((e) => e !== edge),
    },
    after,
    n.id,
    path,
  );
  if (edge)
    next = connect(
      next,
      n.id,
      edge.to,
      n.kind === "condition" ? "yes" : undefined,
    );
  return next;
}
export function remove(flow: Flow, id: string): Flow {
  const incoming = flow.edges.filter((e) => e.to === id),
    out = flow.edges.filter((e) => e.from === id);
  const next = {
    ...flow,
    nodes: flow.nodes.filter((n) => n.id !== id),
    edges: flow.edges.filter((e) => e.from !== id && e.to !== id),
  };
  if (out.length === 1 && incoming.length === 1 && !out[0].path)
    return connect(next, incoming[0].from, out[0].to, incoming[0].path);
  return next;
}
