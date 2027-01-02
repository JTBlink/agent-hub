import { firstBook } from "../../../src/features/agent-team/model";
import { roster } from "../../../src/features/agent-team/rooms";
export { audience, roster } from "../../../src/features/agent-team/rooms";
export type { Room } from "../../../src/features/agent-team/model";
export const defaults = firstBook("协调任务分派，跟进执行与验收。");
export type Person = {
  id: string;
  name: string;
  role: string;
  tool: string;
  host: string;
  memory: string;
  notes?: Record<string, string>;
  skills: string;
  projects: string[];
};
export const projects = ["agent-hub", "desktop", "agent-flow"];
export const coco: Person = {
  ...defaults.people[0],
  tool: "Codex",
  host: "本机",
  skills: "问题分诊、回归验证",
  projects: projects.slice(0, 2),
  notes: { desktop: "回归需覆盖 macOS 和 Windows。" },
  memory: "优先用中文回复。交付时附上复现步骤和验证结果。",
};
export const plans = [
  ["URM 转 Issue", "每天 06:15", "查重并登记反馈"],
  ["自动修复与分诊", "每 15 分钟", "复现问题、修复与验证"],
  ["多机派单", "每 10 分钟", "匹配执行设备并核对回执"],
  ["运行巡检", "每小时 50 分", "检查异常和缺失回执"],
  ["研发复盘", "每天 07:10", "汇总合入与验证结果"],
];
export type Job = {
  discussion?: number;
  body?: string;
  criteria?: string;
  roomId?: string;
  reviewer?: string;
  thread?: string;
  id: number;
  name: string;
  owner: string;
  project: string;
  stage: number;
  notes: string[];
  source: string;
};
export const states = ["待处理", "进行中", "待验收", "已归档"];
export const examples: Job[] = [
  {
    id: 1416,
    roomId: "auto-room",
    thread: "auto",
    name: "升级后个人词库同步失败",
    project: "desktop",
    stage: 2,
    owner: "coco",
    source: plans[1][0],
    notes: [
      "已复现升级后首次同步失败。",
      "补齐迁移完成后的同步触发条件。",
      "macOS 回归已通过，等待 Windows 验证结果。",
    ],
  },
  {
    id: 1428,
    roomId: "dev-room",
    thread: "dev",
    name: "排查首次启动时的配置加载延迟",
    project: "agent-hub",
    stage: 1,
    owner: "coco",
    source: plans[3][0],
    notes: ["已收集启动日志，正在对比耗时。"],
  },
  {
    id: 1431,
    name: "整理本周用户反馈",
    project: "desktop",
    stage: 0,
    owner: "coco",
    source: plans[0][0],
    notes: [],
  },
  {
    id: 1389,
    name: "修复深色主题下的菜单对比度",
    project: "agent-hub",
    stage: 3,
    owner: "coco",
    source: plans[1][0],
    notes: ["已完成浅色和深色主题回归。"],
  },
];
export type Line = {
  from?: string;
  name?: string;
  body: string;
  at: string;
  job?: number;
  requirement?: number;
};
export type Chat = {
  images?: import("../../../src/lib/deliveryImages").DraftImage[];
  choice?: import("../../../src/lib/chatModels").ModelChoice;
  native?: boolean;
  openedAt?: number;
  id: string;
  owner: string;
  title: string;
  project: string;
  draft: string;
  lines: Line[];
  seat?: string;
  context?: boolean;
};
export function discussion(chat: Chat) {
  return chat.lines.filter((message) => !message.job && !message.requirement);
}

export const chats: Chat[] = [
  {
    id: "report",
    owner: "coco",
    title: "词库同步问题跟进",
    project: "desktop",
    draft: "",
    lines: [
      { body: "帮我看下词库同步的问题，修复进展怎么样了？", at: "10:24" },
      {
        from: "coco",
        name: "Coco",
        body: "修复已经提交，macOS 回归通过。Windows 还缺一份验证结果，我把任务留在了 AutoTeam 的待验收列表。",
        at: "10:25",
        job: 1416,
      },
      { body: "还需要我做什么？", at: "10:26" },
      {
        from: "coco",
        name: "Coco",
        body: "建议先核对 Windows 的运行记录，确认升级后首次同步正常，再验收归档。",
        at: "10:26",
      },
    ],
  },
  {
    id: "startup",
    owner: "coco",
    title: "启动耗时对比",
    project: "agent-hub",
    draft: "",
    lines: [
      { body: "启动慢的问题有进展吗？", at: "09:32" },
      {
        body: "日志已收集，正在对比初始化和配置读取两个阶段。",
        job: 1428,
        from: "coco",
        name: "Coco",
        at: "09:33",
      },
    ],
  },
  {
    id: "feedback",
    owner: "coco",
    title: "用户反馈整理",
    project: "desktop",
    draft: "",
    lines: [
      { body: "本周反馈有哪些？", at: "昨天" },
      {
        body: "反馈汇总已加入待处理列表，可以在任务页查看进度。",
        job: 1431,
        from: "coco",
        name: "Coco",
        at: "昨天",
      },
    ],
  },
];
export const clock = () =>
  new Date().toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });

// Fictional conversations for reviewing the combined workspace. Product defaults stay unchanged.
export const demoPeople: Person[] = [
  coco,
  {
    ...coco,
    id: "reviewer",
    name: "Reviewer",
    role: "检查代码变更，核对回归结果",
    tool: "Claude Code",
    projects: [...projects],
    memory: "",
    notes: {},
    skills: "代码评审",
  },
  {
    ...coco,
    id: "builder",
    name: "Builder",
    role: "构建桌面版本，验证安装包",
    host: "build-01",
    projects: ["desktop"],
    memory: "",
    notes: {},
    skills: "构建、打包",
  },
];
export const demoRooms = [
  {
    ...roster("AgentHub 开发组", ["coco", "reviewer", "builder"]),
    id: "dev-room",
  },
  { ...roster("AutoTeam", ["coco", "builder"]), id: "auto-room" },
];

export const demoChats: Chat[] = [
  {
    id: "dev",
    owner: "dev-room",
    project: "agent-hub",
    title: "工作区侧栏",
    draft: "",
    lines: [
      { body: "检查工作空间切换后是否保留聊天草稿。", at: "10:42" },
      {
        from: "reviewer",
        name: "Reviewer",
        body: "我会核对切换项目、切换终端和返回群聊这三条路径。",
        at: "10:43",
      },
      {
        from: "coco",
        name: "Coco",
        body: "还需要覆盖窄窗口。可以把这条检查分给 Reviewer，结果回到这里验收。",
        at: "10:44",
      },
    ],
  },
  {
    id: "review",
    owner: "reviewer",
    project: "agent-hub",
    title: "检查分屏",
    draft: "",
    lines: [
      { body: "检查两个分屏是否会串用草稿。", at: "10:34" },
      {
        from: "reviewer",
        name: "Reviewer",
        body: "正在对照两个窗格的会话记录。",
        at: "10:35",
      },
    ],
  },
  ...chats.slice(0, 1),
  {
    id: "auto",
    owner: "auto-room",
    project: "desktop",
    title: "构建验收",
    draft: "",
    lines: [
      { body: "升级后的词库同步修好了吗？", at: "10:19" },
      {
        from: "coco",
        name: "Coco",
        body: "已提交修复，macOS 升级后首次启动可以同步个人词库，Windows 尚未验证。",
        at: "10:20",
      },
      {
        from: "system",
        name: "任务",
        body: "已关联当前任务。",
        at: "10:20",
        job: 1416,
      },
    ],
  },
  {
    id: "build",
    owner: "builder",
    project: "desktop",
    title: "安装包验证",
    draft: "",
    lines: [
      { body: "昨天的安装包验证通过了吗？", at: "09:52" },
      {
        from: "builder",
        name: "Builder",
        body: "macOS 安装包已验证通过。",
        at: "09:53",
      },
    ],
  },
  ...chats.slice(1),
];
