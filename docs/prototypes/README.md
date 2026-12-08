# 需求原型目录

直接打开 [index.html](index.html) 查看原型目录。首次预览具体原型前，在项目根目录运行 `npm ci` 和 `./prototype.sh`，生成并打开本地 HTML。

```sh
./prototype.sh                     # 生成全部原型并打开本地目录索引
./prototype.sh --list              # 列出原型
./prototype.sh preview --no-open   # 生成预览原型并显示文件地址
./prototype.sh subagents           # 生成并打开 Subagent 原型
```

原型文件默认输出到 `docs/prototypes/dist/`，可以用浏览器或 AgentHub 打开。修改源码后重新运行命令更新对应文件。

目录页由 `catalog.html`、样式和 [catalog.json](catalog.json) 生成。原型名称、实现状态、当前实现说明（`implementation`）、入口及旧网址集中维护在清单中，终端和目录页按清单顺序展示。修改清单后运行 `./prototype.sh --no-open` 更新目录页。开发时需要热更新可显式传入 `--port 4176`。

| 名称                   | 目录                                                    | 用途                                  |
| ---------------------- | ------------------------------------------------------- | ------------------------------------- |
| `terminal-first-entry` | [terminal-first-entry/](terminal-first-entry/README.md) | 首次进入终端、目标选择与 Shell 创建   |
| `terminal-agent-indicator` | [terminal-agent-indicator/](terminal-agent-indicator/README.md) | 终端快捷工具栏的双色星芒标记预览 |
| `remote-machines`      | [remote-machines/](remote-machines/README.md)           | 本机与远程应用管理、直接与 Agent 安装 |
| `git-folder-menu`      | [git-folder-menu/](git-folder-menu/index.html)          | Git 文件夹右键动作与批量范围          |
| `subagents`            | [subagents/](subagents/index.html)                      | Subagent 契约库与原生入口部署         |
| `feature-flags`        | [feature-flags/](feature-flags/README.md)               | 侧边栏入口、实验开关与实时预览        |
| `ai-native`            | [ai-native/](ai-native/README.md)                       | 实验性入口与场景流程编排（单文件）    |
| `preview`              | [preview/](preview/README.md)                           | 网页、HTML 与 Markdown 预览和检查     |
| `agent-settings`       | [agent-settings/](agent-settings/index.html)            | Agent 多组启动方案与自定义命令        |

仍在清单中登记的旧网址由 Vite 开发服务跳转，并保留查询参数。

## 已退役的原型

旧演示的源码与界面保存在 [Git 历史](https://github.com/JTBlink/agent-hub/tree/2ec6f12f16a094a03447ddbfba862a688af5bee8/docs/prototypes)。核对当前行为时使用对应的正式说明与验收入口。

| 原型        | 当前行为与验收入口                                                                                                |
| ----------- | ----------------------------------------------------------------------------------------------------------------- |
| 任务与终端  | [终端架构与基准](../architecture/terminal.md)、[任务面板验收](../../tests/browser/task-panel.mjs)                 |
| Herdr 侧栏  | [Herdr 架构](../architecture/herdr.md)、[侧栏验收](../../tests/browser/herdr-sidebar.mjs)                         |
| 发现与安装  | [自动化包](../product/automation-packages.md)、[发现页布局验收](../../tests/browser/discovery-layout.mjs)         |
| Hosts 方案  | [Hosts 验收](../../tests/browser/settings-hosts.mjs)、[交付记录](https://github.com/JTBlink/agent-hub/issues/271) |
| Runner 管理 | [领域上下文](../../CONTEXT.md)、[任务面板 Runner 测试](../../src/components/tasks/TaskBrowser.test.tsx)           |

原型属于需求资料。所有新增需求原型放在 `docs/prototypes/<名称>/`，提供 `index.html` 和说明，登记 catalog。复用 `src/` 中的展示组件和主题；生产代码不依赖原型。自动化验收的 fixture 与驱动继续放在 `tests/browser/`，不登记为需求原型。目录中的“已有实现”表示正式代码已接入相关功能，“仅原型”表示尚未接入正式应用；实现说明可搜索，两种状态均不代表全部交互或各平台已验收。功能变化时同步核对 catalog 中的实现说明。

每项需求只保留一个方案，不提供布局比较或 A/B/C 切换。已实现的交互按正式组件同步；未实现的 AI Native 等需求标记为“仅原型”，不能将演示视为实际接入。
