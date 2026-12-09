# 开发代理规则导航

按规则的作用范围选择维护位置。工具入口引用共享规则，详细规则在对应主题文档中维护。

| 内容               | 维护位置                                                                            | 约定                                                                            |
| ------------------ | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| 全仓必读规则       | 根目录 [AGENTS.md](../../AGENTS.md)                                                 | 写任务入口、全仓约束、交付边界和详细规范链接。                                  |
| 模块专属规则       | 对应模块目录下的 `AGENTS.md`                                                        | 模块有独立约束时就近记录。根目录继续维护全仓约定。                              |
| 工程规范和检查方法 | [docs/standards/](../standards/README.md)                                           | 按主题维护编码、构建、测试、交付和 [Git 工作流](../standards/git-workflow.md)。 |
| 可复用工作流       | [.agents/skills/](../../.agents/skills/)                                            | 每个工作流以自身的 `SKILL.md` 为入口，按需读取参考资料。                        |
| 工具专用入口       | [CLAUDE.md](../../CLAUDE.md)、[Copilot 指令](../../.github/copilot-instructions.md) | 引用根目录 `AGENTS.md`。工具独有的设置随其使用入口维护。                        |
| 个人跨仓库偏好     | 对应工具的用户级配置                                                                | 个人偏好留在用户环境。                                                          |

需求范围、负责人、依赖和验收结果按 [Issue 管理规范](issue-tracker.md)记录，分诊采用[统一标签](triage-labels.md)。架构决策放在 [docs/adr/](../adr/README.md)，需求原型按 [docs/prototypes/](../prototypes/README.md)登记。[领域与架构文档入口](domain.md)用于查找项目背景。

官方入口说明见 [Codex AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md)、[Claude Code 项目指令](https://code.claude.com/docs/en/memory#share-one-file-with-other-coding-tools)和 [GitHub Copilot 自定义指令](https://docs.github.com/en/copilot/concepts/prompting-and-context/custom-instructions)。
