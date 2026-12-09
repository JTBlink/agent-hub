# AgentHub 协作指南

<!-- agent-hub-task-workflow: github=ask-matt -->

全仓必读约定放在本文件。模块专属约定放在对应目录的 `AGENTS.md`。详细工程规范和可复用工作流的位置见 [开发代理规则导航](docs/agents/README.md)。

## 任务与交付

- GitHub 研发任务由 `ask-matt` 分诊。用 `gh` 在 [GitHub Issues](docs/agents/issue-tracker.md) 跟踪需求、依赖、验证结果和版本里程碑。见[分诊标签](docs/agents/triage-labels.md)。
- 开工前核对任务归属，优先复用已有检出。确需隔离时，按 [Worktree 目录与命名](docs/standards/git-workflow.md#worktree-目录与命名)创建。创建者负责验证、合入和清理，接手人确认后转移责任。
- 同一仓库由一名负责人协调主线更新。交付前核对本地和远端目标 SHA，可快进时复用同一个已验收候选，先合入本地再按授权推送。平台生成新合入 SHA 后，先回验并同步基线，再推进下一项交付。见 [Git 工作流](docs/standards/git-workflow.md)。

## 按任务读取

- 开发、文档和评审使用 [agent-hub-dev](.agents/skills/agent-hub-dev/SKILL.md)。先读 [CONTEXT.md](CONTEXT.md)、相关 Issue 和 [ADR](docs/adr/README.md)，再沿[目录导航](docs/architecture/directory-structure.md)核对实际调用方。
- 构建、UI、测试和提交统一查[开发规范](docs/standards/README.md)。原型放在 `docs/prototypes/<名称>/`，按[原型目录](docs/prototypes/README.md)登记。
- 修改 CLI 命令、参数、输出或行为时，同次交付[同步并回验公开 Skill](docs/standards/development.md#cli-文档与技能同步)。
- 维护任务存储、执行器或模板时，读[定时任务本地记录规范](docs/architecture/automation-records.md)与[任务编写规范](docs/product/automation-authoring.md)。任务运行时以任务包、目标项目及授权的业务 Skill 为依据。涉及 Agent 启动、投递或恢复时复用[共享执行入口](docs/architecture/agent-launch.md)，结果不明时先核验原执行。
- 仓库与分发内容面向公众。组织专属流程和个人数据留在其所属环境，示例遵循[隐私规范](docs/standards/coding-standards.md#隐私与示例数据)。
- 桌面版和 SDK 的版本准备、发布及续发使用 [agent-hub-release](.agents/skills/agent-hub-release/SKILL.md)。单独维护 Actions 时使用 `github-cli` 和 [CI/CD 配置](docs/release/ci-cd.md)。
