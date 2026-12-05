import {
  ClipboardPaste,
  Code2,
  Columns2,
  Globe,
  PanelsTopLeft,
  Plus,
  Rows2,
  Square,
  Terminal,
  Zap,
  type LucideIcon,
} from "lucide-react";

export type Shortcut = {
  id: string;
  label: string;
  description: string;
  agent?: string;
  icon: string;
  visible: boolean;
  target: string;
  scheme: string;
  schemeName?: string;
};

/** New terminal is fixed in the top toolbar and is not duplicated in the configurable list. */
export const NEW_TERMINAL: Shortcut = {
  id: "terminal",
  label: "新建终端",
  icon: "terminal",
  description: "在当前项目打开终端",
  visible: true,
  target: "embedded",
  scheme: "default",
};

export const ICONS: Record<string, LucideIcon> = {
  terminal: Terminal,
  code: Code2,
  split: Columns2,
  rows: Rows2,
  paste: ClipboardPaste,
  stop: Square,
  browser: Globe,
  panels: PanelsTopLeft,
  spark: Zap,
  plus: Plus,
};

export const AVAILABLE: Shortcut[] = [
  {
    id: "codex",
    label: "Codex",
    agent: "codex",
    icon: "agent",
    description: "在当前项目启动 Codex",
    visible: true,
    target: "herdr",
    scheme: "default",
  },
  {
    id: "claude",
    label: "Claude Code",
    agent: "claude_code",
    icon: "agent",
    description: "在当前项目启动 Claude Code",
    visible: true,
    target: "herdr",
    scheme: "default",
  },
  {
    id: "claude-teams",
    label: "Claude Agent Teams",
    agent: "claude_teams",
    icon: "agent",
    description: "在当前项目启动 Claude Agent Teams",
    visible: true,
    target: "herdr",
    scheme: "default",
  },
  {
    id: "opencode",
    label: "OpenCode",
    agent: "opencode",
    icon: "agent",
    description: "在当前项目启动 OpenCode",
    visible: true,
    target: "herdr",
    scheme: "default",
  },
  {
    id: "hermes",
    label: "Hermes Agent",
    agent: "hermes",
    icon: "agent",
    description: "在当前项目启动 Hermes Agent",
    visible: true,
    target: "herdr",
    scheme: "default",
  },
  {
    id: "split",
    label: "左右分屏",
    icon: "split",
    description: "拆分当前终端面板",
    visible: true,
    target: "current",
    scheme: "default",
  },
  {
    id: "split-down",
    label: "上下分屏",
    icon: "rows",
    description: "上下拆分当前终端面板",
    visible: true,
    target: "current",
    scheme: "default",
  },
  {
    id: "paste",
    label: "粘贴",
    icon: "paste",
    description: "粘贴到当前终端",
    visible: true,
    target: "current",
    scheme: "default",
  },
  {
    id: "browser",
    label: "预览与浏览",
    icon: "browser",
    description: "打开项目预览",
    visible: true,
    target: "current",
    scheme: "default",
  },
  {
    id: "layout",
    label: "面板布局",
    icon: "panels",
    description: "切换当前面板布局",
    visible: true,
    target: "current",
    scheme: "default",
  },
];

export const initialShortcuts = (): Shortcut[] => [
  { ...AVAILABLE[0], label: "Codex · 默认" },
  {
    ...AVAILABLE[0],
    id: "codex-review",
    label: "Codex · 审查",
    icon: "code",
    target: "embedded",
    scheme: "review",
  },
  ...AVAILABLE.filter((item) =>
    ["claude", "split", "split-down", "paste"].includes(item.id),
  ).map((item) => ({ ...item })),
];
