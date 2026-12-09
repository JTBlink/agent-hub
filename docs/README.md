# agent-hub 文档

当前文档描述单主应用架构；旧配置中心和独立 Skills 子窗口的说明已删除。旧方案已直接删除，ADR 只保留当前适用内容。

- [需求原型目录](prototypes/README.md)（`./prototype.sh` 一键查看索引）
- [后续规划与设计](plans/agent-hub.md)（统一规划入口）
- [产品概述](product/overview.md)
- [产品配置与独立功能开发](../.agents/rules/project/product-development.md)（产品选择、新功能登记、编译裁剪与核心验证）
- [AgentHub SDK 发布规范](../.agents/rules/project/sdk-release.md)（独立版本、候选和下游验收）
- [编译、打包与安装](../.agents/rules/project/build-and-install.md)（命令、产物位置、安装与缓存清理）
- [帮助内容与维护指南](../.agents/rules/project/help-maintenance.md)（应用离线帮助和公开文档站共用）
- [Skill 推荐与用法指南](product/skill-recommendations.md)
- [系统架构](architecture/overview.md)
- [终端架构与桌面基准](architecture/terminal.md)
- [应用组装边界](architecture/app-composition.md)（含 AI Native 实验性功能的原型边界）
- [AI Native 场景流程编排](plans/agent-hub.md#ai-native-场景流程编排)（独立需求设计，尚未接入生产）
- [目录与本地数据](architecture/directory-structure.md)
- [项目开发 Skill](../.agents/skills/agent-hub-dev/SKILL.md)
- [开发规范目录](../.agents/rules/project/README.md)（代码、UI、测试与交付）
- [图标规范](../.agents/rules/project/icon-assets.md)
- [CI/CD 配置](../.agents/rules/project/ci-cd.md)、[平台支持](release/platform-support.md)及[版本发布流程](../.agents/rules/project/release-flow.md)
- [GitHub OAuth App 注册与品牌维护](../.agents/rules/project/github-oauth-setup.md)
- [ADR 索引](adr/README.md)
- [需求 tracker](../.agents/skills/agent-hub-dev/references/issue-tracker.md)
- [导入来源与许可](reference/skills-manager/README.md)

版本变更见根目录 [CHANGELOG](../CHANGELOG.md)，领域术语见 [CONTEXT](../CONTEXT.md)。

- [定时任务本地记录规范](../.agents/rules/project/automation-records.md)：全部任务的执行记录、业务扩展、结果回调及不备份边界。
