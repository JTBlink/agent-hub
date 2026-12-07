export const metrics = ["CPU", "内存", "磁盘"] as const;
export type Metric = (typeof metrics)[number];
export const ranges = ["30 分钟", "1 小时"] as const;
export type Range = (typeof ranges)[number];
export const thresholds = [90, 88, 90] as const;

export type Machine = {
  id: string;
  name: string;
  platform: string;
  source: "本机" | "Herdr 远程";
  connection: "在线" | "离线";
  sampling: "正常" | "等待首样" | "采样超时" | "历史读数";
  alert?: { metric: Metric; detail: string; since: string };
  used?: readonly [number, number, number];
  memory?: number;
  disk?: number;
  sampledAt?: string;
  age?: string;
  processes?: readonly {
    name: string;
    pid: number;
    cpu: number;
    memoryMiB: number;
    workspace?: { name: string; pane: string };
  }[];
};

const releaseWorkspace = { name: "agent-hub / release", pane: "编译 · Codex" };

const examples: Omit<Machine, "id">[] = [
  {
    name: "build-linux",
    platform: "Linux · x86_64",
    source: "Herdr 远程",
    connection: "在线",
    sampling: "正常",
    alert: { metric: "CPU", detail: "CPU 持续高于 90%", since: "14:28" },
    used: [92, 74, 63],
    memory: 64,
    disk: 512,
    sampledAt: "14:32:05",
    age: "刚刚",
    processes: [
      {
        name: "rustc",
        pid: 23814,
        cpu: 64.2,
        memoryMiB: 2867,
        workspace: releaseWorkspace,
      },
      {
        name: "cargo",
        pid: 23786,
        cpu: 15.3,
        memoryMiB: 411,
        workspace: releaseWorkspace,
      },
      { name: "node", pid: 15061, cpu: 8.4, memoryMiB: 972 },
    ],
  },
  {
    name: "mac-studio",
    platform: "macOS · arm64",
    source: "本机",
    connection: "在线",
    sampling: "正常",
    used: [28, 52, 44],
    memory: 64,
    disk: 1024,
    sampledAt: "14:32:05",
    age: "刚刚",
    processes: [
      { name: "WindowServer", pid: 401, cpu: 12.6, memoryMiB: 1331 },
      { name: "AgentHub", pid: 3730, cpu: 5.4, memoryMiB: 385 },
    ],
  },
  {
    name: "windows-ci",
    platform: "Windows · x86_64",
    source: "Herdr 远程",
    connection: "在线",
    sampling: "正常",
    used: [41, 61, 76],
    memory: 32,
    disk: 512,
    sampledAt: "14:32:02",
    age: "3 秒前",
    processes: [{ name: "MSBuild", pid: 14628, cpu: 22.8, memoryMiB: 1126 }],
  },
  {
    name: "gpu-worker",
    platform: "Linux · x86_64",
    source: "Herdr 远程",
    connection: "在线",
    sampling: "等待首样",
  },
  {
    name: "dev-arm",
    platform: "Linux · arm64",
    source: "Herdr 远程",
    connection: "在线",
    sampling: "采样超时",
    used: [36, 68, 52],
    memory: 16,
    disk: 256,
    sampledAt: "14:31:18",
    age: "47 秒前",
  },
  {
    name: "mac-mini",
    platform: "macOS · arm64",
    source: "Herdr 远程",
    connection: "离线",
    sampling: "历史读数",
    used: [17, 33, 55],
    memory: 32,
    disk: 512,
    sampledAt: "14:20:18",
    age: "11 分钟前",
  },
];

export const machines: Machine[] = examples.map((example) => ({
  ...example,
  id: example.name,
}));

const variable = [
  -7, -9, -1, -3, 0, 2, -5, -4, 3, 8, 0, -7, -12, -9, 0, 5, 1, -2, -3, 0,
];
const rising = [
  39, 34, 40, 48, 35, 52, 49, 56, 51, 61, 53, 59, 68, 65, 78, 70, 81, 76, 91,
  93, 91, 94, 92,
];

export function history(machine: Machine, metric: Metric, range: Range) {
  const current = machine.used?.[metrics.indexOf(metric)];
  if (current === undefined) return [];
  const incident = machine.alert?.metric === metric;
  const scale = metric === "CPU" ? 1 : metric === "内存" ? 0.35 : 0.12;
  const length = range === "30 分钟" ? 31 : 61;
  return Array.from({ length }, (_, index) => {
    const fromEnd = index - length + 1;
    const value = incident
      ? (rising.at(fromEnd - 1) ?? 39) - 92
      : (variable.at((fromEnd % variable.length) - 1) ?? 0);
    return Math.round(Math.max(0, Math.min(100, current + value * scale)));
  });
}
