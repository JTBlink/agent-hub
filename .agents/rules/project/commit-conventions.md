# Git 提交规范

本仓库的提交说明统一使用中文，提交内容应与 GitHub Issue 保持可追溯。

## 提交标题

- 使用 Conventional Commits 格式：`<类型>(<范围>): <中文说明>`；范围可省略。
- 类型使用固定英文枚举：`feat`（功能）、`fix`（修复）、`docs`（文档）、`test`（测试）、`build`（构建）、`ci`（持续集成）、`refactor`（重构）、`chore`（杂项）。
- 类型和范围使用小写英文或项目约定短词，说明部分使用中文祈使语气，简洁描述一个明确事项。
- 标题不超过 72 个字符，不以句号结尾。
- 一个提交只处理一个主题；功能、修复、文档和格式化改动不要无关混杂。

示例：

```text
fix(agents): 修复未安装 Agent 的展示状态
test(release): 完善跨平台安装包验收
docs(security): 更新配置安全策略文档
```

涉及不兼容变更时，在类型后添加 `!`，并在正文说明迁移方式，例如：`feat(api)!: 删除旧版接口`。

## 提交正文

有对应 Issue 时，在提交正文中注明编号或链接。按交付方式选择标记。

- 直推 `main` 时，按[日常直接交付](ci-cd.md#日常直接交付)在提交末段写入 `AgentHub-Complete: #<number> <specSha>`，由 CI 验证后关闭 Issue。避免使用会提前关闭 Issue 的 `Closes`。
- 通过 PR 交付时，在 PR 正文中写入 `Closes #<number>`。
- 仅关联工作时，使用以下格式。

```text
Refs #<number>
```

正文应简要说明：

1. 改动范围和用户可见影响；
2. 兼容性、发布流程或安全边界变化（如有）；
3. 实际执行过的验证命令及结果。

示例：

```text
Refs #<number>

修复 Linux 安装包 smoke 测试的本地路径解析，并在原生 Runner
执行配置扫描、原子写入和 SQLite migration 验证。

验证：npm test -- --run；cargo test --manifest-path src-tauri/Cargo.toml。
```

## 主线提交与对齐

- 同一仓库同一时刻只由一名明确的负责人提交共享检出、更新本地 `main` 并交付远端 `main`。其他执行者在独立检出准备候选并交接来源 SHA、验证基线和结果。接手前核对上一项交付的实际状态。
- 每次更新主线前读取本地和远端 `main` 的实际 SHA。维护者的日常提交在验证后快进推送 GitHub 主线。通过推送后 CI 自动关闭 Issue 时，使用 [直接交付 trailer](ci-cd.md#日常直接交付)。交付后读回两端 SHA，再同步可以快进的本地主线。
- 平台重新生成 SHA 或按明确授权单独交付部分提交时，记录两端 SHA、共同祖先和已交付范围。两端分叉时，先保存原主线的恢复引用，从最新远端主线归集仍需交付的改动，并逐项核对内容覆盖。完成整批交付后，按[主线对齐条件](git-workflow.md#日常拉取)校准本地，读回确认两端 SHA 一致。部分交付后仍有待交付提交时，记录剩余范围，下一项交付从该记录和已读回的远端基线继续。

## 提交前检查

- 检查用户可见行为、发布流程和兼容性是否需要更新 `CHANGELOG.md` 的 `Unreleased`。
- 检查 Issue 状态、依赖、验证结果和 Milestone 是否已同步。
- 运行与改动相关的测试、格式检查、lint 和构建命令，并把结果写入正文。
- 验证结束后执行 `npm run app:prune`，按[构建产物保留规范](development.md#构建产物保留规范)清理过时产物。该命令自动等待并行编译并补跑。超时后待编译结束再补跑，清理成功后提交。
- 按[开发规范：审查与交付证据](coding-standards.md#审查与交付证据)检查性能与复用设计；有相关影响时，在提交正文记录成本判断、复用入口及实际验证证据。
- 清理真实用户名、邮箱、令牌和个人绝对路径；示例路径使用 `~/...` 或 `<workspace>`。
- 提交后确认工作区干净，远程 CI 结果与本地验证一致。
- 交付后的清理按[合入后自动清理](git-workflow.md#合入后自动清理)执行。

## 提交后清理发布检出

桌面发布只使用固定的同级发布检出。日常任务的 worktree 按[主线提交与分支收尾](git-workflow.md#主线提交与分支收尾)管理。

在支持配置型 hook 的 Git 2.54 或更新版本上，从仓库根目录安装本地提交后 hook：

```bash
git config --local hook.agenthub-release-cleanup.command 'if test -f scripts/git/post-commit.sh; then sh scripts/git/post-commit.sh; fi'
git config --local hook.agenthub-release-cleanup.event post-commit
git hook list post-commit
```

每次成功提交后按[发布检出清理规则](release-flow.md#发布检出清理规则)重试清理已验收的桌面发布检出。配置仅作用于当前克隆并沿用现有 hooks。旧版 Git 继续使用 `npm run release:cleanup-worktree`。

## 审查要求

本地验证通过后、执行 `git commit` 前，以 `HEAD` 为基线对待提交改动完成 Standards 与 Spec 两轴审查（`$code-review`），不留到推送前补做。审查发现的问题必须在提交前修复，或在对应 tracker 的 `## Comments` 中记录明确的后续事项；不能只依赖提交信息宣称已完成。提交正文简述审查结论。

## Git 工作流入口

### Worktree 目录与命名

见 [Git 工作流中的Worktree 目录与命名](git-workflow.md#worktree-目录与命名)。

### 并行推进与交接

见 [Git 工作流中的并行推进与交接](git-workflow.md#并行推进与交接)。

### 日常拉取

见 [Git 工作流中的日常拉取](git-workflow.md#日常拉取)。

### 主线提交与分支收尾

见 [Git 工作流中的主线提交与分支收尾](git-workflow.md#主线提交与分支收尾)。

### 临时 Worktree 清理

见 [Git 工作流中的临时 Worktree 清理](git-workflow.md#临时-worktree-清理)。

### 受管任务自动合入与清理

见 [Git 工作流中的受管任务自动合入与清理](git-workflow.md#受管任务自动合入与清理)。
