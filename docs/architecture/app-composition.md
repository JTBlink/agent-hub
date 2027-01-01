# 应用组装边界

AgentHub 保留一套主体源码和产品构建流程。标准版、个人版与 Agent Flow 定制版通过产品配置选择编译能力，保持一套公共实现；不引入动态扩展宿主。

[Agent 工作台](agent-team.md)通过独立的 `agent-team` 能力注册路由、侧栏和数据命令，复用现有的 Herdr 终端和自动化任务接口。

## Rust 桌面宿主

`src-tauri/src/lib.rs` 导出共享 `builder()` 和 `run(context)`。`main.rs` 处理 CLI smoke 分支，并通过 `tauri::generate_context!()` 提供当前宿主的配置、权限与前端资源。

桌面实现按职责组织在 `src-tauri/src/desktop/`：

- `mod.rs`：组装共享状态、Tauri 插件、初始化回调与 IPC handler。
- `startup.rs`：初始化日志、后台服务、托盘和主窗口关闭处理。
- `ipc.rs`：集中注册内置命令，保留 `commands::ipc::main_only` 的调用 WebView 校验。
- `lifecycle.rs`：恢复主窗口、退出、重启及资源回收。
- `workspaces.rs`：创建／聚焦完整工作区窗口、登记可信 WebView、协调各窗口退出与资源回收。
- `tray/`：托盘菜单、操作、刷新调度、文案与相邻测试。
- `quick_shot/`：组装[快速截图](quick-shot.md)的独立窗口、系统快捷键、CLI 适配和活动窗格粘贴。

标准入口调用：

```rust
app_lib::run(tauri::generate_context!());
```

后续宿主可在相同 Builder 上添加编译时集成的 Tauri 插件：

```rust
app_lib::builder()?
    .plugin(extension_plugin)
    .run(tauri::generate_context!())?;
```

`builder()` 会初始化应用数据库，应该在每次桌面启动时调用一次。宿主仍需提供名为 `main` 的可信应用 WebView；额外工作区窗口由后端按主窗口配置创建，加载同一前端入口与项目路由。内置命令兼容保留 `main_only` 名称，实际校验主 WebView 或后端登记的工作区身份，预览 WebView 始终排除。详见 [ADR-0021](../adr/0021-multi-workspace-windows.md)。

扩展的命令和初始化通过插件注册，不再次调用宿主 Builder 的 `setup` 或 `invoke_handler`：这些方法会替换共享回调，导致公共初始化或内置命令丢失。插件还必须自行约束命令调用者并配置所需权限，不能假定内置命令的 `main_only` 自动保护插件命令；预览网页不能获得应用权限。

`run()` 改为显式接收 `tauri::Context<tauri::Wry>`。这样桌面配置与资源在可执行入口生成，共享库不再嵌入标准入口的 Context；CLI 继续直接复用 `core/`。

## 前端组合

`src/App.tsx` 保留共享 Provider、Router、关闭保护、恢复对话框与通知。`src/app/routeDefinitions.tsx` 定义公共页面，`AppRoutes.tsx` 渲染路由。

宿主可以传入 `extensionRoutes`，让额外页面在同一个 Layout 和 Provider 下渲染：

```tsx
<App extensionRoutes={[{ path: "/extra", element: <ExtraPage /> }]} />
```

扩展页面使用不与公共路由冲突的路径；页面参数只增加路由，不自动增加侧栏菜单、IPC 权限或后端能力。

## 尚未拆分的部分

React 工作台仍通过共享 Vite 工程构建。SDK 注册表候选将桌面源码及 React 构建入口放在 `agent-hub-desktop`，字体放在 `agent-hub-fonts`，由 `agent-hub-core` 的构建命令解包并按产品清单组装。私有产品可以通过 `desktopPlugin` 引入本地 Tauri 插件。详情见 [SDK 定制说明](../../packages/agent-hub-core/README.md)。

内部 Skill Hub 通过 `agent_hub_core::skill_source::SkillSource` 接入。插件注册来源并负责认证、查询和下载指定版本，桌面宿主调用来源并负责归档校验、安装和库登记。插件由产品构建期注册，并配置本地可信 WebView 权限。

## 共享 Rust 核心库

`packages/agent-hub-core` 独立维护库版本。当前桌面与配套 CLI 调用这个 crate 的同一套 Agent 启动方案解析、兼容校验和计划指纹实现。宿主管理配置持久化、修订保护、云备份恢复和后续启动。开发与验收命令见[核心库复用与升级](../../.agents/rules/project/product-development.md#复用和升级-rust-核心库)。

## 产品编译时组装

产品清单位于 `products/`：`standard.json` 保留默认完整功能，`personal.json` 默认包含端口管理，`agent-flow.json` 定义面向企业 AI Native 研发编排的 Agent Flow 定制版，启用 GitLab 与 Herdr，关闭云端备份，代码平台只支持 GitLab，不编译或展示 GitHub 集成。产品可通过 `productName` 配置安装包名称与窗口标题；该名称不改变稳定产品 ID 或数据路径。脚本缺省选择标准版；产品类型与 Rust 构建 profile 独立，功能依赖通过 Cargo features 解析。可选能力及产品选择统一在 `products/features.json` 管理，覆盖 Herdr、云端同步、GitHub、GitLab、端口管理和会话追踪；产品清单只保留身份与界面排列。标准版与个人版启用会话追踪。自定义产品可在 `features` 中选择 `traces`，并把 `traces` 放入工作台侧栏；关闭功能时不加载对应页面或桌面命令。

`./agent-hub.sh build --product personal --debug --bundles app` 经共享 Node 入口解析产品，向前端、桌面和配套 CLI 传递相同配置摘要与实际特性集合。`src-tauri/src/product/` 保存编译期身份；`build-info` CLI 与 `get_build_info` IPC 只读返回该身份，前端在应用 Provider 初始化前核验，拒绝混用资源。

前端 `@app/product` 指向产品配置，`@app/herdr` 根据选定特性指向功能实现或不注册监听和 IPC 的缺省适配。公共线协议和历史布局解析位于 `src/integrations/herdr/`，不依赖可选实现。`src/features/herdr/module.ts` 声明侧栏贡献，工作台负责排列、选择和布局；Herdr 面板在实际使用时加载。

产品构建的 TypeScript 根入口与 Vite 导入图仅覆盖启用功能；Vite 输出 `product-build.json` 记录实际模块，并拒绝个人版包含 Herdr 实现。全源码质量检查另行运行，不能把全源码类型检查与产品编译混为一谈。

构建工具集中于 `packages/agent-hub-core/build/`。标准 Cargo 输出保留 `src-tauri/target/`；独立产品使用同级 `src-tauri/target-products/`，前端、sidecar 和类型检查结果按产品与配置摘要隔离在忽略目录。标准版清理不遍历个人版目录。详细命令与运行路径见[编译与安装](../../.agents/rules/project/build-and-install.md)。

个人版具有不同的应用 identifier、开发端口、应用数据、平台任务标识和 CLI bridge。Agent Flow 保留独立安装标识，运行时通过 `dataId: standard` 使用 AgentHub 的数据和原生任务身份。两版各自打开桌面窗口，使用各自的功能清单、日志及 CLI 调用入口。标准版继续使用原数据；产品 ID 在同一产品特性集合变化时保持稳定。共享项目文件、原生 Agent 登录及系统 Hosts 属于用户选择或系统拥有的资源，不能把版本目录隔离描述为这些资源被复制。个人版未配置专属更新通道时不查询标准版更新源。

新增功能与产品配置的操作步骤见[产品配置与独立功能开发](../../.agents/rules/project/product-development.md)。

GitHub 与 GitLab 的后端实现分别位于 `core/platforms/github/` 与 `core/platforms/gitlab/`，任务领域只保留共享模型、验证与有界结果解析。GitHub 的凭据、备份 HTTP 接口、更新源与引导连接归 GitHub 模块，通用 Git 备份命令不依赖它。平台类型保留用于兼容已有绑定，实际查询在平台不可用时先拒绝，不执行外部 CLI；列表不展示不可用绑定，原始数据不删除。

代码贡献由产品的 `contributions` 能力独立启用，选择 `github`、`gitlab` 或两者提供数据。关闭 `contributions` 会移除该功能的路由、侧栏入口、IPC 和后台同步。统计模块通过平台适配器读取远端数据，共用平台账号服务；页面复用任务面板的账号入口、`PlatformAccountsProvider` 和账号弹窗，分别保存各平台的同步频率和并行仓库数。每个平台同一时间只运行一次同步，由后端 `core/contributions/live` 持有当前进度和最近一次的统计结果；页面通过 `contribution_state` 读取、`contribution_sync` 发起，并订阅 `contribution-sync` 事件，离开页面不影响同步。打开页面只读取缓存和当前进度，无缓存时提示用户点击「立即同步」。应用运行期间，已有成功同步记录或已配置的平台独立检查同步计划，默认每 6 小时一次，保留用户设置的每天或暂停。可由自动化脚本调用 `agent-hub-cli contributions sync --platform gitlab` 在运行中的桌面端发起或加入后台同步，用 `agent-hub-cli --json contributions status --platform gitlab` 查询 `running`、`failed` 和毫秒时间戳 `synced_at`。使用外部日程时可暂停内置日程。每次同步成功后，结果和各仓库的同步基线写入 `<数据目录>/cache/contributions/<平台>.json`（不随备份同步，超过 64 MiB 不写入）；应用启动时在后台线程读回该文件，页面打开即显示，下次同步复用基线。在应用内切换或退出账号后，内存中的结果失效并删除该平台的文件。

GitLab 的「我加入的仓库」读取成员项目的完整信息，排除平台已标记待删除的项目。手动选择仓库仍按可访问范围处理。贡献概览在筛选时间、作者和仓库后按完整提交 SHA 去重，优先采用统计完整的记录。趋势和作者汇总使用同一组记录。仓库清单保留各自的提交，跨仓共享提交会使各仓库之和高于概览。合并请求始终分仓统计。

源码变动行是新增行与删除行之和。平台确认没有父提交且已识别的源码变动达到 10,000 行时，仓库提交明细保留原始记录并标为「大规模初始化，未计入贡献」。概览、趋势、仓库和个人贡献均排除整笔提交，包括源码提交数、源码行、测试行和三方库行。合并请求独立统计。

同一份报告中，完整 SHA 相同的副本可分别提供根提交标记和源码行数。满足条件后，筛选任一仓库都会排除这笔初始化。旧版缓存和其他副本都无法确认根提交时，仍按普通提交统计。默认三方库目录包含 `prebuilt`、`prebuilts`、`prebuilt_deps`、`prebuilt-deps`、`prebuild` 和 `oh_modules`。升级时仅扩展与旧版默认值相同的清单，保留自定义目录。`patrol_test`、`test_driver`、`ohosTest` 以及名称以 `Tests` 结尾的目录按测试统计。同步未完成时页面沿用上次结果，并标明其同步时间。

平台账号服务位于 `core/platforms/accounts.rs`，CLI 进程调用由 `core/platforms/cli.rs` 与仓库任务共用；GitHub／GitLab 在各自 `accounts.rs` 定义登录、查询、切换命令和安全字段解析。GitHub 使用 CLI 原生已保存账号切换；GitLab 每个主机独立保存登录，同一主机更换身份通过重新登录完成。Token 仅通过标准输入交给 CLI，应用不持久化凭据、不返回原始登录诊断。`platform_account_hosts_v1` 仅保存已验证站点的主机与来源元数据，默认空，最多 64 项；账号弹窗可移除站点记录，不执行 CLI 登出。

前端 `components/accounts/PlatformAccountButton` 与 `usePlatformAccountSummary` 提供可复用账号入口，通过 `PlatformAccountsProvider` 与弹窗共用来源身份状态，独立于任务查询汇总已认证的当前身份，按平台、主机和账号去重，最多并行读取两个来源；筛选平台只改变显示，手动刷新或登录变更才重新读取，关闭页面时取消旧请求。入口复用统一仓库平台图标，完整账号与主机保留在提示中。站点选择按已登录、待检查、不可用、未登录排序，使用主机、账号与项目名区分来源；选择不随异步排序变化。添加账号默认走 CLI Auth 流程，Token 为可选方式。平台模块可解析设备授权提示，终端只向授权组件提供合并软换行后的可见文本；验证码只在当前授权界面内存中保留。账号弹窗关闭依赖显式操作，授权与身份验证期间禁止关闭，并在窗口恢复时修复原生 dialog 的显示状态。已验证的写入结果直接更新共享身份快照，并覆盖早先的读取结果；任务仓库刷新在后台执行，不阻塞账号切换。

前端 `components/accounts/` 提供独立账号弹窗，与仓库连接编辑器分离；通过平台注册表接入各自模块的能力，不直接导入平台实现。即使没有项目也可使用默认 CLI 登录；已配置的项目专用入口保留启动器和工作目录。站点发现复用 `core/platforms/hosts.rs` 的 CLI 主机缓存，兼容旧版 glab 的多站点文本状态；账号详情只查询当前平台与站点，切换或关闭时取消旧读取并忽略迟到响应。交互式登录复用 `TerminalPane` 与后端 `TerminalManager` 的生命周期、输入、背压和主题；Token 登录与账号切换完成后重新核对 API 身份，任务侧清理身份缓存后重新查询。

云端同步通过 `cloud-sync` 控制命令注册、备份核心、后台启动与退出动作。共享本地修改通过窄范围的 `cloud_sync` 通知／恢复接口对接，关闭时无备份 I/O。前端静态入口通过能力清单选择实现或无副作用缺省模块；产物模块清单拒绝包含被排除的能力。构建脚本从同一能力清单生成编译能力信息，桌面与 CLI 不再手工维护另一份能力枚举。

GitLab CLI 的默认入口由 `core/platforms/gitlab/cli` 解析。设置的网络页提供优先查找路径与检测结果，设备配置保存在 `~/.agent-hub/tools/glab/search-paths.json`，不进入备份或同步。优先级为 `AGENT_HUB_GLAB_PATH` 环境变量、自定义路径、本机 PATH 与通用安装位置、已下载版本；仅实际使用 CLI 且本机没有有效入口时下载官方最新稳定版，校验 SHA-256 和版本后原子发布。自定义路径允许直接指定文件、安装目录或 `.mjs` 启动器，支持 `*` 等非递归通配符，同一模式按语义版本优先选择；不存在的候选继续回退。专用插件等安装位置仅通过用户配置提供，产品不维护其路径。显式项目启动器仍保留优先权。设置与站点发现只检查本机，不触发下载；保存设置后清除站点及身份缓存。下载复用应用的网络代理设置，未设置时沿用进程网络代理环境，缓存和安装锁同样只保存在设备本机。

可用 `cargo test --manifest-path src-tauri/Cargo.toml --lib core::platforms::gitlab::cli` 运行本机路径与归档测试；显式联网验收使用相同命令追加 `-- --ignored`，会下载并执行官方稳定版到自动清理的临时目录。其他平台归档的本机测试不代表已完成对应平台的原生验收。

## 实验性功能与 AI Native 原型边界

产品能力由编译时清单管理，`FeatureModule` 负责面板贡献与可选路由。命令面板输入 `agent-hub://` 或 `agent-hub://flags` 可打开独立的功能配置页。侧边栏入口的显隐和主要入口排序按产品保存在本机，活动栏按当前产品清单应用偏好。常规设置入口常驻。功能配置页提供侧边栏入口管理和实验性功能的可用状态。恢复侧边栏默认清除这两项偏好。隐藏入口后，现有路由、手动命令和快捷键仍可打开功能。默认工作区面板优先选择第一个可见的工作区入口。运行时实验开关仍待接入。

[AI Native 原型](../prototypes/ai-native/README.md)独立放在 `docs/prototypes/ai-native/`，未接入正式路由、侧栏、IPC、CLI 或后台生命周期。原型演示默认关闭、手动开启后显示独立侧栏，并可按场景编辑 Skill 与脚本流程；其状态仅在内存中，未形成生产执行能力。

后续设计要求产品编译能力与本机实验开关共同决定模块可用性；`agent-hub://flags` 只负责应用内导航，开启开关不自动启动任务，也不恢复被产品裁剪的模块。公共壳管理导航与可用性，AI Native 模块负责业务流程，现有 Agent 启动和平台模块继续提供共享能力。详细的地址规则、模块职责、脚本化契约、执行恢复与验收边界集中在[AI Native 场景流程编排](../plans/agent-hub.md#ai-native-场景流程编排)，未实现内容不列入当前产品能力清单。

## 工具箱

标准版和个人版从活动栏进入 `/toolbox`，默认显示外接硬盘。左侧工具箱上方是工具列表，下方是当前工具的目标机器和操作。重复点击活动栏图标只收起或展开侧栏，保留当前工具、查询条件和所选机器。外接硬盘与端口管理只操作本机。端口管理保留 `/ports` 和产品功能开关，应用管理保留 `/applications`、远程机器选择与执行记录。云同步可用时，侧栏底部提供同步页面入口。

外接硬盘页 `/toolbox/volumes` 按 UUID 合并当前外接卷与已保存清单。清单位于 `user-config/volume-mounts.json`，仅含版本和卷名、UUID，最多 32 个卷。启用云同步的版本沿用现有 Git 备份、恢复和冲突检查。清单中的离线卷保留到用户明确移除。删除条目不会卸载磁盘。

每台 Mac 在本地单独开启登录挂载。登录项和日志集中在 `~/Library/Application Support/VolumeMount/`，`~/Library/LaunchAgents/` 仅放对应链接。开关下次登录生效。登录程序只读取本机已同步的清单，按 UUID 核对外接卷，跳过已挂载卷，约 70 秒后结束重试。它不启动 AgentHub，不上传挂载路径、命令、凭据或日志。其他系统可查看已同步清单。
