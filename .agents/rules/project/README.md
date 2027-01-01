# AgentHub 项目规则

本目录维护 AgentHub 专属的工程规则。跨仓时按来源提交同步 `.agents/rules/` 顶层的 [通用规则集](../README.md)。接入仓库从根 `AGENTS.md` 引用所需文件，在自己的 `project/` 目录维护命名、验证命令和平台门禁。按模块加载的入口使用相应目录的 `AGENTS.md`，可调用工作流放在 [Skills](../../skills/)。

开发约束和验收要求写入 `.agents/rules/project/` 的对应主题。[架构文档](../../../docs/architecture/directory-structure.md)说明当前实现。涉及公开 Skill 时，按[同步流程](development.md#cli-文档与技能同步)更新用户需要的操作步骤和排查方法，仓库维护流程留在本目录。

[CLAUDE.md](../../../CLAUDE.md)和 [Copilot 指令](../../../.github/copilot-instructions.md)引用根 [AGENTS.md](../../../AGENTS.md)。个人跨仓库偏好保存在工具的用户级配置中。各工具的入口见 [Codex AGENTS.md](https://learn.chatgpt.com/docs/agent-configuration/agents-md)、[Claude Code 项目指令](https://code.claude.com/docs/en/memory#share-one-file-with-other-coding-tools)和 [GitHub Copilot 自定义指令](https://docs.github.com/en/copilot/concepts/prompting-and-context/custom-instructions)。

## 任务与交付

- 按根 [AGENTS.md 的 Issue Skill 路由](../../../AGENTS.md#issue-skill-路由)选择 GitHub Issue 的处理流程。用 `gh` 在 [GitHub Issues](issue-tracker.md) 跟踪需求、依赖、验证结果和版本里程碑。见[分诊标签](triage-labels.md)。
- 开工前核对任务归属，优先复用已有检出。确需隔离时，按 [Worktree 目录与命名](git-workflow.md#worktree-目录与命名)创建。创建者负责验证、合入和清理，接手人确认后转移责任。
- 同一仓库由一名负责人协调主线更新。交付前核对本地和远端目标 SHA。日常交付在本地验证后快进推送 GitHub 主线，推送后的 CI 回写明确标记完成的 Issue。外部贡献可走 PR。见 [Git 工作流](git-workflow.md)。
- 已获准使用 PR 自动交付时，按[需求到合入的自动化方案](../../../docs/plans/github-pr-automation.md#已实现的项目入口)在草稿中记录当前提交的逐项验收，以便任务接续独立评审。

## 按任务读取

- 开发、文档和评审使用 [agent-hub-dev](../../skills/agent-hub-dev/SKILL.md)。先读 [CONTEXT.md](../../../CONTEXT.md)、相关 Issue 和 [ADR](../../../docs/adr/README.md)，再沿[目录导航](../../../docs/architecture/directory-structure.md)核对实际调用方。
- 构建、UI、测试和提交统一查[规范索引](#规范索引)。新功能设计、改版和原型工作先读[原型维护规则](prototypes.md)。修改正式实现时同步检查[相关原型](prototypes.md#随正式实现同步)。
- 修改 CLI 命令、参数、输出或行为时，同次交付[同步并回验公开 Skill](development.md#cli-文档与技能同步)。
- 维护任务存储、执行器或模板时，读[定时任务本地记录规范](automation-records.md)与[任务编写规范](automation-authoring.md)。任务运行时以任务包、目标项目及授权的业务 Skill 为依据。涉及 Agent 启动、投递或恢复时复用[共享执行入口](../../../docs/architecture/agent-launch.md)。结果不明时按[定位运行进度](automation-records.md#定位运行进度)核验原执行。
- 仓库与分发内容面向公众。组织专属流程和个人数据留在其所属环境，示例遵循[隐私规范](coding-standards.md#隐私与示例数据)。
- 桌面版和 SDK 的版本准备、发布及续发使用 [agent-hub-release](../../skills/agent-hub-release/SKILL.md)。单独维护 Actions 时使用 `github-cli` 和 [CI/CD 配置](ci-cd.md)。

## 规范索引

| 主题                             | 文档                                                                                                  |
| -------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 本机持久化与云同步目录           | [本机存储与云同步目录](coding-standards.md#本机存储与云同步目录)                                      |
| 编码、模块边界、复用、性能和测试 | [代码规范](coding-standards.md)                                                                       |
| 文件体量与拆分验证               | [文件体量与模块拆分规则](module-size.md)                                                              |
| 页面、交互、样式和文案           | [UI 规范](ui-guidelines.md)                                                                           |
| 共享组件、状态和交互契约         | [组件规范](component-guidelines.md)                                                                   |
| 开发环境、构建和本机 CLI         | [开发指南](development.md)                                                                            |
| 验证与交付                       | [交付规范](delivery.md)                                                                               |
| Worktree、主线交付、分叉与清理   | [Git 工作流](git-workflow.md)                                                                         |
| Git 提交格式与变更审查           | [提交规范](commit-conventions.md)                                                                     |
| Issue 管理与分诊                 | [Issue 管理](issue-tracker.md)、[分诊标签](triage-labels.md)                                          |
| 领域术语与文档职责               | [领域文档规则](domain.md)                                                                             |
| 构建、打包、安装与产品配置       | [构建与安装](build-and-install.md)、[产品开发](product-development.md)                                |
| 自动化编写和本地执行记录         | [任务编写](automation-authoring.md)、[本地记录](automation-records.md)                                |
| 桌面发布、SDK 发布和签名         | [桌面发布](release-flow.md)、[SDK 发布](sdk-release.md)、[CI/CD 配置](ci-cd.md)                       |
| Actions 修改与故障恢复           | [Actions 规范](actions.md)、[故障处理](actions-troubleshooting.md)                                    |
| 原型、帮助文档和产品截图         | [原型维护](prototypes.md)、[帮助维护](help-maintenance.md)、[截图维护](website-screenshots.md)        |
| 图标、OAuth 和桌面调试           | [图标资源](icon-assets.md)、[OAuth 维护](github-oauth-setup.md)、[WebView 调试](webview-debugging.md) |
