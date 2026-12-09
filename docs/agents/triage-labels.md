# Triage labels

Matt 分诊为 Issue 选择一个分类标签。`bug` 用于缺陷或行为回归，`enhancement` 用于新功能或改进。各分诊状态见 [现行规范](../../.agents/rules/project/triage-labels.md)。

`ready-for-agent` 表示规格完整、验收条件明确。Issue 开放、尚未分配且依赖解除后，Agent 可以领取。

自动交付还需维护者授权，并绑定获准的 Issue 规格版本。交付入口要求唯一一条会随合入关闭该 Issue 的同仓 PR，例如在 PR 正文使用 `Closes #编号`。规格变更后需要重新授权。外部 fork 的 PR 由维护者审查并决定是否授权合入。完整流程见 [需求到合入的自动化方案](../plans/github-pr-automation.md)。
