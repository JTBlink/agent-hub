# AgentHub 协作指南

<!-- agent-hub-task-workflow: github=ask-matt -->
<!-- agent-hub-task-workflow: github.issue.complete=ask-matt -->
<!-- agent-hub-task-workflow: github.issue.refine=ask-matt -->

开始任务前，读取 [AgentHub 项目规则](.agents/rules/project/README.md)，按场景查 [跨仓通用规则](.agents/rules/README.md)。模块独有约定从该模块的 `AGENTS.md` 读取。

- 每次设计新功能、改版或更新原型前，先按[现状核实与功能保留](.agents/rules/project/prototypes.md#先核实现状再设计)查看真实实现、布局和已有操作。默认保留已实现的功能。界面、交互或功能调整后，同次完成[原型同步](.agents/rules/project/prototypes.md#随正式实现同步)和[过时文档清理](.agents/rules/project/domain.md#变更后的文档清理)，回验后再交付，无需另行提醒。
- 实现、重构或审查代码前，查 [代码质量通用规则](.agents/rules/code-quality.md)和 [AgentHub 代码规范](.agents/rules/project/coding-standards.md)。
- 新增或调整测试时，按[测试目录与命名](.agents/rules/project/coding-standards.md#测试目录与命名)将模块专用测试放在被测文件所在目录的 `tests/` 子目录。页面与原型验证按[浏览器验收](.agents/rules/project/delivery.md#浏览器验收)执行。
- 修改已知热点或处理性能回归时，查 [性能与资源通用规则](.agents/rules/performance.md)和 [AgentHub 性能入口](.agents/rules/project/coding-standards.md#性能与资源使用)。
- 修改分支、准备合入或交付前，查 [Git 交付通用规则](.agents/rules/git-delivery.md) 和 [AgentHub Git 工作流](.agents/rules/project/git-workflow.md)。日常推送先[合入并核对本地 `main`](.agents/rules/project/git-workflow.md#先合入本地再推送)，通过[主线推送检查](.agents/rules/project/git-workflow.md#主线推送检查)后发布同一个 SHA。
- 默认在当前工作目录修改，确需隔离时才新建工作树。先查 [Worktree 通用规则](.agents/rules/worktree.md)，创建或复用时查[目录与命名](.agents/rules/project/git-workflow.md#worktree-目录与命名)，移除和排查残留时查[临时 Worktree 清理](.agents/rules/project/git-workflow.md#临时-worktree-清理)。
- 验收后按[合入后自动清理](.agents/rules/project/git-workflow.md#合入后自动清理)收尾。

## Issue Skill 路由

交互启动和定时任务都按 [Issue 自动化工作流](.agents/rules/project/issue-tracker.md#issue-自动化工作流)推进。先用 `gh` 核对最新正文、讨论、负责人、标签、依赖和关联交付，再按当前阶段调用 Skill。

| Issue 模式 | 项目约定                                                                                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 完善 Issue | 先用 `$ask-matt` 路由。外部反馈待分诊时用 `$triage`。范围或关键决策待确认时用 `$grill-with-docs`，需要运行验证时用 `$prototype`。确认后按 `$to-spec` 的规格结构回写当前 Issue。                  |
| 完成 Issue | 先用 `$ask-matt` 路由。通过[实施准入](.agents/rules/project/issue-tracker.md#实施准入)后用 `$implement`，并按 `$agent-hub-dev` 验证和交付。已有检出、PR 或交付记录时先核对证据，从当前阶段接续。 |
