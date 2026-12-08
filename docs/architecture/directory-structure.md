# 目录结构

仓库只保留一套应用源码、依赖和锁文件，不再使用 `modules/skills/` 嵌套工程。

工作台的场景上下文和发送入口见[工作台 Agent 侧栏](agent-sidebar.md)。

## SDK 与产品目录

`packages/agent-hub-core/` 维护完整工作台的归档入口、发行 README 和 `package-layout.json`。归档清单定义随包交付的目录与必需构建输入。React、Rust、CLI 和内置资源从各自的权威源码目录打包。公共产品通过 `products/` 中的清单组装。私有产品的清单、品牌和扩展代码由各自仓库维护，构建时按清单提供。

归档根目录包含 `README.md`、`RELEASE-NOTES.md`、`CHANGELOG.md`、`LICENSE`、`VERSION`、`SDK_VERSION` 和 `SDK_REVISION`。归档外提供可直接查看的发行文档与 SHA-256 校验文件。构建与扩展方式见 [SDK README](../../packages/agent-hub-core/README.md)。

```text
packages/agent-hub-core/     SDK 归档、发行说明和交付范围
  build/                   产品清单解析、能力组装、React 构建与扩展注册
products/                  公共产品预设与共享能力清单
src/、src-tauri/、crates/  共享界面与 Rust 实现
scripts/app/               本机开发、桌面打包与 CLI 安装入口，调用 SDK 构建
```

产品扩展通过 SDK 的模块接口接入。共享实现无需导入任何产品扩展。定制构建使用独立的工作目录，保留产品自己的清单、品牌、路由和发布权限。

## 代码目录树

```text
agent-hub/
├── products/                       # 产品清单：standard、personal，仅选择特性与导航
│   └── default-content.json        # 内置内容的上游提交和校验值
├── prototype.sh                    # 一键启动原型目录或指定原型
├── src/                            # React/TypeScript 前端
│   ├── views/                      # 页面视图
│   │   ├── Dashboard.tsx           #   仪表盘主页
│   │   ├── Automation.tsx          #   本机系统与 Hermes 自动化列表及页面导航
│   │   ├── WorkspaceView.tsx       #   工作空间视图
│   │   ├── ProjectDetail.tsx       #   项目技能管理内容
│   │   ├── ProjectSkills.tsx       #   项目技能二级入口与工作树返回导航
│   │   ├── Settings.tsx            #   设置页
│   │   ├── Git.tsx                 #   独立项目 Git 状态、差异与提交历史
│   │   ├── Backup.tsx              #   Git 备份管理
│   │   ├── MySkills.tsx            #   已安装技能
│   │   ├── InstallSkills.tsx       #   技能市场/安装
│   │   └── workspaceConfigs.ts     #   工作空间配置定义
│   ├── features/
│   │   ├── preview/                #   独立网页／HTML／Markdown 宿主，见 preview.md
│   │   │   ├── web/                #     原生浏览画面、输入、弹窗与页面清单
│   │   │   ├── markdown/           #     共享 Markdown 阅读、源码位置与截图
│   │   │   ├── components/         #     批注、Agent 交付、设置与下载
│   │   │   └── shared/             #     会话、修订、打开请求、查找与输入调度
│   │   └── herdr/                  #   Herdr 专属集成，见 herdr.md
│   │       ├── api.ts              #     模块 API：快照、控制、工具与终端挂接
│   │       ├── components/         #     侧栏、工作树菜单、Agent／会话与自动化配置 UI
│   │       ├── hooks/              #     快照订阅与项目联动
│   │       ├── lib/                #     IPC、Agent 定义、工作树分组与焦点解析
│   │       └── terminal/           #     Herdr 客户端挂接、快捷入口与终端操作栏
│   ├── components/                 # 共享 UI 组件
│   │   ├── Layout.tsx              #   主布局框架
│   │   ├── settings/               #   设置组合、Hosts 方案列表、编辑状态与权限说明
│   │   ├── usage/                  #   Agent 订阅用量摘要与详情
│   │   ├── Sidebar.tsx             #   侧边栏导航
│   │   ├── SidebarSettingsPage.tsx #   共享满侧栏设置页、返回焦点与独立滚动
│   │   ├── CommandPalette.tsx      #   命令面板
│   │   ├── DetailSheet.tsx         #   详情抽屉
│   │   ├── ConfirmDialog.tsx       #   确认弹窗
│   │   ├── worktree/               #   项目／工作树导航、持久终端工作区与惰性文件浏览
│   │   ├── terminal/               #   PTY 窗格、跨工作树会话总览与本机标签／分屏布局恢复
│   │   ├── file-reader/            #   通用文件阅读器、弹窗壳、目录树与文本内容区
│   │   ├── MarkdownContent.tsx     #   通用 Markdown 正文渲染
│   │   ├── StatusBanner.tsx        #   状态横幅
│   │   ├── SkillGroupBar.tsx        #   技能组切换栏
│   │   ├── AgentIcon.tsx           #   Agent 图标
│   │   ├── SkillDetailPanel.tsx    #   技能详情面板
│   │   ├── AddSkillsSheet.tsx      #   添加技能面板
│   │   ├── SkillPickerRow.tsx      #   技能选择行
│   │   ├── LocalSkillsPanel.tsx   #   本地扫描列表、筛选与导入
│   │   ├── LocalSkillCleanup.tsx  #   按 Agent 预览、确认清理与失败反馈
│   │   ├── LocalSkillLocation.tsx #   目录操作、适用 Agent 与软链接指示
│   │   ├── GitSkillSyncDialog.tsx #   新版写回本地仓库的预览、确认与重试
│   │   ├── GitImportPanel.tsx     #   远程/本地 Git 仓库切换、管理与缓存清理
│   │   ├── GitRepositorySkills.tsx #  Skill 搜索、筛选、详情与覆盖安装确认
│   │   ├── GitSkillCard.tsx       #   仓库 Skill 卡片与安装状态
│   │   ├── GitBrowserDialog.tsx   #   Git 浏览器原生模态框与焦点恢复
│   │   ├── SkillsDirectorySetting.tsx # 技能路径展示与打开目录
│   │   ├── SkillMarkdown.tsx       #   技能 Markdown 渲染
│   │   ├── SkillSourceDiffViewer.tsx  # 技能源码 Diff
│   │   ├── DocumentDiffViewer.tsx  #   文档 Diff 查看器
│   │   └── ...                     #   其他对话框与交互组件
│   ├── context/                    # React Context 全局状态
│   │   ├── AppContext.tsx          #   应用全局上下文
│   │   └── ThemeContext.tsx        #   主题上下文
│   ├── hooks/                      # 自定义 Hooks
│   │   ├── useAgentUsage.ts        #   前台用量刷新、并发与生命周期
│   │   ├── useLocalSkillManagement.ts # 本地内容读取与删除状态
│   │   ├── useGitRepositories.ts  #   仓库目录持久化、并发状态与安装请求
│   │   ├── useWorkspaceSkills.ts #   按页面作用域扫描与显式刷新工作空间状态
│   │   ├── useWorktreeDocument.ts #   工作树文本草稿、保存与冲突处理
│   │   ├── useProjectWorktrees.ts #   工作树快照、并发读取合并与刷新
│   │   ├── useProjectSkillRestore.ts # 项目恢复确认、批量执行与刷新
│   │   ├── useAutomationNextRunRefresh.ts # 按下次日程边界刷新任务视图
│   │   ├── useMultiSelect.ts       #   多选逻辑
│   │   ├── useDragWindow.ts        #   窗口拖拽
│   │   └── useTheme.ts             #   主题切换
│   ├── lib/                        # 工具函数与 Tauri Bindings
│   │   ├── localSkillScan.ts       #   扫描分组标识与筛选纯函数
│   │   ├── tauri.ts                #   Tauri IPC 封装
│   │   ├── gitApi.ts               #   项目 Git 只读状态与差异 IPC
│   │   ├── workspaceWindow.ts      #   工作区窗口身份、事件范围与布局存储键
│   │   ├── worktreeApi.ts          #   工作树／文件 IPC、显示标签与路由转换
│   │   ├── error.ts                #   错误处理
│   │   ├── gitErrors.ts            #   Git 错误映射
│   │   ├── gitRepositories.ts      #   仓库标识、目录设置与安装来源匹配
│   │   ├── distribution.ts         #   分发逻辑
│   │   ├── exportAgents.ts         #   Agent 导出
│   │   ├── agentIcons.ts           #   Agent 图标映射
│   │   ├── agentUsage.ts           #   额度快照类型与展示计算
│   │   ├── skillTags.ts            #   技能标签
│   │   ├── skillPickerStatus.ts    #   技能选择状态
│   │   ├── skillGroupStatus.ts      #   技能组状态
│   │   ├── skillGroupIcons.tsx      #   技能组图标
│   │   └── textScale.ts            #   文本缩放
│   ├── i18n/                       # 国际化
│   │   ├── index.ts                #   i18n 初始化
│   │   ├── zh.json                 #   简体中文
│   │   ├── zh-TW.json              #   繁体中文
│   │   └── en.json                 #   英文
│   ├── fonts/                      # 字体声明、共享排版变量、终端字体参数与预加载
│   ├── styles/brand.css            # 明暗主题与色调变量
│   ├── integrations/herdr/         # 可选集成共享契约与未启用时的适配，无 Herdr 实现依赖
│   ├── app/                        # 公共路由与产品组装
│   │   ├── product/                #   默认产品配置、构建身份校验与相邻测试
│   │   └── features/               #   功能模块贡献 interface
│   ├── App.tsx                     # 共享 Provider、路由与应用外壳
│   ├── main.tsx                    # 前端入口
│   ├── utils.ts                    # 通用工具函数
│   └── index.css                   # 全局样式
│
├── src-tauri/                      # Rust 桌面端（Tauri 2）
│   ├── default-content.json        # 可离线构建的默认内容快照
│   ├── src/
│   │   ├── main.rs                 #   应用入口（保持精简）
│   │   ├── lib.rs                  #   共享 Builder 与显式 Context 启动入口
│   │   ├── product/                #   编译期身份、产品目录与平台标识
│   │   ├── desktop/                #   启动、IPC 注册、生命周期和托盘，见 app-composition.md
│   │   ├── smoke.rs                #   冒烟测试
│   │   ├── cli/
│   │   │   └── agent-hub-cli.rs    #   CLI 工具入口
│   │   ├── commands/               #   Tauri 命令层（IPC 边界）
│   │   │   ├── mod.rs
│   │   │   ├── agent_workspace.rs  #     Agent 工作空间管理
│   │   │   ├── projects.rs         #     项目管理
│   │   │   ├── project_git.rs       #    独立 Git 状态与差异 IPC
│   │   │   ├── workspaces.rs       #    独立工作区窗口的打开、关闭与退出协调 IPC
│   │   │   ├── project_worktrees.rs #    工作树、文件浏览与保存 IPC
│   │   │   ├── project_library.rs  #     项目技能库桌面命令
│   │   │   ├── scan.rs             #     本地 Skill 扫描与导入
│   │   │   ├── local_cleanup.rs   #     本机 Agent Skills 预览与批量清理（桌面/CLI 共用）
│   │   │   ├── discovered_skills.rs #    扫描副本内容读取与安全删除
│   │   │   ├── skill_groups.rs     #     技能组管理
│   │   │   ├── skills.rs           #     技能管理
│   │   │   ├── skills/repository_install.rs # 按已有 Skill ID 暂存、覆盖及部署刷新
│   │   │   ├── skills/tests/repository_overwrite.rs # 覆盖身份保留与安全边界回归
│   │   │   ├── git_repositories.rs #     本地仓库读取/安装与远程缓存清理 IPC
│   │   │   ├── skills_diff_metadata.rs # 技能差异目录、声明版本与比较 DTO
│   │   │   ├── skills_update_policy.rs # 来源更新状态与禁止版本降级
│   │   │   ├── skills_version_tests.rs # 来源更新版本优先级回归测试
│   │   │   ├── project_skill_diff.rs # 项目 Agent 副本与中心技能的目录差异
│   │   │   ├── project_skill_update.rs # 项目从中心更新与显式强制恢复
│   │   │   ├── sync.rs             #     同步操作
│   │   │   ├── git_backup.rs       #     Git 备份
│   │   │   ├── herdr/             #     Herdr 控制与工具管理 IPC
│   │   │   ├── settings.rs         #     应用设置
│   │   │   ├── tools.rs            #     工具操作
│   │   │   ├── preview.rs          #     预览授权、原生选择器、导出与浏览 IPC
│   │   │   ├── browse.rs           #     文件浏览
│   │   │   └── app_updates.rs      #     应用更新
│   │   └── core/                   #   核心业务逻辑
│   │       ├── mod.rs
│   │       ├── clipboard/          #     公共文件引用读取与文件／图片／文字分类，见 clipboard.md
│   │       ├── preview/            #     浏览宿主、文档授权、传输、截图与 CLI 控制
│   │       ├── agent_execution/    #     Agent 公共执行、观察与恢复，任务仅携带薄入口
│   │       ├── state_store/        #     本地状态读取、进程锁及 Python 扩展事务
│   │       ├── python_support.rs   #     共享 Python 检测与按内容版本发布
│   │       ├── agent_usage/        #     独立 Claude／Codex 额度、凭据与缓存
│   │       ├── herdr/              #     Herdr 专属领域模块
│   │       │   ├── client.rs       #       显式会话命令与环境隔离
│   │       │   ├── agent_execution.py #    受管理执行的 Herdr 归属、布局与恢复
│   │       │   ├── control/        #       快照、目标核验、工作树与 Agent 控制
│   │       │   ├── agents/         #       原生 Agent 启动与调用环境隔离
│   │       │   ├── session/        #       default 会话与项目 workspace 路由
│   │       │   └── tools/          #       安装检测、下载与版本更新
│   │       ├── app_state.rs        #     全局应用状态
│   │       ├── error.rs            #     统一错误类型
│   │       ├── tool_detection.rs   #     Agent 程序、桌面应用与 IDE 扩展安装检测
│   │       ├── scanner.rs          #     Agent 目录扫描
│   │       ├── project_scanner.rs  #     项目扫描器
│   │       ├── project_git.rs       #    授权仓库只读状态、差异与提交历史
│   │       ├── project_file_edit.rs #    复用文件读取边界、冲突检查与原子保存
│   │       ├── task_browser/        #    平台任务、开发元数据、评审及 CI 适配
│   │       ├── workspace_registration.rs # 项目／worktree 目录元数据登记，不创建技能目录
│   │       ├── project_worktrees.rs #    Git 工作树发现、目录授权与有界文件读取
│   │       ├── project_library.rs  #     团队项目技能安装、更新、入口修复与启停
│   │       ├── project_library/   #     可移植清单、文件发布恢复及行为回归
│   │       ├── sync_engine.rs      #     配置同步引擎
│   │       ├── sync_metadata.rs    #     同步元数据
│   │       ├── skill_store.rs      #     技能存储
│   │       ├── skill_rename.rs     #     原地改名、部署迁移与失败恢复
│   │       ├── skill_store/rename.rs #   改名与部署记录的原子提交
│   │       ├── skill_metadata.rs   #     技能元信息
│   │       ├── skill_versions.rs   #     技能声明版本比较与更新优先级
│   │       ├── skill_auto_updater.rs #   技能自动更新
│   │       ├── skillssh_api.rs     #     技能仓库 API
│   │       ├── installer.rs        #     技能安装器
│   │       ├── install_cancel.rs   #     安装取消
│   │       ├── scenario_service.rs #     场景/预设服务
│   │       ├── tool_service.rs     #     工具管理服务
│   │       ├── tool_adapters.rs    #     工具适配器
│   │       ├── git_backup.rs       #     Git 备份核心
│   │       ├── git_backup/         #     分阶段克隆恢复与应用状态排除
│   │       ├── git2_engine.rs      #     libgit2 引擎封装
│   │       ├── git_fetcher.rs      #     Git 远程拉取
│   │       ├── git_fetcher/cache_cleanup.rs # 使用文件锁清理远程克隆缓存
│   │       ├── git_fetcher/cache_lock.rs # 缓存操作共享锁及显式释放
│   │       ├── git_skill_sync.rs   #     本地仓库写回预览、内容确认与失败恢复
│   │       ├── automation/         #     系统任务读取、原生用户调度、Hermes CLI 管理及独立任务包
│   │       │   ├── external_launchd.rs # 第三方定时任务编辑与用户级调度事务
│   │       │   ├── external_launchd/ #   作用域校验、系统管理员事务、Shell 驱动与隔离测试
│   │       │   ├── next_run.rs      #   launchd 日历任务的本地时区下一次时间
│   │       │   ├── libraries.rs      #   自动化公共库管理、依赖解析与Python加载入口
│   │       │   ├── libraries/        #   声明校验、更新恢复、备份投影与隔离回归
│   │       │   └── templates/       #   从默认内容快照编译嵌入推荐目录与跨平台入口
│   │       ├── git_catalog.rs      #     仓库目录 DTO、本地 Git 工作区与路径校验
│   │       ├── git_credentials.rs  #     Git 凭据管理
│   │       ├── platforms/          #     独立 GitHub／GitLab 实现、共享契约与缺省适配
│   │       │   ├── schedules.rs    #       中立流水线计划契约与按平台分发的公共入口
│   │       │   ├── schedule_contracts.rs # 计划配置读取与局部编辑契约
│   │       │   ├── github/         #       GitHub 独立 API、鉴权及数据解析
│   │       │   └── gitlab/         #       GitLab 独立实现；schedule_management.rs 处理计划读写
│   │       ├── cloud_sync.rs        #     本地修改对接可选备份的窄接口
│   │       ├── credential_cache.rs #     进程内钥匙串读取缓存与并发合并
│   │       ├── library_layout.rs   #     默认库层级升级、冲突保护与中断恢复
│   │       ├── hosts/              #     系统 Hosts 校验与提权、完整方案及中断写入恢复
│   │       ├── user_config.rs      #     独立用户配置目录、路径保护及统一容量约束
│   │       ├── central_repo.rs     #     库路径与应用状态目录
│   │       ├── central_repo_migration.rs # 应用数据目录迁移
│   │       ├── central_repo_tests.rs #   库路径与迁移回归
│   │       ├── shared_library.rs   #     默认共享技能库无覆盖迁移
│   │       ├── shared_skill_index.rs #   共享技能原地登记
│   │       ├── merge/              #     合并引擎
│   │       │   ├── mod.rs
│   │       │   ├── protocol.rs     #       合并协议
│   │       │   ├── decision.rs     #       冲突决策
│   │       │   ├── apply.rs        #       变更应用
│   │       │   ├── resolve.rs      #       冲突解决
│   │       │   ├── snapshot.rs     #       快照
│   │       │   ├── treebuild.rs    #       树构建
│   │       │   ├── validate.rs     #       校验
│   │       │   └── pending.rs      #       待处理队列
│   │       ├── content_hash.rs     #     内容哈希
│   │       ├── crypto.rs           #     加密工具
│   │       ├── path_guard.rs       #     路径安全校验
│   │       ├── repo_lock.rs        #     仓库锁
│   │       ├── removals.rs         #     删除操作
│   │       ├── file_watcher.rs     #     文件监听
│   │       ├── auto_backup.rs      #     自动备份
│   │       ├── cli_bridge.rs       #     CLI 桥接
│   │       ├── audit_log.rs        #     审计日志
│   │       ├── migrations.rs       #     数据迁移
│   │       ├── log_sanitize.rs     #     日志脱敏
│   │       ├── panic_log.rs        #     崩溃日志
│   │       └── timing.rs           #     性能计时
│   ├── capabilities/               #   Tauri 权限声明
│   ├── icons/                      #   应用图标（各平台）
│   ├── binaries/                   #   Sidecar 二进制
│   ├── tauri.conf.json             #   Tauri 主配置
│   ├── tauri.dev.conf.json         #   开发环境覆盖
│   ├── tauri.cli.conf.json         #   CLI 参数定义
│   ├── Cargo.toml                  #   Rust 依赖
│   └── build.rs                    #   构建脚本
│
├── docs/                           # 项目文档
│   ├── product/                    #   产品概览
│   ├── architecture/               #   架构文档
│   ├── release/                    #   GitHub Actions、平台与桌面应用发布规范
│   ├── standards/                  #   开发、UI、测试与提交规范
│   ├── adr/                        #   架构决策记录
│   ├── plans/                      #   规划设计文档
│   ├── prototypes/                 #   全部需求原型、目录索引与设计参考
│   └── reference/                  #   参考资料与来源
│
├── scripts/                        # 工程脚本，完整入口见 scripts/README.md
│   ├── app/                        #   桌面／CLI 构建运行与缓存清理
│   ├── release/                    #   版本、发布候选、产物组装与校验
│   ├── website/                    #   官网、Pages 检查与合成截图
│   ├── docs/                       #   离线帮助和文档站构建
│   ├── prototype/                  #   需求原型启动与目录解析
│   ├── github/                     #   Issue 元数据与里程碑
│   ├── checks/                     #   跨模块工程契约测试
│   ├── fonts/                      #   字体开发工具
│   └── shared/                     #   跨模块共用仓库路径
│
├── .agents/skills/                 # 随 Git 共享的项目技能
│   └── agent-hub-dev/              #   开发入口和专项操作指南
│
├── public/                         # 前端静态资源
│   ├── agent-icons/                #   Agent 图标库（50+）
│   └── icons/                      #   应用图标
│
├── homepage/                       # GitHub Pages 主页
│   └── index.html
│
├── .github/workflows/              # CI/CD
│   ├── issue-metadata.yml          #   Issue 状态与里程碑同步
│   ├── ci.yml                      #   持续集成
│   ├── build-installers.yml        #   跨平台安装包构建
│   └── deploy-pages.yml            #   主页部署
│
├── CLAUDE.md                       # Agent 协作指南（本文件映射至 AGENTS.md）
├── AGENTS.md                       # 仓库贡献指南
├── CONTEXT.md                      # 领域上下文
├── CHANGELOG.md                    # 变更日志
├── VERSION                         # 版本号
└── 前端配置文件                     # vite / tsconfig / eslint / tailwind / postcss
```

## 模块职责速查

| 路径                                                            | 职责                               |
| --------------------------------------------------------------- | ---------------------------------- |
| `src/views/`                                                    | 页面与页面组合                     |
| `src/components/`                                               | 共享 UI                            |
| `src/context/`、`src/hooks/`                                    | 前端状态和交互逻辑                 |
| `src/lib/`                                                      | Tauri bindings、展示函数和项目链接 |
| `src/styles/brand.css`                                          | agent-hub 明暗主题与色调           |
| `src-tauri/src/commands/`                                       | Tauri 命令边界                     |
| `src-tauri/src/core/`                                           | 技能库、工具适配、存储和 Git 核心  |
| `src-tauri/src/cli/`                                            | agent-hub-cli 入口                 |
| `src-tauri/icons/`                                              | 默认深色图标、深浅变体与菜单栏模板 |
| `public/`                                                       | 前端静态资源                       |
| [agent-hub-skills](https://github.com/JTBlink/agent-hub-skills) | 可分发的 Skills 与自动化任务包     |
| `docs/reference/skills-manager/`                                | 导入来源清单与原许可证             |

`packages/agent-hub-core/` 是独立版本的 Rust 核心库，目前提供 Agent 启动方案逻辑。

默认本地布局：

```text
~/.agent-hub/
├── library/
│   ├── agent-hub.db
│   ├── skills/
│   ├── scenarios/
│   └── cache/
├── repo-config.json        # 用户调整库位置后生成
├── library.lock
├── bin/agent-hub-cli       # Windows 为 .exe
└── logs/
```

库内还包含来源缓存、同步元数据及本地密钥等运行文件，由核心模块管理，不提交到仓库。移动库后，`repo-config.json`、`library.lock`、日志和 CLI 仍使用固定的 `~/.agent-hub`。Windows 对应 `%USERPROFILE%\.agent-hub`。

旧版 `~/.agenthub` 和原管理器的 `~/.skills-manager` 不自动迁入，已有 Agent 原生技能目录保持其工具约定。

## 共享帮助与公开文档

- `docs/help/`：共享 Markdown 正文、资源、分类导航与维护说明；只发布明确选定的帮助内容。
- `docs-site/.vitepress/`：独立 VitePress 配置，站点构建输出到 `_site/docs/`。
- `scripts/docs/`：正文/导航校验、链接与锚点解析、双端生成及开发监听。
- `shared/help-catalog.mjs`、`shared/help-search.mjs`：跨应用与网站的文章语言回退和中文搜索分词规则。
- `src/lib/help/`：离线文档类型、查找、分享地址与本地搜索。
- `src/components/help/`：目录、列表、文章与 Markdown 链接适配；`src/views/Help.tsx` 组合帮助路由与搜索状态。
- `src/generated/help/`、`public/help-assets/`、`docs-site/.generated/`：忽略的构建产物，由内容源重建。

### 发现与自动化安装入口

- `src/views/Discover.tsx`：Skills／自动化类型及来源导航，兼容旧安装链接。
- `src/components/discovery/`：自动化来源读取、紧凑任务卡片和预览／配置／安装向导。
- `src/components/AutomationScheduleInput.tsx`：安装与任务编辑共用的日程输入。
- `src/lib/automationDiscovery.ts`：安装来源类型和依赖展示；`src/lib/automation.ts` 统一日程格式化。
- `src-tauri/src/core/automation/package/catalog.rs`：Git checkout 中的有界任务发现、固定版本快照与清理。

## 产品模块维护约定

- `products/` 只声明产品选择；构建解析、生成文件和前端构建集中于 `packages/agent-hub-core/build/`，根启动脚本保持薄入口。
- 新功能实现及侧栏贡献放在 `src/features/<name>/`。公共工作台只消费贡献 interface，不接管模块业务状态。
- 跨功能可选集成的共享契约与缺省适配放在 `src/integrations/<name>/`；公共类型不反向导入可选实现。
- 编译身份及运行目录从 `src-tauri/src/product/` 派生；构建产物不存放到功能源码目录，也不进入 Git。

## AI Native 原型位置

`docs/prototypes/ai-native/index.html` 是可直接打开的独立单文件原型，`README.md` 说明体验路径和验证边界；`docs/prototypes/catalog.json` 登记启动入口。原型的实验开关、流程定义、演示运行和证据数据均在内存中，不读取真实项目或调用后台服务。

命令面板通过 `agent-hub://flags` 打开正式功能配置。AI Native 生产模块和工作流执行 CLI 仍待实现。拟议模块边界与存储约束见[统一规划](../plans/agent-hub.md#ai-native-场景流程编排)，待实现后再补实际目录树，不以原型文件代替正式模块。
