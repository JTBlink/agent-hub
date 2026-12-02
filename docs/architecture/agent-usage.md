# Agent 订阅用量

用量查询独立于技能库、项目与终端，首期支持 Claude Code 与 Codex 的官方订阅额度。它查询账户额度，不统计本地会话 token，也不估算 API 账单。

## 模块边界

- `src-tauri/src/core/agent_usage/` 定义快照、提供方适配器、凭据读取和内存缓存；不依赖窗口、数据库或 Tauri。
- `src-tauri/src/commands/agent_usage.rs` 读取应用代理设置，将查询委托给 core。
- `src/lib/tauri.ts` 提供 `getAgentUsage`；`src/lib/agentUsage.ts` 保存展示契约与有效周期计算。
- `src/hooks/useAgentUsage.ts` 管理前台刷新和请求状态；`src/components/usage/` 独立展示状态栏摘要与详情。

`Layout` 只挂载状态栏组件。更换项目或页面不重建查询模块；后续提供方只扩展 core 适配器和共享提供方定义，不进入项目或终端生命周期。

## 获取方式

Claude 使用 `CLAUDE_CONFIG_DIR` 或默认 `~/.claude`。macOS 优先读取对应账户的 Claude Code Keychain 项，再兼容 `.credentials.json`；自定义配置目录使用独立服务名，不回退到另一个账户。读取现有 OAuth access token 后请求 `https://api.anthropic.com/api/oauth/usage`。环境或全局 settings 明确配置 API key／自定义服务时显示不支持。登录失效时由 Claude Code 自己更新登录，本模块不刷新或重写凭据。

Codex 复用工具检测模块解析本机 CLI，以临时目录启动短期 `codex app-server`，继承当前 CLI 环境及 `CODEX_HOME`；仅为该探测进程覆盖审批策略为 never、沙箱为 read-only，避免旧审批配置阻止启动，不修改配置文件。完成 initialize 握手后，先以 `refreshToken: false` 调用 `account/read`，仅对 ChatGPT 账户调用 `account/rateLimits/read`；模型提供方的 `requiresOpenaiAuth` 不用于否定已有 ChatGPT 账户。优先使用 `rateLimitsByLimitId.codex`，兼容单 bucket 响应。允许跳过启动提示和空行，仍限制总输出与查询时长。整个流程不创建 thread、turn 或发送提示词。协议见 [Codex App Server](https://learn.chatgpt.com/docs/app-server)。

Codex 同时读取可选的 `rateLimitResetCredits`：以 `availableCount` 为可用次数的权威值，`credits: null` 表示仅有数量，明细可能被服务截断，不能按明细条数推算次数。缺失时不显示，明确返回 0 时显示 0；明细仅展示 available 状态及可选到期时间。Codex 在状态栏与详情中优先展示，剩余有效期不超过 72 小时时用红色提示尽快使用，并在状态栏显示提醒；已到期额度仅标记到期。用户可在逐份额度右侧点击使用按钮，经确认后通过 `account/rateLimitResetCredit/consume` 消耗指定 `creditId`；仅有数量时由服务选择额度。每次确认意图生成 UUID 作为 `idempotencyKey`，失败重试复用同一标识。后端与 Codex 查询共用互斥锁，操作后立即重读额度并替换缓存；结果不明时清除旧缓存。重置成功而刷新失败时仍保留成功结果，提示重新刷新，不将其误报为消耗失败。自动查询和到期提醒不会发起消耗。

Codex 可选读取 `CODEX_HOME`（默认 `~/.codex`）下 `auth.json` 的 `id_token` 订阅元数据，复用 1 MiB 有界凭据读取。仅在在线 `account/read` 返回的账户邮箱与套餐均匹配缓存身份时提取 `chatgpt_subscription_active_until` 和可选的 `chatgpt_subscription_last_checked`，账户不匹配、文件缺失／不可读或字段无效均省略，不影响额度查询，也不回退到其他目录。JWT 仅解码用于展示，不用于鉴权，不刷新或重写登录。额度查询与手动消耗重置后的快照均附带此可选信息。详情在名称旁仅显示有效期月日，完整本地时间、登录缓存说明及订阅核验时间放入悬停提示；剩余 7 天内提醒，日期已过仅提示核实续费，不判定会员失效或自动续费状态。前端仅收到两个时间戳，不接收身份或令牌。

## 缓存与刷新

Codex 探测进程的 PATH 保留继承目录的优先级，并补充工具检测的固定搜索目录及 CLI 所在目录，使桌面环境也能运行依赖 Node.js 的 npm 启动脚本。仅调整子进程环境，不修改系统或用户配置；用量查询与手动重置共用此启动逻辑。

每个提供方独立互斥锁合并并发查询；普通读取缓存 120 秒，显式刷新和临时查询错误的最短间隔为 15 秒。429 按 Retry-After 冷却，未提供时使用 300 秒。两个提供方并行，单方失败不影响另一个结果。Claude HTTP 超时 12 秒；Codex 协议查询超时 40 秒，并在完成、失败或超时后回收探测进程，Unix 同时回收其独立进程组。

界面在窗口可见且拥有焦点时自动查询。桌面以 Tauri 原生窗口焦点为准。正常每 5 分钟自动刷新，恢复焦点时补查；网络、协议或 IPC 等临时查询错误在前台每 30 秒重试。每个提供方的刷新时间由上次实际查询时间和对应间隔计算，限流使用提供方冷却时间，读取缓存不会推迟重试。手动打开详情或点击刷新也能查询。卸载清理监听与计时器，旧请求不能覆盖新生命周期的结果。正在刷新时保留已有数据显示；失败清除旧百分比，显示明确状态。超过重置时间的缓存周期不再作为当前额度展示。

## 数据与隐私

桌面应用可能不继承终端 Shell 的代理环境变量。CLI 在终端中能查询、桌面中却报网络错误时，应核对应用的网络代理设置。关闭应用内代理会保留地址，后续查询沿用应用的网络环境。代理连接失败归类为网络错误。切换实际使用的代理后，下次查询重新取数，并继续遵守服务端限流冷却。

IPC 仅返回可选的订阅有效期与订阅核验时间、提供方、状态、周期百分比、重置时间、查询时间、冷却秒数及可用重置额度的数量、额度标识、类型、标题与到期时间，不包含凭据或账户身份。HTTP 重定向关闭；凭据和响应体不写日志。凭据文件上限 1 MiB、Claude 响应上限 1 MiB、Codex 协议输出上限 2 MiB。查询快照只保存在进程内存，无数据库迁移、配置持久化或备份内容。

状态栏始终保留用量详情入口；有有效额度时展示提供方百分比，真实的 0% 用量仍然展示。没有有效数据时显示“Agent 用量”图标与文字，不显示占位百分比，仍可打开详情并手动刷新。详情区分没有额度数据、未安装 CLI、未登录、API key 模式、凭据不可读、登录失效、无权限、限流、网络失败与响应异常；未知额度不显示为 0%。
