# Triage labels

Matt 的分类和状态角色均直接映射到同名 GitHub label。完成分诊的 Issue 保留 `bug` 或 `enhancement` 中的一个分类标签，以及一个当前状态标签。

| Canonical role    | GitHub label      | 含义                                |
| ----------------- | ----------------- | ----------------------------------- |
| `bug`             | `bug`             | 缺陷或行为回归                      |
| `enhancement`     | `enhancement`     | 新功能或改进                        |
| `needs-triage`    | `needs-triage`    | 等待判断范围和优先级                |
| `needs-info`      | `needs-info`      | 等待补充信息                        |
| `ready-for-agent` | `ready-for-agent` | 规格完整，依赖解除后可由 Agent 领取 |
| `ready-for-human` | `ready-for-human` | 需要人工执行                        |
| `wontfix`         | `wontfix`         | 已决定不实施                        |

标记和领取 `ready-for-agent` 前按 [Issue 实施准入](issue-tracker.md#实施准入)核对。

使用 PR 自动交付时，维护者批准具体的 Issue 规格版本。交付入口要求唯一一条会随合入关闭该 Issue 的同仓 PR，例如在 PR 正文使用 `Closes #编号`。规格变更后需要重新授权。外部 fork 的 PR 由维护者审查并决定是否授权合入。完整流程见 [需求到合入的自动化方案](../../../docs/plans/github-pr-automation.md)。

Issue 的开放或关闭状态由 GitHub 原生 state 管理，负责人通过 assignee 表示；阻塞由依赖计算。完成任务关闭 Issue 并移除待处理标签，不增加本地 `claimed`、`resolved` 状态或重复标签。

自动同步行为与里程碑规则见 [issue-tracker.md](issue-tracker.md)。
