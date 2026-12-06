import standard from "../../../products/standard.json";
import { modules } from "../../../products/workbench.json";
import zh from "../../../src/i18n/zh.json";

export const groups = { sidebar: "侧边栏入口", experiment: "实验性功能" };
type Group = keyof typeof groups;
export type Overrides = Partial<Record<string, "on" | "off">>;

interface Entry {
  id: string;
  name: string;
  icon: string;
  defaultOn: boolean;
  group?: Group;
  description?: string;
}

const data: Partial<Record<string, string>> = {
  herdr: "打开 Herdr 工作空间与 Agent 会话。",
  search: "从工作台搜索当前工作树中的文件和内容。",
  git: "查看更改、提交记录与分支。",
  tasks: "浏览已连接代码平台的任务和流水线。",
  automation: "管理本机定时任务和查看运行结果。",
  traces: "查看 Agent 会话与活动记录。",
  preview: "打开网页、HTML 和 Markdown 预览工作区。",
  ports: "查看本机监听端口与关联进程。",
  skills: "浏览技能库及已部署的技能。",
  discover: "查找可安装的技能和自动化任务。",
  applications: "管理本机与远程机器上的应用和开发工具。",
};

function moduleLabel(key: string): string {
  const [section, name] = key.split(".");
  if (!name) return key;
  const labels = zh[section as keyof typeof zh] as Record<string, string>;
  return labels[name];
}

function fromModule(id: string): Entry {
  const module = modules[id as keyof typeof modules];
  const description = data[id];
  return {
    id,
    name: "label" in module ? moduleLabel(module.label) : "Herdr",
    icon: "icon" in module ? module.icon : "terminal",
    defaultOn: true,
    group: description ? "sidebar" : undefined,
    description,
  };
}

const aiNative: Entry = {
  id: "ai-native",
  name: "AI Native",
  icon: "beaker",
  defaultOn: false,
  group: "experiment",
  description:
    "启用 AI Native 工作台及侧边栏入口，可编排需求、开发与验收流程。",
};

export const primaryEntries = [
  ...standard.sidebar.primary.map(fromModule),
  aiNative,
];
export const bottomEntries = standard.sidebar.bottom.map(fromModule);
export const flags = primaryEntries.filter(
  (entry) => entry.group !== undefined,
);
export type Flag = (typeof flags)[number];

export function isEnabled(entry: Entry, overrides: Overrides) {
  const override = overrides[entry.id];
  return override !== undefined ? override === "on" : entry.defaultOn;
}
