# 开发代理规则导航

从根 [AGENTS.md](../../AGENTS.md) 开始。规则正文集中在 `.agents/rules/`，顶层存放 [跨仓通用规则](../../.agents/rules/README.md)，`project/` 存放 [AgentHub 项目规则](../../.agents/rules/project/README.md)。可调用工作流查 [.agents/skills/](../../.agents/skills/)。

[CLAUDE.md](../../CLAUDE.md)和 [Copilot 指令](../../.github/copilot-instructions.md)引用根入口。模块需要专属上下文时，可在相应模块用 `AGENTS.md` 引用适用规则。个人跨仓库偏好使用对应工具的用户级配置。

需求范围、负责人、依赖和验收结果按 [Issue 管理规范](../../.agents/rules/project/issue-tracker.md)记录，分诊采用[统一标签](../../.agents/rules/project/triage-labels.md)。架构决策放在 [docs/adr/](../adr/README.md)，需求原型按 [docs/prototypes/](../prototypes/README.md)登记。[领域与架构文档入口](../../.agents/rules/project/domain.md)用于查找项目背景。

官方入口说明见 [Codex AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md)、[Claude Code 项目指令](https://code.claude.com/docs/en/memory#share-one-file-with-other-coding-tools)和 [GitHub Copilot 自定义指令](https://docs.github.com/en/copilot/concepts/prompting-and-context/custom-instructions)。
