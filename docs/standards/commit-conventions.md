# Git 提交规范

本仓库的提交说明统一使用中文，提交内容应与 GitHub Issue 保持可追溯。

## 主线提交与分支收尾

`main` 从当前提交向前保持线性。已发布的历史和已有合并节点保留。一个任务指定一个提交负责人，并记录任务、来源分支和最新验证 SHA。

1. **按任务开发。** 并行任务分别使用各自的分支与工作目录，避免争用同一索引或覆盖彼此的改动。临时快照用于保全现场。准备交付时核对已有提交，只纳入本任务尚未进入主线的有效改动。
2. **确认集成候选。** 先提交并读回来源 SHA，再与最新的 `main` 基线比较。遇到分叉、重复补丁或冲突，在独立工作目录里核对实际差异，保留双方有效改动。未共享分支可变基，共享分支可从基线另建候选并移植所需提交。审查和验证最终候选，记录候选 SHA 和基线 SHA。
3. **串行更新主线。** `main` 检出只有当前任务的改动且无人并发写入时，可直接提交。合入来源分支时，确认主线仍是已验证的基线，新增范围内没有合并提交，再按候选 SHA 执行 `git merge --ff-only <候选 SHA>`。走 GitHub PR 时使用 squash 或 rebase 合入，读回实际合入 SHA。主线在验证期间前进时，重新核对差异并验证受影响范围。
4. **合入后及时清理。** 清理前确认任务已结束、相关 pane 和进程已停止使用临时目录，并保全独有文件、忽略内容和日志。临时 worktree 只移除已合入、干净、未锁定且无人使用的目录。已合入且未被检出的本地来源分支使用 `git branch -d`，Git 拒绝时保留。
5. **分别核对远端。** 远端来源 tip 必须已进入远端默认分支，或与已合入 PR 的头 SHA 一致，且该 PR 的合入 SHA 已进入远端默认分支。按核验 SHA 删除并读回。默认分支、受保护分支、开放 PR 使用的分支以及缺少合入证据的分支均保留。核验后 tip 变化时，本轮保留该分支。仅获授权处理本地或清理来源分支时，主线推送仍需单独授权。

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

涉及任务的提交正文必须包含对应 Issue 编号或链接；交付并关闭任务用 `Closes #<number>`，关联尚未完成的工作用 `Refs #<number>`，例如：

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

## 提交前检查

- 检查用户可见行为、发布流程和兼容性是否需要更新 `CHANGELOG.md` 的 `Unreleased`。
- 检查 Issue 状态、依赖、验证结果和 Milestone 是否已同步。
- 运行与改动相关的测试、格式检查、lint 和构建命令，并把结果写入正文。
- 验证结束后执行 `npm run app:prune`，按[构建产物保留规范](development.md#构建产物保留规范)清理过时产物。若并行编译导致清理跳过，待编译结束后补跑再提交。
- 按[开发规范：审查与交付证据](coding-standards.md#审查与交付证据)检查性能与复用设计；有相关影响时，在提交正文记录成本判断、复用入口及实际验证证据。
- 清理真实用户名、邮箱、令牌和个人绝对路径；示例路径使用 `~/...` 或 `<workspace>`。
- 提交后确认工作区干净，远程 CI 结果与本地验证一致。

## 提交后清理发布检出

桌面发布只使用固定的同级发布检出。日常任务的 worktree 按[主线提交与分支收尾](#主线提交与分支收尾)管理。

在支持配置型 hook 的 Git 2.54 或更新版本上，从仓库根目录安装本地提交后 hook：

```bash
git config --local hook.agenthub-release-cleanup.command 'if test -f scripts/git/post-commit.sh; then sh scripts/git/post-commit.sh; fi'
git config --local hook.agenthub-release-cleanup.event post-commit
git hook list post-commit
```

每次成功提交后按[发布检出清理规则](../release/release-flow.md#发布检出清理规则)重试清理已验收的桌面发布检出。配置仅作用于当前克隆并沿用现有 hooks。旧版 Git 继续使用 `npm run release:cleanup-worktree`。

## 审查要求

提交应通过 Standards 与 Spec 两轴审查。审查发现的问题必须在提交前修复，或在对应 tracker 的 `## Comments` 中记录明确的后续事项；不能只依赖提交信息宣称已完成。
