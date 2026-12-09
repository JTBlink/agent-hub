# AgentHub 协作指南

<!-- agent-hub-task-workflow: github=ask-matt -->

- GitHub 研发任务由 `ask-matt` 分诊。用 `gh` 在 [GitHub Issues](docs/agents/issue-tracker.md) 跟踪需求、依赖、验证结果和版本里程碑。见[分诊标签](docs/agents/triage-labels.md)。
- 开发、文档和评审使用 [agent-hub-dev](.agents/skills/agent-hub-dev/SKILL.md)。先读 [CONTEXT.md](CONTEXT.md)、相关 Issue 和 [ADR](docs/adr/README.md)，再沿[目录导航](docs/architecture/directory-structure.md)核对实际调用方。
- 构建、UI、测试和提交统一查[开发规范](docs/standards/README.md)。原型放在 `docs/prototypes/<名称>/`，按[原型目录](docs/prototypes/README.md)登记。
- 开工前核对任务归属并优先复用已有 worktree。创建者负责验证、合入和清理，交接经接手人确认后转移责任。确需隔离时，在仓库同级的 `agent-hub-worktrees/` 下建检出。有单一 Issue 时用 `work-issue-<编号>`，否则用 `work-<任务名>`。见 [Worktree 目录与命名](docs/standards/commit-conventions.md#worktree-目录与命名)。
- 各任务可在独立 worktree 并行推进，主线更新按[并行交接规则](docs/standards/commit-conventions.md#并行推进与交接)串行处理。交付先合入并验证本地 `main`，再按授权推送。范围、分叉处理与清理见[主线提交与分支收尾](docs/standards/commit-conventions.md#主线提交与分支收尾)。
- 修改 CLI 命令、参数、输出或行为时，同次交付[同步并回验公开 Skill](docs/standards/development.md#cli-文档与技能同步)。
- 维护任务存储、执行器或模板时，读[定时任务本地记录规范](docs/architecture/automation-records.md)与[任务编写规范](docs/product/automation-authoring.md)。任务运行时以任务包、目标项目及授权的业务 Skill 为依据。涉及 Agent 启动、投递或恢复时复用[共享执行入口](docs/architecture/agent-launch.md)，结果不明时先核验原执行。
- 仓库与分发内容面向公众。组织专属流程和个人数据留在其所属环境，示例遵循[隐私规范](docs/standards/coding-standards.md#隐私与示例数据)。
- 桌面版和 SDK 的版本准备、发布及续发使用 [agent-hub-release](.agents/skills/agent-hub-release/SKILL.md)。单独维护 Actions 时使用 `github-cli` 和 [CI/CD 配置](docs/release/ci-cd.md)。
