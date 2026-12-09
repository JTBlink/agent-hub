import type { Agent } from "./api";

export const agentColors: Record<Agent, string> = {
  codex: "var(--color-chart-codex)",
  claude: "var(--color-chart-claude)",
};

export const projectChartColors = [
  "var(--color-chart-activity)",
  agentColors.codex,
  "var(--color-chart-model)",
  agentColors.claude,
];

export const otherProjectColor = "var(--color-chart-reference)";
