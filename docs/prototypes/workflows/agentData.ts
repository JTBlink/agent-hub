import { sessionProviders } from "../../../src/lib/terminalAgents";
export type Ticket = {
  id: number;
  title: string;
  platform: string;
  lane: number;
  step?: [number, string];
  owner?: string;
  sourceRoom?: string;
  activity: string;
  next: string;
  blocked?: boolean;
  log?: string[];
  mr?: number;
  merged?: boolean;
};
export const sampleTickets: Ticket[] = [
  {
    id: 1428,
    title: "休眠唤醒后无法切换输入法",
    platform: "Windows",
    lane: 0,
    step: [1, "n5"],
    activity: "缺少复现日志",
    next: "补齐环境版本和日志，再核对是否为已有问题。",
    blocked: true,
  },
  {
    id: 1426,
    title: "切换应用后候选栏位置偏移",
    platform: "macOS",
    lane: 0,
    step: [1, "n3"],
    activity: "正在核对重复反馈",
    next: "比对版本和复现步骤，决定补充原单还是新建。",
  },
  {
    id: 1424,
    title: "快捷键切换后首个字符丢失",
    platform: "macOS",
    lane: 1,
    step: [0, "n4"],
    activity: "Codex 正在复现",
    next: "补充失败测试并修复，交给本机验证。",
  },
  {
    id: 1421,
    title: "多屏缩放下候选词窗口被遮挡",
    platform: "Windows",
    lane: 1,
    step: [2, "n6"],
    activity: "工作站 A 正在验证",
    next: "远端结束后读回报告和 MR，再释放执行锁。",
  },
  {
    id: 1419,
    title: "登录后输入法服务未自动启动",
    platform: "Linux",
    lane: 1,
    step: [2, "n4"],
    activity: "已分配到工作站 B",
    next: "检查远端接收状态，同一台设备同时只处理一单。",
  },
  {
    id: 1416,
    title: "升级后个人词库同步失败",
    platform: "Windows",
    lane: 2,
    step: [2, "n2"],
    activity: "远端回执缺失",
    next: "先核对远端执行记录与已提交的 MR，确认结果前不重复派单。",
    blocked: true,
  },
  {
    id: 1414,
    title: "切换中英文后状态图标未刷新",
    platform: "macOS",
    lane: 2,
    step: [0, "n6"],
    activity: "等待外部回归报告",
    next: "检查报告对应的构建版本，再确认是否满足交付条件。",
  },
  {
    id: 1412,
    title: "修复高分屏下的工具栏错位",
    platform: "Linux",
    lane: 3,
    step: [2, "n2"],
    activity: "已提交，等待评审",
    next: "等待评审与合入。提交 MR 不代表工单已关闭。",
    mr: 318,
  },
  {
    id: 1409,
    title: "修复自定义短语导入时的乱码",
    platform: "macOS",
    lane: 3,
    step: [4, "n3"],
    activity: "已合入，复盘中",
    next: "关联本次修复与测试证据，整理复盘建议。",
    mr: 315,
    merged: true,
  },
];

export const hosts = [
  "本机 · macOS",
  "工作站 A · Windows",
  "工作站 B · Linux",
  "备用机 · 离线",
];
export const tools = sessionProviders.map((p) => p.label);
export type Member = {
  id: string;
  name: string;
  goal: string;
  host: number;
  tool: string;
  memory: string;
  skills: string;
  team: boolean;
};
export const leader = "lead";
export const defaultAgent: Member = {
  id: leader,
  name: "Coco",
  goal: "负责反馈分诊、任务分派和结果核验。",
  host: 0,
  tool: tools[0],
  memory: "",
  skills: "任务规划、协作分派、进度跟踪",
  team: true,
};
export const members: Member[] = [
  {
    ...defaultAgent,
    goal: "接收反馈，协调缺陷修复、验证与交付。",
    host: 0,
    tool: tools[0],
    memory: "同一工单只安排一位开发者写入。远端回执缺失时，先核对原运行。",
    skills: "工单分诊、任务派发、研发复盘",
    team: true,
  },
  {
    id: "triage",
    name: "分诊员",
    goal: "核对反馈来源，补齐复现条件并查重。",
    host: 0,
    tool: tools[1],
    memory: "登记前先核对关联工单。",
    skills: "工单分诊",
    team: true,
  },
  {
    id: "fix",
    name: "修复员",
    goal: "复现缺陷，提交补丁并说明回归范围。",
    host: 0,
    tool: tools[0],
    memory: "每个修复附带一条失败用例。",
    skills: "缺陷诊断、测试驱动开发",
    team: true,
  },
  {
    id: "review",
    name: "审查员",
    goal: "独立审查候选版本的风险与测试覆盖。",
    host: 0,
    tool: tools[1],
    memory: "只读审查，按风险高低反馈。",
    skills: "代码审查",
    team: true,
  },
  {
    id: "win",
    name: "Windows 验证员",
    goal: "在目标机器回归测试，核对版本和交付证据。",
    host: 1,
    tool: tools[0],
    memory: "报告需包含系统版本和构建号。",
    skills: "回归测试",
    team: true,
  },
  {
    id: "linux",
    name: "Linux 构建员",
    goal: "构建 Linux 版本，检查产物和安装流程。",
    host: 2,
    tool: tools[0],
    memory: "",
    skills: "构建验证",
    team: true,
  },
  {
    id: "notes",
    name: "文档助手",
    goal: "整理版本说明与交付记录。",
    host: 3,
    tool: tools[1],
    memory: "",
    skills: "文档整理",
    team: false,
  },
];
export const specialists = members.filter(
  (m) => m.id === "win" || m.id === "fix",
);
export function withExamples(people: Member[], templates = specialists) {
  const names = new Set(people.map((m) => m.name.toLowerCase()));
  const extras = templates
    .filter((m) => !people.some((p) => p.id === m.id))
    .map((m) => {
      let name = m.name;
      while (names.has(name.toLowerCase())) name += " (示例)";
      names.add(name.toLowerCase());
      return { ...m, name };
    });
  return [
    ...people.map((m) => (m.id === leader ? { ...m, team: true } : m)),
    ...extras,
  ];
}
const owners: Record<number, string> = {
  1428: leader,
  1426: leader,
  1424: "fix",
  1421: "win",
  1419: "fix",
  1416: "win",
  1414: "win",
  1412: "fix",
  1409: leader,
};
export function handler(t: Ticket) {
  return t.owner ?? owners[t.id] ?? leader;
}
export function visibleTickets(id: string, tickets: Ticket[]) {
  return tickets.filter((t) => id === leader || handler(t) === id);
}
export function resolveBlock(t: Ticket, reply: string): Ticket {
  if (!t.blocked) return t;
  if (t.id === 1416)
    return {
      ...t,
      blocked: false,
      activity: "已找回 R7 报告，等待评审",
      next: "核对回归范围与审查意见后再确认交付。",
      log: [
        ...(t.log ?? []),
        "工作站 A · 原运行已返回 R7 验证报告，未重复派单。",
      ],
    };
  if (!reply.trim()) return t;
  return {
    ...t,
    blocked: false,
    activity: "已补充信息，等待分诊",
    next: "分诊员核对新增信息和重复反馈。",
    log: [...(t.log ?? []), "已补充 · " + reply.trim()],
  };
}
export type Assignment = {
  plan?: number;
  returned?: boolean;
  description?: string;
  title: string;
  done: boolean;
  participants: {
    member: string;
    displayName: string;
    host: number;
    tool: string;
    reported: boolean;
  }[];
};
export function available(m: Member) {
  return m.host !== hosts.length - 1;
}
export function assign(title: string, team: Member[]): Assignment | undefined {
  if (
    !title.trim() ||
    !team.length ||
    team.some((m) => !available(m)) ||
    new Set(team.map((m) => m.id)).size !== team.length
  )
    return;
  return {
    title: title.trim(),
    done: false,
    participants: team.map((m) => ({
      member: m.id,
      displayName: m.name,
      host: m.host,
      tool: m.tool,
      reported: false,
    })),
  };
}
export function suggestMembers(text: string, options: Member[]) {
  return options
    .filter((m) => text.includes(m.name))
    .sort((a, b) => text.indexOf(a.name) - text.indexOf(b.name));
}
export function progress(job: Assignment) {
  return job.participants.filter((p) => p.reported).length;
}
export function accept(job: Assignment) {
  return progress(job) === job.participants.length
    ? { ...job, done: true }
    : job;
}
