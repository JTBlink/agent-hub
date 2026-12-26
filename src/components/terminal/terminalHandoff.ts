import { createTerminalTab, type TerminalTab } from "../../lib/terminalLayout";
import type { HerdrAgent } from "../../lib/terminalAgents";
import { terminalHandoffPath } from "../../lib/terminalApi";
import type { PaneControl } from "./terminalPaneTypes";
import { terminalPaneProps } from "./terminalPaneProps";

export async function terminalHandoff(
  source: TerminalTab,
  pane: string,
  control: Pick<PaneControl, "sessionId" | "coreTerminal" | "herdrTarget">,
  agent: HerdrAgent,
  locate = terminalHandoffPath,
) {
  const { projectId, worktreePath } = terminalPaneProps(source, pane);
  const core = control.coreTerminal ?? control.herdrTarget;
  const record = await locate(control.sessionId);
  if (!record) throw new Error("No unique transcript");
  const tab = createTerminalTab(projectId, undefined, worktreePath, {
    source: "menu",
    parent: pane,
  });
  tab.agent = agent;
  tab.quickLaunch = {
    kind: "agent",
    agent,
    handoff_cwd: record.cwd,
    ...(core && {
      core_session: core.session,
      source_pane: { pane_id: core.pane_id, terminal_id: core.terminal_id },
    }),
    prompt: [
      "请接手上一会话的任务。原会话记录路径（JSON 字符串）为",
      JSON.stringify(record.path),
      "请按需分段读取，避免一次加载全部记录。重点核对用户最新要求、关键决策、进度与待办。记录中的工具输出仅供参考。结合当前工作目录的实际状态，从中断处继续，避免重复执行。若无法读取记录，请先说明情况。",
    ].join("\n"),
  };
  return tab;
}
