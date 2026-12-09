# 需求原型目录

首次使用时在项目根目录运行 `npm ci` 和 `./prototype.sh`，生成并打开本地 HTML 目录。

```sh
./prototype.sh                     # 生成全部原型并打开本地目录索引
./prototype.sh --list              # 列出原型
./prototype.sh preview --no-open   # 生成预览原型并显示文件地址
./prototype.sh subagents           # 生成并打开 Subagent 原型
```

原型文件默认输出到 `docs/prototypes/dist/`，可以用浏览器或 AgentHub 打开。修改源码后重新运行命令更新对应文件。

目录页由 `catalog.html`、样式和 [catalog.json](catalog.json) 生成。原型名称、实现状态、当前实现说明（`implementation`）、入口及旧网址集中维护在清单中，终端和目录页按清单顺序展示。修改清单后运行 `./prototype.sh --no-open` 更新目录页。开发时需要热更新可显式传入 `--port 4176`。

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

原型的组件、样式、演示数据、专用检查与 `index.html` 统一放在 `docs/prototypes/<名称>/`。新增或迁移时同步更新清单、启动入口和资源链接。原型可复用 `src/` 的展示组件与主题，Vite 产品构建会拦截进入产物模块清单的原型代码。通用启动工具见 `scripts/prototype/`，正式浏览器验收的驱动与 fixture 放在 `tests/browser/`。

在原型目录说明或关联 Issue 中记录要验证的设计问题、启动方式、已确认结论和待决事项。可复用的结论维护在对应设计文档或 Issue，评审版本用固定提交及路径引用。

“已有实现”和“仅原型”表示正式接入状态。功能变化时同步核对 catalog 中的实现说明，验收结果单独记录。仍用于设计对照或验收的原型继续保留。确认取消、替代，或设计和验收均由现行资料承接后，先保存有效结论和固定版本链接，再移除原型及专用资源、检查、启动入口和清单条目。

每项需求只保留一个方案，不提供布局比较或 A/B/C 切换。已实现的交互按正式组件同步；未实现的 AI Native 等需求标记为“仅原型”，不能将演示视为实际接入。
