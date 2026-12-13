---
name: agent-hub-dev
description: AgentHub 项目开发规范。用于本仓库的 Rust、Tauri 或 React 开发、缺陷修复、UI 调整与代码审查。涵盖 IPC、CLI 与桌面验证、平台集成及交付约定。
license: MIT
metadata:
  version: "2.0.1"
---

# AgentHub 开发规范

从根 [AGENTS.md](../../../AGENTS.md) 进入项目规则。按任务查下表，沿实际调用方确定变更边界。

## 按任务读取规则

| 任务                               | 必要资料                                                                                                                                                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 开发环境、构建与 CLI               | [开发指南](../../../.agents/rules/project/development.md)                                                                                                                                                         |
| Rust、前端逻辑、契约、持久化与重构 | [开发规范：SOLID 与模块边界](../../../.agents/rules/project/coding-standards.md)                                                                                                                                  |
| 页面、交互、样式与文案             | [UI 规范](../../../.agents/rules/project/ui-guidelines.md)与[组件规范](../../../.agents/rules/project/component-guidelines.md)；涉及代码同时读开发规范                                                            |
| Logo、平台图标与导出               | [图标规范](../../../.agents/rules/project/icon-assets.md)                                                                                                                                                         |
| 测试、审查与交付                   | [测试目录与精简规则](../../../.agents/rules/project/coding-standards.md#测试与变更范围)、[交付规范](../../../.agents/rules/project/delivery.md)、[提交规范](../../../.agents/rules/project/commit-conventions.md) |
| 工作树、主线合入与分支收尾         | [Git 工作流](../../../.agents/rules/project/git-workflow.md)                                                                                                                                                      |
| 桌面 UI 异常、单测与实际窗口不一致 | [桌面 WebView 调试](../../../.agents/rules/project/webview-debugging.md)                                                                                                                                          |
| 需求、状态与领域文档               | [Issue tracker](references/issue-tracker.md)、[分诊状态](references/triage-labels.md)、[领域文档](references/domain.md)                                                                                           |
| GitHub Device Flow、凭据与授权品牌 | [OAuth 维护](../../../.agents/rules/project/github-oauth-setup.md)                                                                                                                                                |

## 维护 AgentHub Skills 与自动化任务

公开内容的检出定位及 CLI 对应 Skill 的回验见[CLI 文档与技能同步](../../../.agents/rules/project/development.md#cli-文档与技能同步)。随应用更新时遵循[快照更新流程](../../../.agents/rules/project/product-development.md#更新内置-skills-与自动化任务)。

## 执行与交付

- 涉及 CLI 或桌面行为时，从实际使用的入口验证新构建，见[CLI 自动更新约定](../../../.agents/rules/project/development.md#cli-自动更新约定)。
- 按[交付规范](../../../.agents/rules/project/delivery.md)选择检查、更新对应 Issue，汇报实际证据和待验收事项。提交前按[审查证据要求](../../../.agents/rules/project/coding-standards.md#审查与交付证据)分别判断 Standards 和 Spec，见[提交规范的审查要求](../../../.agents/rules/project/commit-conventions.md#审查要求)。提交、部署和发布沿用本次任务授权。
