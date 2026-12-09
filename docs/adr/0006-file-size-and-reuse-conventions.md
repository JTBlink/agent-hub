# ADR-0006：文件体量、模块拆分与代码复用规范

- 状态：已接受
- 日期：2026-08-23

## 背景

桌面端页面、Tauri command 和 Skill 扫描逻辑会同时增长。若把展示、状态、文件系统和领域规则继续堆在单个文件中，修改一个功能会牵连整页回归，重复实现也会造成 Agent 目录规则不一致。

## 决策

AgentHub 按文件体量与职责的触发线渐进拆分。优先复用已有领域入口，在修改相关功能时完成局部治理。现行执行规则集中维护在 [文件体量与模块拆分规则](../../.agents/rules/project/module-size.md)。

### 文件体量上限

见 [现行规则](../../.agents/rules/project/module-size.md#文件体量上限)。

### SOLID 落地规则

见 [现行规则](../../.agents/rules/project/module-size.md#solid-落地规则)。

### 复用优先级

见 [现行规则](../../.agents/rules/project/module-size.md#复用优先级)。

### UI 文件拆分建议

见 [现行规则](../../.agents/rules/project/module-size.md#ui-文件拆分建议)。

## 验证要求

见 [拆分后的验证](../../.agents/rules/project/module-size.md#验证要求)。

## 影响

规范允许渐进式治理，不要求为了满足行数一次性大规模重构；但新的安装、诊断和 Agent 兼容逻辑必须落在可复用边界内。
