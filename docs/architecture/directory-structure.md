# 目录与本地数据

下表用于定位模块。完整文件清单用 `git ls-files <目录>` 查看。先从实际入口追踪调用方，再按链接核对职责和兼容边界。

| 入口                                                                                                 | 职责                                                                                                                      |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| [AGENTS.md](../../AGENTS.md)                                                                         | 仓库级 Agent 入口、规则按作用范围放置的约定以及任务协作导航                                                               |
| [.agents/rules/](../../.agents/rules/project/README.md)、[.agents/skills/](../../.agents/skills/)    | 通用 Agent 规则、AgentHub 项目规范与可调用的工作流                                                                        |
| [src/app/](../../src/app/)                                                                           | 前端壳、路由、功能贡献和编译身份核验，见[应用组装](app-composition.md)                                                    |
| [工作台 Agent 栏](agent-sidebar.md)                                                                  | 场景上下文注册、右侧请求编辑和 Herdr Core 投递                                                                            |
| [src/features/](../../src/features/)、[src/integrations/](../../src/integrations/)                   | 可选功能实现、共享契约和缺省适配，见[Herdr](herdr.md)和[预览](preview.md)                                                 |
| [src/views/](../../src/views/)、[src/components/](../../src/components/)、[src/lib/](../../src/lib/) | 页面、共享组件、展示转换和 IPC bindings，见[模块边界](../../.agents/rules/project/coding-standards.md#模块与复用边界)     |
| [src-tauri/src/desktop/](../../src-tauri/src/desktop/)、[commands/](../../src-tauri/src/commands/)   | 宿主组装、IPC 注册与参数和权限边界                                                                                        |
| [src-tauri/src/core/](../../src-tauri/src/core/)、[cli/](../../src-tauri/src/cli/)                   | 桌面与 CLI 共用业务，见[Agent 启动](agent-launch.md)和[自动化](automation.md)                                             |
| [packages/agent-hub-core/](../../packages/agent-hub-core/)                                           | 独立版本核心库、构建与 SDK 归档，交付范围由 [package-layout.json](../../packages/agent-hub-core/package-layout.json) 维护 |
| [products/](../../products/)、[scripts/app/](../../scripts/app/)                                     | 公共产品配置、内置内容版本以及开发、打包和本机 CLI 入口                                                                   |
| [docs/help/](../help/)、[scripts/docs/](../../scripts/docs/)                                         | 应用与网站的共享帮助源、导航验证及双端生成，见[系统架构](overview.md#共享帮助内容)                                        |
| [docs/prototypes/](../prototypes/README.md)、[tests/browser/](../../tests/browser/)                  | 需求原型与浏览器验收入口                                                                                                  |

## 发现与自动化安装入口

`src/views/Discover.tsx` 负责入口与兼容旧安装链接，`src/components/discovery/` 负责来源读取、卡片和安装向导。桌面与 CLI 共用 `core/automation/package/catalog.rs` 的仓库发现和固定版本快照；公开内容和内置快照按[内容更新流程](../../.agents/rules/project/product-development.md#更新内置-skills-与自动化任务)维护。

## 本地数据

标准版在 `~/.agent-hub/` 下保存技能库、数据库、`repo-config.json` 与 `library.lock`。自定义技能库位置后，`core/central_repo.rs` 继续从固定目录读取配置和迁移记录。日志和 `bin/agent-hub-cli`（Windows 带 `.exe`）沿用产品自己的目录。产品目录由 `src-tauri/src/product/` 解析，Windows 用户主目录见 `%USERPROFILE%`。

[自动化包](../product/automation-packages.md)的定义可迁移，执行日志、本机绑定与业务状态按[定时任务本地记录规范](../../.agents/rules/project/automation-records.md)管理。用户配置、备份范围及迁移约束见[领域上下文](../../CONTEXT.md)和[应用组装](app-composition.md)。
