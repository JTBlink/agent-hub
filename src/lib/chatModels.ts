import type { HerdrAgent } from "./terminalAgents";

export type ChatModel = {
  model: string;
  label: string;
  efforts: string[];
  effort?: string | null;
  fastTier?: string | null;
  isDefault?: boolean;
};
export type ModelTool = "codex" | "claude";
export type ModelChoice = {
  tool: ModelTool;
  model: string;
  label: string;
  effort?: string;
  serviceTier?: string;
};
export function hasModelCatalog(tool: HerdrAgent): tool is ModelTool {
  return tool === "codex" || tool === "claude";
}
export function selectModel(
  tool: ModelTool,
  row: ChatModel,
  current?: ModelChoice,
): ModelChoice {
  const effort =
    current?.effort && row.efforts.includes(current.effort)
      ? current.effort
      : (row.effort ?? undefined);
  const fast = current?.serviceTier && current.serviceTier !== "default";
  return {
    tool,
    model: row.model,
    label: row.label,
    effort,
    serviceTier:
      tool === "codex" ? (fast && row.fastTier) || "default" : undefined,
  };
}
export function effortLabel(value: string, extraHigh: string) {
  return value === "xhigh"
    ? extraHigh
    : value.charAt(0).toUpperCase() + value.slice(1);
}
