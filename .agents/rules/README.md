# 跨仓通用 Agent 规则

同步本目录顶层 Markdown 时记录来源提交。各项目从根 `AGENTS.md` 按场景引用对应文件，并在自己的 `project/` 子目录维护具体命令和约定。

| 场景                 | 规则                                                           |
| -------------------- | -------------------------------------------------------------- |
| 实现、重构、代码审查 | [代码质量](code-quality.md)、[验证与交付证据](verification.md) |
| 高频或大数据量路径   | [性能与资源](performance.md)                                   |
| UI 和交互            | [UI 与交互](ui.md)                                             |
| 示例、日志、对外分发 | [隐私与发布内容](privacy.md)                                   |
| 分支、合入、检出     | [Git 交付](git-delivery.md)、[Worktree](worktree.md)           |
| 定时执行与失败恢复   | [自动化执行](automation.md)                                    |
| 候选、正式发布与验收 | [发布与产物验收](release.md)                                   |
