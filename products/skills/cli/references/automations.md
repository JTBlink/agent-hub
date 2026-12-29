# 创建与维护定时任务

适用：通过 AgentHub CLI 创建、编辑、调度或排查本机或远端定时任务。先执行当前 CLI 的 `automations --help` 和目标子命令 `--help`，以实际安装版本为准；下文的 `$SM` 仍须替换为主文解析出的 CLI 路径。

操作远端任务时，先按[远端 CLI](remote-development.md#远端-cli)选机。在下文每条命令的 `automations` 前插入 `remote --source "$SOURCE" "$MACHINE_ID"`，保留已有的 `--json` 等选项，在同一台机器上查重、修改和回读。任务的同步范围与本次命令的执行机器分别选择。远端不会继承本机的隔离环境变量。

只查看计划和状态时使用 `"$SM" --json automations list --summary`，返回 tasks 和 issues，不传输任务脚本、提示词或命令。对目标机的同一任务执行 `pause <id> --revision <revision>`、`resume <id> --revision <revision>` 或 `run <id> --revision <revision>`。旧 CLI 不支持这些参数时先更新。变更后重新读取摘要；运行请求只确认已受理，最终结果从 runs 和 logs 核对，断线后不自动重发。

需要做隔离的创建、导入或升级验证时，给 CLI 设置一个新的绝对
`AGENT_HUB_AUTOMATION_HOME`；`--skills-root` 只隔离 Skill 库，不能用来隔离
自动化数据。验证完成后保留现场供复核，避免把测试任务写入真实任务库。

巡检、异常恢复与自进化任务另读[自动化巡检与迭代](automation-maintenance.md)；通用创建、编辑与状态契约仍以本文为准。

## 创建流程

1. 明确任务目标、执行范围、工作目录、日程、时区及是否启用。先 `automations list --json` 按名称、工作目录和用途查重；用户要修改现有任务时使用原 ID，不另建同名任务。返回内容可能包含全部脚本，解析后只展示必要摘要。
2. 优先从 `automations templates --json` 的合适模板提取 `draft`；定制需求使用 `create --file`。市场模板只读，创建后维护独立本地实例。
3. 生成完整 `AutomationDraft`。Agent 任务按[提示词写法](#agent-prompt)检查本轮指令。新任务通常先设 `enabled: false`，验证后再恢复；用户明确要求启用循环运行时可按其授权启用。修改现有任务则保留原启停状态，除非用户要求改变。
4. 创建：`"$SM" automations create --file task.json --json`；或 `"$SM" automations create --template <template-id> --locale zh --json`。这会准备依赖并注册任务，不等于已经执行成功。保存 JSON 草稿在系统临时目录或明确的编辑目录；Git 备份仓库只存正式管理内容，不放入 `skill-edits/`、`local-sources/` 等编辑副本。
5. 使用返回的真实 ID 执行 `automations show <id> --json`，读回名称、版本、定义、实际目录、日程和启用状态；系统任务可进一步核对调度器是否注册。只在请求包含试运行时调用 `run`，再通过新的 runs/logs 和业务结果验证。未运行时明确说明“已配置，未验证实际执行”。

用 `create --template repository-audit` 创建的任务保留包内完整的 `prompts/prompt.md`。即使选择了中文，执行说明也可能是英文。核对实例时检查只在本地提交、全局规则与 Issue 只读等约束。已有实例不会随模板更新而改写。

<a id="agent-prompt"></a>

### 提示词写法

首句写清动作和对象。简单任务一句即可。多步任务按执行顺序分行，用动词开头。优先引用用户指定的业务 Skill，只补充本次特有的范围、限制和交付结果。

调度和参数放在配置里，背景说明放在 `TASK.md`。保存前对照运行时传入的上下文，删掉重复说明、工具教程和无关步骤。保留必要的写入边界、去重依据、失败处理和回调条件。只改日程时保留原提示词。

以下示例假设项目提供 `$feedback-triage`，运行时传入查询窗口和回调命令。

> 用 `$feedback-triage` 将指定窗口内的反馈登记到当前项目。
>
> 1. 按来源 ID 查重。跳过已登记的反馈，同类问题补充原单，新问题建单。
> 2. 读回工单，汇总链接和未处理项。
> 3. 仅回调一次。全部核验通过用 `complete`，否则用 `incomplete`。

### 创建草稿契约

`create --file` 接受 `AutomationDraft`。`name`、`provider`、`content`、`schedule` 和 `enabled` 必须存在；`package_options`、`description`、`workdir` 和 `files` 可省略或使用空值；`description` 用一句话说明任务实现的功能，最多 1000 字节，显示在桌面任务列表中。`script_dir` 属于已创建实例的内部字段，创建草稿不要填写，CLI 会分配独立任务包目录；已有项目路径写在 `workdir`。

- `name` 会去掉首尾空格，必须为 1–200 字节且不能含控制字符；`content` 必须为 1–65536 字节、非空且不含 NUL。它是命令或 Agent 提示词，不代表 `TASK.md`。
- `workdir` 为空表示命令任务在任务包目录运行；非空时必须能解析为现有绝对目录。`~` 和 `~/...` 由 CLI 解析后保存为绝对路径。任务包的 `script_dir` 与项目 `workdir` 始终分开。
- `provider: system` 支持 `manual`、`interval`、`hourly`、`daily` 和 `daily_times`；`custom.expression` 只给 Hermes 使用。`provider: hermes` 必须是循环日程，不能使用 `manual` 或 `daily_times`。
- `interval.minutes` 范围为 1–525600；`hourly.minute` 为 0–59；`daily.hour` 为 0–23、`daily.minute` 为 0–59。`custom.expression` 不能为空、最多 200 字节且不能含 NUL 或换行；它交给 Hermes 解释，不是跨平台 cron 保证。
- `files` 中每个文件必须是非空 UTF-8、相对安全路径、扩展名为 `.py`、`.sh`、`.ps1`、`.json` 或 `.md`，不能重复或含 NUL；最多 64 个文件，命令与文件正文合计最多 1 MiB，单文件正文通常最多 64 KiB。`config/prompt-variants.json` 可使用更大的单文件预算，但仍受总大小和提示词变体自身限制。
- 可移植导入包进一步只允许 `scripts/`、`config/`、`prompts/`、`references/` 下的文件，或根目录的 `TASK.md`、`README.md`、`prompt.md`；不能把 `config/task.json`、`config/catalog.json` 或隐藏/私有 `.local` 文件列入 `files`。声明的文件必须真实存在，导入只读取这些文件，不执行 setup hook 或任务正文。
- 依赖最多 16 项；`command` 名称最多 100 字节且只允许 ASCII 字母、数字、`-_.`；Python 依赖必须是精确的 `name==version`，单个列表最多 64 个、每项最多 160 字节，且整个任务只能声明一个 Python 环境。命令依赖只检查已有工具，Python 依赖安装在任务私有环境。

保存会校验并准备依赖、写任务包和调度注册，但不会执行任务正文。启用任务只是允许调度器在下次到期触发；需要验证时必须显式 `run`，再查新的 `runs/logs` 和业务结果。

最小系统任务草稿示例（POSIX 命令任务，不启动 Agent）：

```json
{
  "package_options": { "version": "1.0.0", "dependencies": [], "hermes": null },
  "name": "Periodic check",
  "provider": "system",
  "content": "sh './scripts/run.sh'",
  "workdir": null,
  "schedule": { "kind": "interval", "minutes": 10 },
  "enabled": false,
  "files": [
    {
      "path": "TASK.md",
      "content": "# Periodic check\nPrint a local health-check marker.\n"
    },
    {
      "path": "scripts/run.sh",
      "content": "#!/bin/sh\nset -eu\nprintf '%s\\n' 'health-check-ok'\n"
    }
  ]
}
```

这是命令任务示例。Windows 使用平台匹配模板及 PowerShell 入口。Agent 任务优先沿模板携带薄适配器、共享执行器配置和运行提示词；不要把 Agent 提示词直接当作 Shell 执行。Agent 任务设置用户选择的已有项目工作目录；`workdir: null` 对命令任务表示默认任务包目录，不代替 Agent 的项目选择。

当前日程形状（本地时间由对应宿主调度器解释，跨时区需求须核对实际支持）：

| 需求             | `schedule`                                              |
| ---------------- | ------------------------------------------------------- |
| 仅手动           | `{"kind":"manual"}`                                     |
| 每 10 分钟       | `{"kind":"interval","minutes":10}`                      |
| 每小时第 30 分钟 | `{"kind":"hourly","minute":30}`                         |
| 每天 07:00       | `{"kind":"daily","hour":7,"minute":0,"weekdays":false}` |
| 工作日 09:00     | `{"kind":"daily","hour":9,"minute":0,"weekdays":true}`  |

系统任务每天多个时间用 `{"kind":"daily_times","times":[{"hour":6,"minute":0},{"hour":11,"minute":15}],"weekdays":false}`。工作日将 `weekdays` 改为 `true`。时间使用本机时区，时分范围同 `daily`，允许 2–48 个不同时间，保存时按先后排序。仅一个时间沿用 `daily`。升级旧任务前用配套 CLI 对任务包运行 `automations import --preview --path <path>`，确认桌面端和 CLI 均支持新格式。旧版本不识别 `daily_times` 时保持原日程。每轮共用同一份脚本与状态，按时段去重时需在任务中标识场次。

`custom.expression` 由原生 Hermes 场景使用，不把它当作任意平台通用 cron；需要时从匹配模板与当前校验确认。

系统任务的入口通常由 CLI 规范化为 `sh './scripts/run.sh'`（Windows 为 `& './scripts/run.ps1'`）。自定义 Python/Agent 任务应保留薄入口，把业务实现和配置放进声明文件；不要让 `content` 与 Shell/PowerShell 入口重复执行同一段逻辑。

## 编辑、版本与目录

读取 `show` 的 `definition`，只改授权字段，保留其余脚本、依赖、绑定、日程和启用状态；将 **仅 definition** 写到草稿，再执行 `edit <id> --file task.json --revision <revision> --json`。修订冲突先重读并比较两份草稿，不能只换成最新修订号强行覆盖。编辑后再次读回。

任务相关的三个版本字段含义不同，不能互换：

| 字段                      | 所在位置                                                                                                     | 规则与用途                                                                                                                                                                                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package_options.version` | `create/edit` 的草稿；保存到任务包清单顶层 `version`                                                         | 可选 SemVer 字符串，当前最多 128 字节、首尾不能有空格；必须是 `MAJOR.MINOR.PATCH`，可带合法的预发布（如 `2.0.0-rc.1`）或构建元数据（如 `2.0.0+build.1`）。`1.0`、`v1.0.0`、`latest` 和带尾随空格都会被拒绝。它描述脚本、提示词、配置等任务内容的发布版本，不表示 CLI 版本、来源 commit 或内容指纹。       |
| `revision`                | `show/list` 返回的本机任务字段                                                                               | `u64` 乐观并发令牌，从 `1` 开始。一次成功的 CLI 保存通常递增 `1`；迁移也会递增。若运行时发现包文件被直接改动，CLI 会用内容指纹派生新的不透明数值，不能假设是上一值加一。始终原样传回最近一次读取的值，不手工递增、截断或猜测；省略 `--revision` 只是 CLI 读取当前值的兼容行为，自动化编辑仍必须显式传入。 |
| `schema_version`          | 可移植任务包 `config/task.json`、单文件导出、Git 备份；`.local/state/task-state.json` 另有自己的状态格式字段 | 任务包清单、导出和备份当前都必须为整数 `1`；它描述数据布局，不随文案、脚本、提示词或发布版本变化。业务状态文件的 `schema_version` 只约束本地状态格式，不能拿来当任务包版本。遇到更高版本应停止并更新匹配的 AgentHub 应用/CLI，不要降级覆盖。                                                              |

草稿和可移植包的字段位置不同：`create/edit` 可以使用 `draft.package_options`；`import/export` 及 Git 任务包使用顶层 `version`、`dependencies`、`hermes`，`draft` 内不得重复 `package_options`。保存时 CLI 会把前者规范化到任务包清单。版本缺失仍可读取旧包，显示为“未声明版本”，不要把 `revision`、Git commit 或文件时间推测成版本。

版本变化本身不会改日程、启停状态、调度注册、运行历史或自动触发执行；需要发布新版本时显式修改 `version`，再按正常编辑流程验证。只改日程、项目绑定或脚本内容时，是否提升发布版本由任务作者决定，但必须接受 `revision` 变化。创建、导入、复制和 `restore --apply` 都生成新的本机实例，默认暂停并从 `revision: 1` 开始；保留包版本不会复制源任务的历史、业务状态或运行环境。`export` 不包含项目路径、凭据和运行历史，但保留任务包版本；`migrate` 保留任务 ID、日程和包版本，只提升本机配置修订并重建目录/运行环境。

### 名称、标题与目录

显示名称、`runner.title`、任务 ID 与包目录是不同字段。改显示名称时同步
`runner.title` 并读回已核验归属的既有 Tab，不重新创建任务或重启业务 Agent。
目录名不决定任务类型或授权，不能用 `mr`、`issue` 等目录名推断运行范围。

包目录改名先查看当前 CLI 帮助和能力；`edit` 拒绝修改 `script_dir`。
`migrate <id>` 对已有 ASCII 包目录保持原路径，仅规范化旧布局或非 ASCII 目录；
需要改名时用 `migrate <id> --directory <name>`，名称须已规范化，目标已存在
即拒绝。迁移会撤销并重建调度与私有环境，任务正在运行时拒绝，应在两次运行
之间执行，完成后读回 ID、目录、日程与启用状态。不要手动 `mv`、改回执/调度器、
创建同名副本或删除重建来绕过限制；已安装 CLI 不支持 `--directory` 时明确
报告尚未改名，保留原 ID、历史及运行状态。

### 任务包升级规则

下面是发布约定，CLI 目前只强制 SemVer 格式，不会替作者判断改动属于哪一级：

| 变更                                                                   | 推荐版本   | 示例                             |
| ---------------------------------------------------------------------- | ---------- | -------------------------------- |
| 修复脚本缺陷、兼容性问题、文档或默认值的小调整，输入和状态协议保持兼容 | `PATCH`    | `1.4.2 → 1.4.3`                  |
| 增加兼容的命令、提示词方案、配置项或可选能力                           | `MINOR`    | `1.4.3 → 1.5.0`                  |
| 改变输入/输出协议、状态含义、依赖要求、调度语义，或需要人工迁移        | `MAJOR`    | `1.5.0 → 2.0.0`                  |
| 尚未承诺稳定的候选内容                                                 | 预发布后缀 | `2.0.0-rc.1`，稳定后发布 `2.0.0` |

构建元数据（如 `+build.7`）只用于标识构建，不承担升级排序。版本号不能编码“短上下文”“每轮两个 MR”等运行策略；策略写进 `TASK.md`、配置或 references。每次发布升级都要把完整 `files`、依赖和配置一起更新，不能只替换入口脚本而留下旧模块。

升级现有本机实例时：

1. `show <id> --json` 读取当前 `definition`、`revision`、版本、日程、项目绑定和启停状态。
2. 以该 definition 为基线合并新包内容；只在确认没有并发改动后，用同一个 `revision` 执行 `edit`。不要新建同名任务来绕过冲突，也不要手改 `.local/receipt.json`、`tasks.json` 或调度器文件。
3. 若改了依赖，保存会重建任务私有环境；失败时保留旧包和恢复信息，修复后重试。版本升级不会自动启用、暂停、触发运行或改变日程。
4. 保存后再次 `show`，确认 ID 未变、版本和完整文件已更新、`revision` 已变化、日程/工作目录/启停状态符合预期；需要运行验证时单独执行 `run`，不能把保存成功当作业务成功。

从 Git/备份发布新实例时先 `import --preview`，检查 `schema_version`、`shell`、顶层版本、依赖和声明文件，再 `import`；导入总是新 ID、默认暂停、`revision: 1`。覆盖已有实例必须走明确的编辑流程，不能把导入当作升级。旧任务布局用 `migrate`，它保留原 ID、日程、历史和包版本，提升本机修订并重建目录；迁移失败应恢复旧注册，不能通过删除旧记录或清零状态“修复”。

每个任务拥有自己的目录：`TASK.md`、`config/`、`scripts/`、`prompts/`、可选 `references/`。便于团队交付的定义和脚本列入 `files`；本机绑定、环境、状态、锁和运行日志归入 `.local/`，不声明为任务文件，不导出或同步。只通过 CLI 编辑/创建实例，不直接写 launchd、systemd、计划任务或 Hermes 调度数据。

### 保存前的任务包预算

限制按 UTF-8 **字节**计算，不是字符数：普通单文件最多 65536 字节，最多
64 个声明文件，任务内容总预算 1048576 字节。`config/prompt-variants.json`
允许超过普通单文件预算，但仍计入总预算；未选中方案正文也会占用预算。
CLI 对已识别的薄 Shell 入口不重复计算入口正文；不确定时可将
`len(content.encode('utf-8')) + sum(len(f['content'].encode('utf-8')) for f in files)`
作为保守预检，最终以匹配 CLI 校验为准。文件路径长度不计入这一正文总量。

保存前核对字节量并给后续修复留余量。超限时先消除重复业务规范、引用现有
Skill，或按已支持的公共库协议提取真正共享代码；保留完整 `files`、行为、
独有回归与必要文档。可精简冗余说明，不以删测试、隐藏文件、不声明实际依赖
或绕过 CLI 保存来凑预算。压缩或拆分后重新跑受影响验证再保存。

使用本 Skill 的只读预检脚本（`<skill-dir>` 为本次读取的 Skill 实际目录）：

```bash
python3 <skill-dir>/scripts/check_task_files.py <draft.json>
python3 <skill-dir>/scripts/check_task_files.py <task-package-directory>
```

前者检查待保存的 `AutomationDraft`，后者按 `config/task.json` 的声明读取磁盘
文件，不递归扫描。脚本检查路径、扩展名、重复项、非空 UTF-8、NUL、文件数
和字节预算；列出具体失败文件及数值，达到单文件或总预算 90% 时提示余量。
总量包含入口正文，属于保守估计；脚本不替代 CLI 的完整 schema、提示词方案
和依赖校验，最终仍通过实际版本的 CLI 保存并读回。

创建／编辑前检查完整最终草稿；保存后检查实际包，并通过 `show <id>` 和
`list --query <name> --json` 确认可读取且没有该任务的来源错误。不能只看进程
退出码：部分来源失败时列表仍可能成功返回，其 `issues` 字段也必须检查。
任务脚本会生成或修改声明文件时，也应在该写入流程完成后复查，避免运行后
才突破读取限制。接近上限时优先按职责拆分模块并验证导入、入口和回归行为，
不靠挤掉换行把文件卡在上限内。拆分同时核对 64 文件和总预算。

遇到 `Task files require unique ... up to 64 KiB each`，先对报错任务目录预检，
检查清单中的实际文件，不只看清单 JSON 的大小。当前已通过时明确报告
“当前未复现”，不要仅凭接近上限认定历史根因。读取失败时不删除重建任务、
手改回执或静默省略声明文件；保留 ID、调度、状态和现场，先明确失败文件及
修复范围，再沿 CLI 支持的编辑／恢复流程处理。

## 多组提示词

“两个可切换方案”和“两个顺序阶段”含义不同，按用户意图实现；存在实际歧义时先确定执行关系。当前方案格式如下：

```json
{
  "version": 1,
  "active_id": "review",
  "variants": [
    { "id": "review", "name": "仅审查", "behavior": "review_only" },
    {
      "id": "review_then_repair",
      "name": "审查后自动修复",
      "behavior": "review_then_repair",
      "content": "先调用指定的评审 Skill；确认问题并留证后，再调用其修复功能。"
    }
  ]
}
```

自定义变量使用 `{ "name": "limit", "value": "10", "description": "最多处理的项目数" }`；`description` 可选，允许编辑，最多2000字节且不能含NUL。名称、值和描述随方案保存、切换、复制、导出与备份；描述只作配置说明，不参与插值或执行。旧的name/value变量继续兼容；CLI `variables set` 修改值应保留已有描述、其他变量元数据与顺序。

变量可配置可选的 `options` 字符串数组，例如 `{ "name": "scope", "value": "own", "options": ["own", "all"] }`。桌面端提供候选值下拉单选和自由输入，候选项不能含 NUL，不限制当前值必须属于候选列表。候选配置随方案保存、切换、复制、导出与备份；CLI 更新值保留候选配置，运行时仍只读取 `value`。未配置 `options` 时，界面可将描述中以分号或换行分隔的 `own: …；all: …` 等明确枚举作为候选；显式 `options: []` 关闭候选。

保存为 `config/prompt-variants.json`。只允许一个选中 ID；选中正文只保存在 `prompts/prompt.md`，选中项不能重复包含 `content`，未选中项必须包含正文。清单 `version` 当前只能是 `1` 或 `2`，支持 1–12 项；ID 只能由 ASCII 字母、数字、`_`、`-` 组成且最多 64 字节，名称为 1–200 字节且不能含控制字符，`behavior`（如有）最多 120 字节且不能含控制字符，未选中正文最多 64 KiB。Hermes 还须保持 definition.content 与选中正文一致。

切换时将旧选中正文放回其未选中项，将新选中正文写入运行提示词，删除该项 `content` 并修改 active_id，一次性保存完整草稿。各方案沿用[提示词写法](#agent-prompt)。

如果任务脚本硬编码“只审查、禁止修复”等上下文，必须一起适配所选方案，否则新增提示词不会改变实际执行模式。新增方案本身不授权扩大执行范围或发送额外通知。

方案名称应描述用户选择的范围或动作，例如“定时任务巡检”“指定任务巡检”
“合并请求任务巡检”；避免仅写“自动路由”。“指定任务巡检”表示先明确目标，
再根据目标定义选择适用流程，不等同于自动遍历全部任务或自动切换选中方案。
每组方案明确目标选择方式、授权、成功条件与状态分区；全量巡检范围须由用户
授权，不能因新增通用方案就默认为全部任务。新增方案默认保留当前选中项；
用户要求改默认时才切换。切换不触发执行、不转移旧批次、清零次数或重放未决
写入；活跃会话沿原上下文收回，下一轮使用新方案时再次核实目标与执行范围。
如果正文要求脚本读取配置或变量，核实真实适配器确实消费它们；文案不能替代
未实现的路由、变量注入或热切换能力。

## 循环、去重与结果记录

- 循环由已注册的调度器驱动；不要启动一个永久 `while/sleep` Agent 来代替定时任务。每轮有明确批量上限；代码审查建议默认每轮 1 个请求，可按任务需求调整。
- 对外部对象用平台、主机、仓库、编号组成稳定键，记录已处理来源 SHA、目标 SHA、有效输入/评论指纹和真实结果。无更新跳过；来源提交、目标基线或有效输入变化才重新处理。已处理的 rejected/pending 不因定时器再次触发而无限重试。
- 排除任务自身的结构化评论、系统消息及已识别机器人进度，避免回写触发自身循环。修复提交产生的新 SHA 应触发下一轮独立重审。
- `.local/state/task-state.json` 的 `extensions.<business>` 保存请求、批次、尝试与人工接管状态；使用共享 TaskState 的锁和原子更新，只改自己的扩展，保留旧历史和其他扩展。操作前记录尝试，完成后按准确版本和 run_id 回调实际结果；计数随真实尝试递增，不随新 SHA、新 Agent、版本升级、提示词切换或重跑清零。
- 控制器退出码 0、Agent 空闲和平台评论成功分别记录，不单独等同业务通过。远端写入结果不明先读回，不盲目重复执行。

## Agent 标题与布局归属

共享执行器在 Herdr Core 的 `agent-hub` 会话中创建自动化终端。手动工作空间沿用原会话。旧任务的检查点可能仍指向 `default`，跟进时先用 `agents launch status --state-directory <状态目录>` 核对 `session`、`core_id` 和终端身份。按检查点在左侧切换到对应会话，再[核对会话与终端标签](session-recovery.md#核对会话与终端标签)。不同会话可能使用相同终端编号。任务配置的 `runner.session` 用于旧版 Herdr TUI。

等待回合完成时，若查询终端或读取输出的 CLI 进程异常退出或超时，支持查询重试的执行器会在原等待期限内对本次查询最多重试两次。每次重试先核对 Core 和原终端，重读输出还需确认回合未变。重试只查询状态或输出，不会重发指令。旧版执行器可能直接退出。若控制器已退出，用 `automations logs <任务ID> --run <运行ID>` 核对原运行日志，再检查业务回执，确认是否需要恢复。

所有会启动 Agent 的自动化，Tab 标题统一为 **`[auto] <自动化任务名称>`**。名称取本次 `automations show` 的 `definition.name`，保留用户命名；例如 `[auto] MR 代码审查`、`[auto] Agent 监督`。命令型任务不为了标题增加 Agent 或 Tab。标题超过当前 `runner.title` 长度限制时，只截断显示标题并保留前缀；任务原名和身份不变。

- 通用入口使用 `config/agent.json` 的 `runner.title`。共享 `agents launch execute` 会将它用于创建 Herdr Tab；任务适配器和自定义业务池都读取同一字段，不各自硬编码 `MR agents`、`auto-supervisor` 等别名，不复制启动/布局执行器。
- 创建、复制或重命名任务时，以原 `definition` 为基线，通过带 `revision` 的 `automations edit` 同步任务名与 `runner.title`。配置变化不会自动重命名所有在用 Tab：读取任务检查点/原生状态确认真实 session、workspace、tab ID 和归属后，仅重命名本任务的既有 Tab，读回标题；保留 Agent、面板及执行历史。
- 自动化之间只保留一个业务编排所有者。通用监督应根据真实执行检查点及活跃 Agent 身份识别其他任务拥有的面板，交由其原恢复入口处理或从通用采集排除；不在原批次之外直接下发另一套业务监控/修复指令。用户手工 Agent 沿其实际授权监督。
- 配置任务专用 `launch.arguments` 前，先读回共享 `agents launch resolve <agent>`：显式参数会覆盖共享 profile 参数，不能为了指定模型而丢失原已授权的执行模式。仅保留本任务实际授权的启动选项；不改用户全局设置。首次启动和恢复同一上下文使用相同参数约定，启动后核对真实模式、上下文和提示词活动，不能把可见 `working` 当成已经执行业务。
- 长期父会话应留存原生上下文标识。终端确已关闭时，只有在原执行与未决写入收齐、租约及修复状态明确、同一上下文无活动实例后，才通过共享启动入口在原归属容器恢复该上下文；保留业务键、累计次数和旧检查点。恢复请求、面板创建与启动先留回执；结果不明时只读收回，不再次启动。缺上下文标识不猜测或偷偷替换成新对话。
- 标题只用于展示，不能按同名 Tab 推定归属。稳定 ID 和业务对象到父 Agent 的映射保存在本机任务状态中；同一业务对象续作复用原父 Agent。任务明确采用对象池时，默认集中于该任务已登记的唯一 Tab；容量、分屏、回收和独立评审策略在任务中定义。
- 面板标题展示业务对象、真实 worktree 租约、阶段及状态；无租约显示“未领取”或“已释放”，不把启动 cwd 当作业务 worktree。标题不代替业务回调、CI 或合入结果。
- 归属变化、创建或投递不确定时保留原检查点，不通过重复创建、关闭陌生 Tab 或重启 Agent 修正显示。只更新本任务持有的标题，不接管用户手工 Tab。

验收同时检查持久配置与当前界面：任务名称对应、`runner.title` 正确、既有 Tab 读回一致、没有新增重复 Tab/Agent，且日程、启用状态、业务状态与运行历史保持原值。

## Agent 会话与执行限制

这些是 Agent 定时任务的设计规范，不代表所有现有模板已经实现，保存前检查脚本与当前共享执行器的真实行为。

1. 默认同一任务最多一个活动 Agent；显式配置业务对象池时，每个稳定业务对象只保留一个父 Agent，任务另行声明总容量。上轮仍工作时核验其阶段、进度及恢复回执，不重复发起同一动作。优先使用共享执行器已有的执行锁和检查点；业务领取状态通过共享状态模块保存，不再复制生命周期或存储实现。
2. 复用 Herdr 容器 session 不等于复用 Agent 对话。普通独立轮次可启动新 Agent；长期跟进同一业务对象时复用父 Agent，必要独立角色另用全新执行上下文。只携带当前对象、短提示词和必要状态/协议文件路径；由共享模块管理已有面板归属及安全替换，不关闭共享 session 或其他任务的面板。
3. 审查后修复可以在同一 Agent 中完成；修复后由下一轮新 Agent 独立重审。作者自查不能冒充独立重审。先核对配置中是否存在 resume/history 参数；不能只凭“新面板”断言上下文隔离。
4. 建议按业务配置等待期限，例如 30 分钟。当前 Herdr 共享执行器等待期限为 30 分钟；这是停止等待，不是终止 Agent。超时、等待输入、启动结果不明或控制器异常退出时保留原会话和检查点，记录 `needs_attention`，不自动重发、审批或强杀。
5. 自动修复应设持久尝试上限，例如同一请求累计 2 轮；是可配置的任务策略，不是 CLI 的通用内建参数。按稳定请求身份计数，修复前成功领取额度；失败、缺回调、达到上限或状态不明时保存受阻原因及明确下一动作；已获全托管授权时按持久恢复窗口接续，真实权限、输入或外部条件缺失才交人工，不新增例行确认。用共享存储保存状态，业务回调只允许活动 run_id 和准确版本，拒绝重复开始/完成。
6. 人工恢复须显式授权并记录核对依据，保留原计数、历史和共享检查点。明确恢复的是任务级会话阻塞还是单个请求；不能通过删文件、换 ID、新建副本或清零计数恢复。

回调约束任务的正常控制流程，不是 Agent 权限隔离；不能宣称它能拦截 Agent 绕过回调执行任意命令。任务级逻辑放在任务包，共享 Agent 生命周期和状态持久化放在 AgentHub core，不把某项任务的修复次数写死到公共模块。普通命令任务不必增加 Agent 会话、提示词方案或没有用途的持久状态。

## 验证与交付

先对语法、配置、方案切换、状态持久化、无更新跳过、新版本触发、重复领取、次数上限和未完成互斥做隔离验证；不得用实测借口运行生产审查、推送代码或发送通知。文档示例核对当前 CLI/数据契约，不必为改说明新建实际计划。

已绑定项目的磁盘离线时，可以用 `automations pause <id>` 暂停 AgentHub 管理的系统任务并保留原项目路径。恢复调度前需重新挂载磁盘或绑定到可用目录。

通过 CLI 保存后读回真实 ID、版本、选中方案、批量上限、日程、启停状态；需要循环运行时核实原生调度注册。报告配置验证、实际运行和业务结果各自完成情况。暂停任务只有用户明确要求才启用；任务版本更新不自动改日程、触发运行或发布模板。

通知、MR 评论、提交/推送、合入、发布按任务已获授权分别定义，不能由“创建定时任务”推导出任意外部写入权限。无独立通知配置时，只能说明状态/日志可见，不能声称已通知人工。

## 现有 CLI 兼容约定

用户要求 Agent 创建、检查、调度或手动触发本地自动化时，使用此流程。先检查 `automations --help`。旧版 CLI 可能没有此功能，应升级配套应用和 CLI。通过原生命令管理任务，调度器文件和 Hermes 的 `jobs.json` 由应用维护。

```bash
"$SM" --json automations templates
"$SM" --json automations list
"$SM" --json automations show '<task-id>'
"$SM" --json automations copy '<task-id>' --name 'Review copy'
"$SM" --json automations run '<task-id>'
"$SM" --json automations logs '<task-id>'
```

市场模板是只读资源，通过 `templates` 或导入预览查看。使用 `create --template <template-id>` 或 `import --path <package>` 安装为独立的本地实例。编辑脚本、修改调度、暂停、恢复、运行和删除都使用创建命令或 `list` 返回的本地实例 ID。对本地实例的操作不会改写市场模板。

`list` 默认列出 AgentHub 创建的任务，与桌面界面一致。用户要求查看其他来源时，使用 `list --origin all`，只查外部任务时用 `--origin external`。用户也要求操作系统内置任务时，在 `--origin all` 查询中加上 `--show-system`。

运行用户所选任务前，先通过 `list` 找到准确 ID，再用 `show` 检查命令或提示词和工作目录。依据 `can_run` 和 `can_edit` 判断可执行操作，外部系统任务按只读处理。运行命令返回 `state=requested` 后，重新调用 `show`，区分这一次运行和旧结果。等待状态更新期间避免重复触发。暂停或已终止的 Hermes 任务，运行前需明确恢复或修复。

使用 `create --template <template-id>` 选择适用当前平台的内置模板，或用 `create --file task.json` 从定义创建任务。修改受管任务时，通过 `edit <id> --file task.json --revision <revision>` 避免覆盖较新的内容。新任务包放在 `~/.agent-hub/automations/<task-name>/`，名称冲突时加数字后缀，重命名保留原路径。项目 `workdir` 是独立的本地绑定，省略时在任务包内运行。已存在的自定义和 UUID 目录继续按旧版任务处理。新任务包独立于旧版 `tasks.json` 发现。本地注册、绑定、环境和日志保存在本机。

任务定义的 `sync_scope` 可选 `backup`（新建默认，只备份定义与脚本）、`local`（仅本机）和 `shared`（跨设备共享）。编辑时省略该字段会保留旧值；历史任务未设置该字段时维持共享。仅本机任务在下次同步时撤回当前备份，不清除 Git 历史。共享任务只允许指定设备编辑和执行。旧版多台设备已独立启用的同一计划需先暂停其他设备，再在保留的设备上保存一次。

未分配执行设备的旧同步任务会显示 `needs_assignment: true`、`can_edit: true` 和 `can_run: false`。用 `edit <id> --file <draft.json> --revision <revision>` 原地保存，保留 `enabled: false`。共享任务未指定目标时会分配给本机。保存后读回设备和日程，确认原设备没有重复计划，再根据授权恢复。已分配给其他设备的任务仍只读。

用 `automations list --json` 的 `execution_devices` 查找已同步、Shell 兼容的其他设备。共享任务默认本机执行。用户明确指定目标后，在 `sync_scope` 为 `shared` 的任务定义中传入 `"execution_device": {"id": "<设备完整 ID>"}`。名称和交接版本由 AgentHub 维护。只允许从当前执行设备交接，任务正在运行时需等待结束。保存后原机停止调度，目标机同步后默认暂停。核对目标机的 `can_edit`、项目路径和脚本后再按授权启用。目标机离线不会触发自动接管。导入或恢复生成新的独立任务，不用于交接。

注册模板前需要调整配置时，从 `templates` 取出 `draft` 并写入 `task.json`，设置已经存在的绝对 `workdir` 和所需的 `schedule`，再调用 `create --file task.json`。已有任务通过 `show` 读取，将 `definition` 作为 `task.json` 编辑，把返回的 `revision` 传给 `edit`。草稿只使用 `definition` 部分。`pause`、`resume` 和 `remove` 使用同一准确任务 ID。用 `runs` 和 `logs --run` 检查指定运行。

`copy <id> --name <name>` 创建独立且暂停的任务，保留源任务声明的脚本、提示词、配置、调度和运行要求。用 `show` 和 `edit --file ... --revision ...` 修改副本。原任务和运行环境不变，历史与业务状态留在原实例。外部项目绑定会保留，原先绑定源任务包的工作目录默认改绑到新包。只读的共享任务包也可复制，待关联项目的任务须先完成关联，副本默认仅本机、暂停且不继承执行设备。桌面应用的复制操作会先打开完整编辑器，再创建独立任务。

新系统任务执行 `sh './scripts/run.sh'`，Windows 上执行 `& './scripts/run.ps1'`。模板以 `TASK.md` 为说明入口，使用 `config/task.json` 保存清单，JSON 配置放在 `config/`，可执行文件放在 `scripts/`，补充说明可放在 `references/`。Agent 提示词入口固定为 `prompts/prompt.md`。内置目录将业务脚本和薄适配器生成到每个独立任务包中。Agent 生命周期和状态存储由 AgentHub core 统一维护，配套 CLI 按内容版本发布共享模块。新任务可直接由该 CLI 运行。可修改已声明的文件，也可使用编辑器。保存成功会增加数字修订号，外部直接改文件会生成基于内容的修订值。更新前重新读取。私有状态和运行记录在 `.local/`，Python 依赖使用独立环境。执行 `migrate` 前，旧版目录布局仍受支持。

用 `automations audit --path <repository-or-task-directory>` 检查源任务包，或用 `automations audit` 检查本机全部非系统来源。审计只读，报告重复打包的运行时或状态存储实现。非零退出码需要查看具体发现。原生 Hermes 和供应商服务沿用各自的执行方式。

受管 Agent 通过 `agents launch execute` 执行，从标准输入接收明确的 JSON 请求。`config_file`、`prompt_file`、`state_directory`、`identity_directory` 和 `workdir` 使用绝对路径，`prompt_context` 为可选字段。任务适配器使用其脚本目录作为稳定身份，以保留既有检查点。省略 `launch.scheme_id` 时跟随当时所选 Agent 的默认方案，填写方案 ID 时使用固定方案。固定方案已删除时，执行器会在启动终端前报错。自定义 Codex 可执行文件接收方案参数和任务参数。提示词由所选后端投递。可执行文件名为 `codex` 或 `codex.exe` 时，启动器还会应用该后端的自动启动保护。

需要在受管验收后明确收尾某个归属清楚的 worktree 时，应从检出目录之外运行任务。将 `AGENT_HUB_WORKTREE_ACCEPTANCE_FILE` 指向该任务的本地私有 JSON 文件，也可在受管请求中直接设置 `worktree_acceptance`。CLI 在启动新执行时读取本地文件，其中可填写 `worktree_path`、`project_id` 和 `argv`。直接构造请求时，`workdir` 使用同一检出的绝对路径，`worktree_acceptance` 只填写 `project_id` 和 `argv`。

```json
{
  "worktree_path": "/workspace/example-worktrees/work-issue-42",
  "project_id": "registered-project-id",
  "argv": ["sh", "scripts/verify-issue-42.sh"]
}
```

该检出由任务创建者负责。新的 Herdr Core 回合完成后，执行器在检出的已提交版本上运行验收命令。验收退出码为零时，执行器可将本地 `main` 快进到验收通过的提交，并移除干净、空闲的检出。来源分支仍可使用。验收、快进或清理受阻时，任务报告原因并保留检出。任务文件、运行状态和调度器的工作目录放在检出之外。此选项适用于新执行。已有会话的结果收取和恢复可继续使用原请求查看，无需加上此选项。

使用 `agents launch status --state-directory <path>` 只读查看状态。`agents launch runtime state-store` 返回共享 Python 存储模块的路径。遇到旧 CLI 时升级配套应用和 CLI，保留原状态，并沿原执行核实结果。只有显式更新任务才会替换旧版完整脚本，更新时保留 ID、调度、本地绑定和业务记录。

创建、导入和显式恢复任务时会一并准备依赖和调度，无需另行调用 `install` 或 `uninstall`。通过 `pause` 和 `resume` 控制调度。`remove` 取消调度并释放任务拥有的运行资源，默认保留文件。使用 `--delete-local-data` 时，经引用检查后还可移除任务持有的任务包。项目、外部工具和共享资源受保护。导入和恢复会创建暂停的新任务，原实例保持原样，任务正文等实例运行时才会执行。旧版未安装的任务保持暂停，保存或运行时自动准备环境。

```bash
"$SM" --json automations backups
"$SM" --json automations restore '<backup-id>'
```

`restore` 只预览处于暂停状态的副本。传入 `--apply` 后才创建新的本地暂停任务并准备运行环境。Git 同步保留现有任务的启用状态和调度。桌面用户可通过**新建自动化 → 使用模板 → Git 备份**查看相同定义。

<a id="independent-automation-packages"></a>

### 独立自动化任务包

新建自动化使用独立任务包，根目录包含 `TASK.md`，提示词位于 `prompts/prompt.md`，JSON 位于 `config/`（包含 `task.json` 和可选的 `agent.json`），可执行脚本位于 `scripts/`，可选补充资料位于 `references/`，私有状态位于 `.local/`。导入使用当前目录布局，导入前先移除旧式根清单和 Agent 设置。先用 `automations import --path <json-or-directory> --preview` 预检。正式导入会创建新的暂停实例并准备运行环境。`export <id> --file <new-file>` 和 `migrate <legacy-id>` 复用桌面应用的核心逻辑。通过暂停和恢复控制调度，使用 `remove --delete-local-data` 移除本地数据。迁移保留原 ID 和调度。只通过当前任务的环境和调度注册修复当前实例。

<a id="disk-cleanup-starter"></a>

## 磁盘清理模板

`disk-cleanup` 模板默认每日 03:00 运行，使用多文件 Python 任务包。以 `cleanup-config.json` 为配置依据，分发时在 `files` 中声明并保留全部模块、配置和说明文件。默认保留最近 7 天的下载、Agent 缓存和日志、浏览器缓存，工作区日志保留 30 天。Chrome 和 Edge 退出后才可清理浏览器缓存。默认启用 uv 原生离线清理和 Homebrew 清理，Homebrew 不自动更新或强制执行。

显式配置项目路径。`agent_hub_projects` 复用受信任项目已有的辅助工具，按目标、构建配置和特性组合保留最新构建。`rust_targets` 只清理过期的增量缓存，保留依赖和二进制文件。扫描范围限显式配置的项目，编译器正在运行时跳过构建清理。

先执行 `python3 ./scripts/disk-cleanup.py --dry-run`。预览只报告，不删除或通知。uv 没有无副作用的预览，因此预览时跳过 uv。CLI 支持 `--config`、`--workspace-only`、`--no-tools`、`--agent-cache-days`、`--download-cache-days`、`--rust-target`、`--agent-hub-project`、`--notify` 和 `--skip-notify`。浏览器、uv、Homebrew 和更新程序分别有对应的 `--skip-*` 开关。实际运行默认请求桌面通知，通知失败不影响清理结果。日志和逐项摘要使用中文，外部工具可能输出英文。分别报告删除的文件数量和实际测量的可用空间变化。

保留会话、数据库、设置、凭据、技能、下载文件、已安装的运行时和固定版本的 Playwright。清理 macOS 更新缓存需满足以下条件：应用包 ID 匹配，已安装版本不早于缓存包版本，缓存已过期。保留待处理、新版和状态不明的更新。路径限用户主目录内，保留符号链接、目录联接和锁文件。常规缓存保留硬链接。显式指定的 Rust 增量缓存根目录允许移除已过期的硬链接，其他位置保留。实际回收空间与文件大小分别统计。支持自定义 Agent 主目录。升级现有任务时，将完整任务包加入 `files`，保留自定义配置，并使用当前修订号编辑。

### 关闭任务面板后的恢复

Agent 任务被手动关闭 Tab 不等于业务取消。持续跟进任务先核实原 Worker、Agent、送达回执及业务租约，再使用 `agents launch recover`；不要在任务包复制启动器或模型切换器。

该命令从 stdin 读取共享 ExecutionRequest，提供绝对配置/提示词/状态/身份/项目路径，以及 `continuation_prompt`、唯一 `continuation_id`。调用方已在所属布局准备空闲面板时可传 `recovery_pane`，否则共享执行器为已核实关闭的任务创建面板。恢复提示须包含准确对象、当前版本、原批次及未决事项，不重播不确定写入。

原 Agent 存活则复用；面板被其他程序占用、送达未决或恢复已请求但未核实均不重复创建。只读 `reconcile` 不发起恢复，`continue` 不创建替代 Agent。读回新检查点的 `recovery.id/status/previous_checkpoint` 与真实 Agent 身份；submitted 仅证明送达，业务验收仍归任务。
