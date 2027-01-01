import { step, type Flow, type Kind } from "./model.ts";

type Spec = [Kind, string, string];
function template(
  name: string,
  specs: Spec[],
  paths?: [number, number, ("yes" | "no")?][],
): Flow {
  const id = (i: number) => "n" + (i + 1);
  return {
    name,
    nodes: specs.map((spec, i) => step(id(i), ...spec)),
    edges: paths
      ? paths.map(([a, b, path]) => ({ from: id(a), to: id(b), path }))
      : specs.slice(1).map((_, i) => ({ from: id(i), to: id(i + 1) })),
  };
}
export const examples = [
  template(
    "自动修复与分诊",
    [
      ["schedule", "定时检查", "每 15 分钟"],
      [
        "script",
        "扫描就绪工单",
        "扫描负责人、执行锁和在办 MR，每轮最多领取一单",
      ],
      [
        "condition",
        "有可处理的缺陷？",
        "已就绪且无锁、无在办 MR，修复次数未耗尽",
      ],
      [
        "agent",
        "定位并修复缺陷",
        "核实执行权，补充回归测试，复现并修复缺陷，保留验证证据。",
      ],
      ["skill", "空闲分诊", "issue-triage"],
      [
        "script",
        "验证与回读",
        "核验测试报告、原单证据及 MR 状态。证据不足时保留现场",
      ],
      ["output", "归档分诊结果", "记录待补信息和下一轮候选"],
      [
        "output",
        "提交 MR 并记录回执",
        "仅在已有授权且验证通过时提交，回读确认后归档，不自动合并",
      ],
    ],
    [
      [0, 1],
      [1, 2],
      [2, 3, "yes"],
      [2, 4, "no"],
      [3, 5],
      [4, 6],
      [5, 7],
    ],
  ),
  template(
    "URM 转 Issue",
    [
      ["schedule", "每日检查", "每天 06:15"],
      ["mcp", "只读拉取反馈", "feedback.list"],
      ["skill", "查重与分诊", "feedback-triage"],
      ["condition", "已有对应工单？", "存在同一问题且原件已核实"],
      ["agent", "核对增量证据", "仅在有新证据时补充原单"],
      ["agent", "整理新工单", "核对复现步骤、影响版本和验收范围"],
      ["output", "核实登记回执", "缺失回执时不推进游标"],
    ],
    [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4, "yes"],
      [3, 5, "no"],
      [4, 6],
      [5, 6],
    ],
  ),
  template(
    "多机派单",
    [
      ["schedule", "定时检查", "每 10 分钟"],
      ["script", "核对上轮回执", "先核实远端结果、MR 和执行锁"],
      [
        "condition",
        "可安全派单？",
        "Windows 或 Linux 且目标机空闲，无锁、无在办 MR，最多两次，间隔至少六小时",
      ],
      ["script", "按平台分配机器", "每台机器同时只接一单"],
      ["output", "留待下轮", "保留原执行，不重复派单"],
      ["output", "记录派单结果", "等待远端回执"],
    ],
    [
      [0, 1],
      [1, 2],
      [2, 3, "yes"],
      [2, 4, "no"],
      [3, 5],
    ],
  ),
  template("运行巡检", [
    ["schedule", "定时巡检", "每小时 50 分"],
    ["script", "读取本地快照", "核对转单、领取、复盘进度与回执"],
    ["agent", "分析异常", "只读检查，区分排队、失败与回执缺失，不接单或清锁"],
    ["output", "更新异常清单", "仅在清单变化时提醒"],
  ]),
  template("研发复盘", [
    ["schedule", "每日复盘", "每天 07:10"],
    ["script", "提取已合入 MR", "近 14 天本地快照，每批最多 10 条"],
    ["agent", "归纳问题与证据", "逐批核验，回执不完整则停止"],
    ["approval", "评审规则建议", "是否批准本轮规则变更建议？"],
    ["output", "生成复盘报告", "记录建议和审批结果"],
  ]),
];
examples[0].nodes[3].retries = 2;
export const blank = template("未命名工作流", [
  ["manual", "手动触发", "输入任务目标"],
]);
const guidance = [
  ["生成本轮检查窗口", "错峰等待共用锁，超时保留原任务"],
  ["输出就绪工单清单和跳过原因", "查询失败时保留原状态，不能按无工单处理"],
  [
    "是 → 领取并修复；否 → 处理待分诊反馈",
    "锁或在办状态不明时暂停，不重复领取",
  ],
  [
    "返回修复补丁、测试报告和工单引用",
    "明确失败后按预算重试，交付未确认时只读核实",
  ],
  ["汇总待补信息、复现线索和优先级", "证据不全时记录缺口，不直接转开发"],
  ["确认测试通过，关联版本和报告一致", "验证受阻时保留证据，不提交 MR"],
  ["保存本轮分诊清单", "记录未决项，留待下次核对"],
  ["核实 MR 引用与原单回执", "先读回状态，禁止重复提交"],
];
examples[0].nodes.forEach((n, i) => {
  [n.result, n.failure] = guidance[i];
});
