# 当前系统架构

agent-hub 使用单个 Tauri 2 桌面应用和 React 前端，业务实现来自导入的 Skills Manager。原配置管理宿主与独立 Skills 子进程已退役，替换决策见 [ADR-0008](../adr/0008-primary-application.md)。

前端、桌面宿主与 CLI 的入口见[目录与本地数据](directory-structure.md)和[应用组装边界](app-composition.md)。

普通项目安装由 `core/project_library.rs` 管理：内容复制到项目 `.agents/skills`，依照既有适配器生成团队专属副本，使用 `.agent-hub/project-skills.json` 保存可移植身份、来源、内容指纹及团队目标。`manifest` 负责严格读取与跨平台内容比较，`transaction` 负责发布和本机恢复 journal；桌面与 CLI 共用这些操作。项目文件是权威状态，成员读取已有内容不需要本机数据库。专属入口启停保留其他入口，公共目录启停具有共享影响。设计见 [ADR-0010](../adr/0010-project-skills-library.md)。

`src-tauri/src/core/central_repo.rs` 统一解析库路径、配置和日志路径；`cli_bridge.rs` 负责将同版本 CLI 发布到固定的应用目录。应用默认根目录为 `~/.agent-hub`，不自动迁移旧数据库。

开发与打包共用 `scripts/app/primary-app.mjs`：先构建同版本 CLI，再把它作为 sidecar 放入主应用安装包。macOS Universal 的 CLI 同样合并两种架构。

内嵌 PTY、前端输出消费与原生性能验证见[终端架构与桌面基准](terminal.md)。

## 共享帮助内容

帮助正文位于 `docs/help/`，导航与跨语言文章 id 经 `scripts/docs/` 校验，生成 React 使用的离线文档清单与 VitePress 网站输入。应用渲染复用 `SkillMarkdown`，链接和章节标识来自构建清单；本地搜索与网站共用中文分词规则。网站构建输出到 `_site/docs/`，与原产品首页合并部署到 Pages。生成目录不进入 Git。设计依据见 [ADR-0014](../adr/0014-shared-help-content.md)，新增文章流程见 [维护说明](../../.agents/rules/project/help-maintenance.md)。

## 模块组装与独立需求原型

可选模块通过产品能力、前端贡献与共享服务组装。AI Native 的当前接入状态见[应用组装边界](app-composition.md#实验性功能与-ai-native-原型边界)，原型入口与维护规则见[原型目录](../prototypes/README.md)。
