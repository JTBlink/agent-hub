# 通用 Agent 启动与场景适配

Agent 是可选能力。普通自动化任务执行自己的命令；需要交互式 Agent 的场景优先使用 Herdr Core，桌面自动化在未安装 Core 时退化到内嵌终端，不在各场景重复实现进程启动或模型调用。原生终端降级对任务初始提示词使用 Agent CLI 的明确参数适配；未支持的类型必须报错，不能猜测按键或向未知前台进程投递。

## 模块边界

| 模块                                                                                                         | 职责                                                                                                          |
| ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| `core/agent_launch_config`                                                                                   | 可移植启动指令、默认 Agent、argv 解析、修订保护与持久化。独立于 Herdr、UI、任务与 Git。                       |
| `core/agent_launcher`                                                                                        | 通用入口选择已安装的 Herdr 或原生终端；Herdr 已受理或结果不明时不降级重跑。                                   |
| `core/herdr/agents`                                                                                          | 通用 Herdr 启动：明确会话、窗格、Agent 名称、类型和已解析指令；核验空闲 Shell，发起一次，验证身份并等待就绪。 |
| `core/herdr/session`、`core/herdr/control`                                                                   | 会话与工作空间定位、窗格操作及已有 Agent 的安全交互。                                                         |
| 场景适配器                                                                                                   | 选择项目和目标、决定复用或新建布局、准备提示词、处理业务结果。                                                |
| `core/agent_execution`                                                                                       | 受管理的 Agent 执行：显式请求、运行锁、输出流和旧结果恢复；不包含任务筛选与评审规则。                         |
| `core/herdr/agent_execution.py`                                                                              | Herdr 专有的面板归属、布局、状态观察与恢复；启动统一委托 `core/herdr/agents`。                                |
| `core/state_store`                                                                                           | 公共状态读取、进程运行锁及兼容的 Python 扩展事务存储。                                                        |
| `core/python_support`                                                                                        | 公共 Python 检测及按内容版本发布共享模块。                                                                    |
| [`agent-entry.py`](https://github.com/JTBlink/agent-hub-skills/blob/main/automations/_shared/agent-entry.py) | 任务薄适配器：从旧/新布局解析配置、提示词与状态目录，将请求交给 CLI。                                         |

## 多套启动方案

`user-config/agent-launch.json` 的 v2 文档按 Agent key 保存 `schemes: { default_id, items: [{ id, name, instruction }] }`。每个 Agent 允许 1–32 套，ID 与名称在该 Agent 内唯一；全局默认 Agent 与各 Agent 默认方案分别保存。未自定义的 Agent 从适配器派生唯一默认方案，不重复落盘。自定义入口与参数沿用统一 argv 解析，不能通过任务覆盖另一份全局配置。

v1 `instructions` 在读取时无损转换为每个 Agent 的 `default` 方案，保留原指令；仅在下一次正常修订保存时发布 v2，不因读取重写文件。新保存不再输出 `instructions`，未知 Agent 的已有指令仍保留。备份恢复沿既有 user-config 发布事务与格式校验，不创建第二份方案权威源。

设置页复用同一快照通知更新各入口。终端与 Herdr 的启动意图携带可选方案 ID；菜单多套时悬浮展开。点方案名称沿用自动选择后端，点 Herdr 图标则明确使用当前终端挂接的 Herdr Core 会话，无挂接时使用默认会话。该意图不进入终端布局恢复，重启不重放启动。

自动化 `config/agent.json` 通过可选 `launch.scheme_id` 固定方案，省略时跟随该 Agent 的默认方案；命令及名称不复制到任务中。共享执行器在每次新启动前通过 CLI `agents launch resolve <agent> --scheme <id>` 读取当前定义，并将同一引用传给 Herdr `start` 或原生 `terminal`。方案删除、恢复后 ID 不存在或格式错误时停止并报告，不静默改用默认方案。共享执行器同时将解析时的计划指纹传给启动命令；若启动前有效程序或参数变化则拒绝发起，不将不同版本混合。指纹仅用于本次调用，不写入任务定义。旧任务的额外参数继续追加，提示词方案独立。

## 启动契约

调用方必须明确目标会话及窗格，不依赖调用 Agent 的隐式环境。通用启动输入是已解析的 `Launch { key, kind, program, arguments }` 与 `session/name/pane`，不包含任务编号、模板、日程或模型字段。桌面 terminal、侧栏新建、任务面板和自动化 CLI 使用同一实现；未来场景只需编写布局与业务适配器。

配置解析和启动分开：可以只预览有效指令，不启动任何进程。全局默认值用于后续启动，任务显式参数可以覆盖；运行中的会话不因设置或 Git 恢复而重启。

本地交互入口通过 `terminal_create` 提交 Agent、工作树和可选方案 ID。`core::agent_launcher::InteractiveAgent::prepare` 解析指令并交由共享终端启动器处理。安装 HC 时通过 `hc connect` 调用 `terminal.run`，发布共享标签并挂接查看器。未安装 HC 时，自动模式使用内嵌 PTY。显式 HC 会话先核验会话身份，再执行同一启动流程。

底部工具栏支持「终端」「提示词」和「Agent」。选择「提示词」（`action: "prompt"`）时，只需填写名称和提示词。点击后发送到当前工作树选中的 Agent 会话，可跨 Agent 复用。普通 Shell 无法接收提示词。需要指定 Agent 或启动方案时选择「Agent」。全局指令随 `user-config/terminal-toolbar.json` 自动备份和同步。项目专用指令保存在当前仓库中，随 Git 分发。本次运行的参数与提示词不写入终端布局，恢复时不重放。

快捷指令依次读取全局配置、已登记的项目主目录和当前工作树。主目录与当前工作树相同时只读取一次。子工作树的 `overrides` 按字段覆盖主目录的有效指令，其他字段继续继承。若两个检出随 Git 带有同 ID 的完整 `entries`，使用当前工作树的完整定义，只显示一次。项目文件中的完整定义仍不能占用全局指令 ID。

「项目快捷指令」在同一批保存中支持多条覆盖和项目专用指令。当前工作树根目录的 `.agent-hub/shortcuts.json` 可随项目 Git 提交。`overrides` 以已保存快捷指令的稳定 ID 为键，只存覆盖字段。可以修改提示词、Shell 命令、Agent、启动方案、运行方式、名称、图标和显隐。未覆盖的字段继续继承。可选文本字段用 `null` 清除，布尔值可直接设为 `false`。`entries` 保存项目专用指令，顺序跟随文件列表。CLI 的 `shortcuts add/update/move/delete` 指定 `--project` 或 `--worktree` 后只编辑该文件的 `entries`，不会修改全局定义和 `overrides`。通过 `shortcuts config show/apply` 管理覆盖。

```json
{
  "schema_version": 1,
  "overrides": {
    "review": { "prompt": "检查公共 API 的兼容性。" },
    "check": { "command": "cargo test" }
  },
  "entries": [
    {
      "id": "lint",
      "action": "command",
      "label": "Lint",
      "icon": "terminal",
      "visible": true,
      "command": "cargo clippy"
    }
  ]
}
```

编辑器可逐条恢复继承或移除项目专用指令。同名但 ID 不同的指令可并存。未匹配到当前用户已保存指令的覆盖留在项目文件中，待对应指令可用后生效。

CLI 的 `shortcuts config show` 只返回当前工作树文件的配置和 `revision`。修订号同时校验全局、主目录和当前工作树的版本。将返回的 `document` 编辑后交给 `shortcuts config apply --file <JSON>`，也可以使用 `--file -` 从标准输入读取。应用时替换整份项目配置。传入 `--revision <revision>` 可以防止覆盖读取后发生的变更。命令默认选择当前已登记的工作树，也支持 `--project` 和 `--worktree`。确认生效内容可用 `shortcuts show <ID> --worktree <路径>`。

Codex 快捷指令的提示词可以以 `/goal ` 开头，后面填写目标和完成条件，支持多行编写。桌面为每次运行使用独立的 Codex 对话，等待 Codex 空闲后把压成一行的命令交给输入框。选择「复用专用标签页」时，新对话在原标签内开启。其余运行方式新建标签，并按本次启动 ID 将共享终端关联到该标签。此功能需要 Herdr Core 和支持 Goals 的 Codex。投递失败时在同一个终端标签显示原因，并保留终端供检查。

Codex 的默认启动方案包含 `-c check_for_update_on_startup=false`。在 Agent 设置的 Codex 启动指令中，可用「跳过启动更新检查」切换所选方案的这一组参数。已保存的方案沿用其指令。

终端操作中的粘贴按钮可长按或右键打开剪贴板列表。列表打开时读取当前系统剪贴板，合并当前窗口在终端复制、粘贴或查看过的最近 20 条去重文本。历史仅保存在窗口内存，每条最多 64 Ki 个 UTF-16 代码单元。选中文本时在原窗格通过现有的 xterm 粘贴入口插入，并保留系统剪贴板内容。图片入口使用当前系统剪贴板。

CLI `shortcuts list` 和 `shortcuts show` 加上 `--project` 或 `--worktree` 可查看生效指令。返回的 `scope` 表示指令作用域为项目（`project`）或全局（`global`），两种指令在底部工具栏按配置顺序混排，`overridden` 表示指令是否应用了字段覆盖，`inherited=true` 表示当前工作树沿用主目录的指令。子工作树自行覆盖部分字段后，`inherited` 为 `false`，其他字段仍可继承。用 `shortcuts list --worktree . --scope project` 筛选项目指令。`shortcuts run <ID 或名称>` 从当前目录匹配已登记的项目和 worktree，也可显式指定这两个参数。目标作用域内有重名指令时用 ID 选择。默认通过桌面控制通道交给主工作区，沿用快捷工具栏的窗格和 Agent 会话复用逻辑。返回 `requested` 表示桌面已收件。`--here` 在当前终端前台执行并透传退出码，仅使用 HC 的指令走桌面入口。

点击普通 Agent 启动入口或 Shell 命令时，优先通过 `terminal_quick_launch_in_pane` 在当前可见终端里选中的空闲 Shell 窗格中执行。内嵌 PTY 在入队时校验提示符、输入修订和前台所有权，HC 校验终端身份及前台 Shell 后协调输入。当前页面未显示终端、窗格忙碌或指令需要多行参数时，新建终端标签。「复用标签页，继续对话」验证当前 worktree 中选中的终端窗格与快捷指令配置的 Agent 一致，再向该会话发送提示词。如果当前窗格没有匹配的会话，提示用户选择，无需创建标签。发送结果未知时显示错误，保留原会话供检查。

Herdr Core 核对选中窗格的终端标识、工作目录与 Agent 会话。打开已完成会话时共享已读动作，再核对原终端、Agent 和轮次。继续对话可向空闲、运行中或已完成的原会话自动投递。Core 协调输入草稿和提交，并拒绝向等待交互的会话输入。「每次新建标签页」对应 `shortcuts update <ID> --new-tab true`，新标签获得焦点，旧标签与输出保留，达到终端上限时由用户关闭标签。

Codex 提示词还可选择「复用标签页，开启新对话」，CLI 对应 `shortcuts update <ID> --fresh-context true`。首次运行时启动 Agent，后续通过快捷指令 ID、worktree 和 Agent 身份定位原标签。在 Herdr Core 中，对已核验为空闲的 Codex 使用 `/clear`，确认新对话标题后再发送提示词。使用内嵌终端时仍可启动新 Agent。对于已打开的内嵌会话，暂由用户手动开启新对话。

Agent 提示词可选择「复用专用标签页」，也可用 `shortcuts update <ID> --dedicated-tab true` 设置。桌面按快捷指令 ID 和当前工作树查找或创建默认 Herdr Core 会话中的专用标签页。启动过程中、同一轮仍在运行或短时间连点时，重复点击不会再发送。下一轮由用户再次点击触发。

Herdr 原生 `agent start` 只能选择预设可执行文件。指令使用原生可执行文件时传递 argv；自定义路径时，模块确认空闲 Shell、按 Shell 规则引用 argv，再通过 `pane run` 发起，核实兼容的 Agent 身份后命名并等待就绪。未兼容的桌面宿主可以管理启动指令，但不伪装成可由 Herdr 管理的 CLI。

发起失败与发起结果不明均返回错误或带警告的检查目标，不自动重复执行。场景适配器保留新建窗格；提示词投递前保存状态，投递超时不重发。关闭前端终端只断开客户端，不停止后台 Agent。

## 配置与同步

仅可移植设置保存到 `user-config/agent-launch.json`（schema 2）：`default_agent` 与按稳定 Agent key 保存的 `schemes`；schema 1 的 `instructions` 作为迁移输入保留兼容。安装检测、技能路径、排序、启用、凭据及运行状态保留原存储。

独立模块使用现有 RepoLock、user-config 路径边界和原子替换。保存比较修订，外部修改或恢复后旧草稿不能覆盖新设置。未知 Agent key 保留以支持另一设备或未来版本。现有 Git 备份负责上传、合并和恢复，恢复事务在发布文件前验证文档；模块不包含 GitHub 凭据或上传器。

Herdr 侧边栏设置提供“全局默认 Agent”与“默认启动方案”选择，展示所选方案的只读命令，通过“管理启动方案”跳转到对应 Agent 设置统一编辑命令参数。它与 Agent 设置、CLI 共用 `default_agent`、各 Agent 的 `default_id` 及修订保护，不另存 Herdr 启动命令；影响后续默认启动，不重启已有会话。

自动化和快捷工具栏的“管理启动方案”直接打开对应的 Agent 设置。编辑草稿只在内存中暂存，返回原编辑入口时恢复，不进入用户配置、Git 备份或云端同步。

CLI 的 `agents launch schemes list|add|update|delete|set-default` 与桌面共用核心编辑和原子保存，`agents launch default-agent` 单独维护全局默认 Agent。CLI 进程退出后，运行中的桌面文件监听器识别 user-config 变更并通知同一自动备份调度器；桌面未运行时，下次启动的备份轮次收集待备份修改，不承诺退出的 CLI 进程继续上传。自动备份遵守已有启停与远端配置，不擅自开启或改写远端。Git 自动提交说明明确使用 `user-config` 分类；云端同步和恢复仍由统一备份工作区处理方案 ID、名称、指令及默认值，运行状态和草稿不进入同步。

另见[自动化编写规范](../product/automation-authoring.md)与[自动化架构](automation.md)。

## 无 Herdr 降级

受管自动化在确认未安装 Herdr Core 后，将执行请求交给运行中的 AgentHub 桌面，通过现有 PTY 管理器启动。在主窗口的「自动化终端」可查看输出和交互。桌面不可用时，本轮报告错误并由后续调度再次检查。显式调用 CLI 的原生终端命令仍打开系统终端。两者均按 Agent 的 CLI 参数传递任务提示词。支持 Codex、Claude、OpenCode、Hermes 等已声明的初始提示词适配；其他工具可无提示词启动，任务需要明确适配后才能自动投递。

原生终端请求与回执只在本机 `runtime/agent-launches/`，启动前写入唯一 ID，终端执行时独占领取。状态分为 submitted、running、exited；进程退出不代表业务验收成功。任务保存回执，在未知或运行中跳过触发，不在两种后端之间重复发起。登录和审批保留在可见终端。无图形终端的主机明确报错，安装 Herdr 后可使用同一配置。

## 受管理的 Agent 执行

自动化通过共享执行器新建 Herdr Core 终端时，统一使用 `agent-core` 会话，在该会话中按项目目录放置共享 Space，标签使用任务配置的标题。默认会话的工作空间列表和焦点保持不变。服务会话不可用时报告错误。仅支持在 `default` 和 `agent-core` 中按原回执观察、续作和验收清理，未记录会话的旧 HC 回执按 `default` 核验。确认原终端已结束后，新建的恢复终端也进入 `agent-core`。共享布局写入失败时保留已启动的终端和执行回执，可按原终端身份补挂。

需要完整执行与恢复的入口调用 `core/agent_execution::run`；CLI 使用 `agents launch execute`，从 stdin 接收 `ExecutionRequest` JSON。请求显式提供配置文件、提示词文件、状态目录、身份目录、项目目录和本次上下文，不依赖自动化任务类型。`agents launch status --state-directory <directory>` 只读检查旧记录。 `agents launch reconcile` 接收同一请求格式并强制仅收回已有结果；共享执行器将该模式传给后端，所有创建面板、启动 Agent、投递提示词和首次终端降级路径均被排除，即使旧面板在检查期间消失也不会新建执行。GUI 可在阻塞线程调用同一核心入口；普通打开终端或挂接 Herdr 不强制创建执行记录。

创建者可在新受管执行请求中配置 `worktree_acceptance: { project_id, argv }`，由执行器绑定请求的 `workdir` 与登记项目的来源分支。调用方从检出之外运行。使用既有任务适配器时，CLI 可通过 `AGENT_HUB_WORKTREE_ACCEPTANCE_FILE` 读取本地 JSON，其中填写 `worktree_path`、`project_id` 和 `argv`。新的 Herdr Core 回合完成后，执行器在已提交的检出中执行创建者配置的验收命令（直接传递 argv，最多 300 秒）。验收成功后按[受管任务自动合入与清理](../standards/git-workflow.md#受管任务自动合入与清理)处理该提交。查看、恢复、旧执行及未配置验收的任务不触发自动收尾。

`config/agent.json` 可设置 `execution.include_task_variables: false`，使首次执行及原会话续作都不向提示词附加方案变量 JSON。省略时保持原有附加行为；变量定义和脚本环境中的 `AGENT_HUB_VARIABLES_JSON` 不受影响，适合由调度脚本消费额度、超时等参数的任务。

`execution.session_reuse_seconds`（0–86400，默认 0）控制已完成会话的复用。为 0 时，上一轮确认完成后 `execute` 在原 Tab 换新 Agent，与原有行为一致；为正数时，原 Agent 已确认完成、空闲且自 `agent_started_at` 起未超过该时长，就把本轮提示词投递到原会话并照常等待结果，Agent 名称、面板和启动时间保持不变。超时、启动时间不可信或记录缺少 Agent 名称时在原 Tab 换新 Agent 并重新计时；没有启动时间的旧记录从首次复用开始计时。忙碌、待输入、送达不明及 reconcile 沿用原有规则，不因复用而投递。每轮执行日志写明布局结果：复用时给出标签页、面板、会话开始时间与换新时间；换新时写明在原标签页新建并关闭旧面板；只有原面板已关闭时才新建标签页，并明确记录“本轮新建标签页”。

公共模块随 app/CLI 编译嵌入，Python 是已有生命周期实现的运行载体。CLI 将资源原子发布到本机 `runtime/core/<module>/<content-hash>/`，所有任务使用同一修订，旧执行仍持有原资源路径。资源内容不符或路径被替换为链接时停止，不覆盖未知内容。模块不进入任务定义、复制、导出或 Git 备份；任务仅携带适配器，需要支持上述命令的 AgentHub CLI。旧的完整脚本继续可运行，只有显式更新任务才改用公共实现。

配置化启动、命令客户端、空闲 Shell 检查与 argv 处理复用现有 Herdr 模块。交互入口的跟进输入与自动化的忙碌跳过语义各自保留，不通过强行合并策略实现复用。`core/herdr/client` 统一 session 与 control 的命令环境隔离和响应解析。

`.herdr-run.json` 名称与原状态目录保持兼容，身份目录保持原任务 scripts 路径，不因公共实现位置变化而改变 Agent 归属。已尝试投递而没有完成证据时保留旧执行，不以 idle 推断可重发。进程运行锁由共享存储模块持有，退出或崩溃自动释放。

`agents launch continue` 只向已核实的原 Agent 投递明确的续作提示，要求 `continuation_prompt` 和唯一 `continuation_id`；同一标识不重复投递，投递不确定时保留检查点，忙碌、待输入、身份变化或面板消失时不新建替代执行。是否续作、错误分类、退避、模型选择和次数限制由调用方任务决定，公共执行器不内置业务重试策略。

Herdr 提交提示词时短暂等待活动回执；若 Claude 输入仍未提交，执行器仅在原面板身份、会话、完成序号与完整草稿摘要匹配时补交一次 Enter。补交前持久化记录，按键响应不明时不重试；其他输入、会话变化和待回答问题均保留现场。续作只有观察到 Agent 活动后才记录已提交，未决状态不允许换 ID 重发。

### 已关闭面板的显式恢复

`agents launch recover` 接收同一 ExecutionRequest，要求调用方提供 `continuation_prompt` 和唯一 `continuation_id`。仍存活的原 Agent 沿 continue 语义复用；只有确认旧面板和旧 Agent 均不存在，才在任务项目中新建面板及 Agent，并投递明确的恢复上下文。新 Agent 不伪装成原对话；旧检查点归档在同一私有状态目录，回执保存恢复 ID 与归档引用。

恢复由调用方业务授权触发，不把关闭 Tab 推断为完成、取消或清零。任务提供当前业务版本、原批次、成果和未决事项；共享层负责创建及投递的唯一回执、运行锁和身份核验。送达未决、旧 Agent 仍在、原面板被其他进程占用时保持待核验，不启动替代者。reconcile 和 continue 的原有只读/不替代契约保持不变。

## 原生权限模式依据

内置方案采用宿主原生的自动批准参数。Codex 还采用[启动契约](#启动契约)中的更新检查选项。默认方案不会写入提供方全局配置或固定模型，已保存指令保留原文。下表的扩展命令于 2026-11-18 按官方参考核对。

| Agent       | 新默认                            | 依据                                                                                                  |
| ----------- | --------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Cursor CLI  | `cursor-agent --force`            | [官方 CLI 更新说明](https://cursor.com/changelog/cli-feb-18-2026)                                     |
| Copilot CLI | `copilot --yolo`                  | [官方工具权限](https://docs.github.com/en/copilot/how-tos/copilot-cli/use-copilot-cli/allowing-tools) |
| Gemini CLI  | `gemini --yolo`                   | [官方参数配置](https://geminicli.com/docs/reference/configuration/)                                   |
| Qwen Code   | `qwen --yolo`                     | [官方配置参考](https://qwenlm.github.io/qwen-code-docs/en/users/configuration/settings/)              |
| Kilo CLI    | `kilo --auto`                     | [官方命令参考，TUI 与 run 参数](https://kilo.ai/docs/code-with-ai/platforms/cli-reference)            |
| Kiro CLI    | `kiro-cli chat --trust-all-tools` | [官方命令参考](https://kiro.dev/docs/cli/reference/cli-commands/)                                     |
| Kimi CLI    | `kimi --yolo`                     | [维护者交互指南](https://github.com/MoonshotAI/kimi-cli/blob/main/docs/en/guides/interaction.md)      |
| Cline CLI   | `cline --auto-approve true`       | [官方 CLI 概览](https://docs.cline.bot/usage/cli-overview)                                            |

Amp 与 Pi 原生工具调用默认不逐次审批，保留其普通入口（[Amp](https://ampcode.com/docs/tools)、[Pi](https://raw.githubusercontent.com/badlogic/pi-mono/main/packages/coding-agent/docs/usage.md)）。只有 IDE 入口及命令身份不明确的宿主保留原入口，不虚构 `--yolo`；旧 Qoder/Grok 实现仍需按既有兼容性说明核实安装版本。宿主或管理员的权限限制继续由宿主执行，这些参数不承诺越过其硬限制。
