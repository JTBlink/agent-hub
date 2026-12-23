# 桌面快捷指令

使用技能入口定位的 CLI，先查看 `shortcuts --help`。

<a id="shortcut-prompt"></a>

## 提示词写法

新建、改写或批量配置快捷指令时，用一句短指令写清动作和对象。必要时再补充范围和限制。要求反馈时，用常用动词说清要返回哪些结果。

已有规则或 Skill 直接引用。保存前删掉寒暄、无关背景和重复步骤，保留用户明确要求的约束。只改按钮或运行方式时，保留原提示词。

- **提交 push**　按仓库规范验证、提交并推送本次改动，禁止强推。告诉我提交号、推送结果和 CI 状态。
- **审查改动**　检查当前差异，只列出需要修复的问题和位置。

## 管理快捷指令

```bash
"$SM" --json shortcuts list
"$SM" --json shortcuts list --worktree . --scope project
"$SM" --json shortcuts list --worktree . --scope global
"$SM" --json shortcuts show build-check
"$SM" --json shortcuts add --id build-check --name "Build check" --command "npm run build"
"$SM" --json shortcuts add --id review --name "Review changes" --agent codex --prompt "Review the diff. List actionable issues with locations."
"$SM" --json shortcuts update review --prompt-file ./review-prompt.txt
"$SM" --json shortcuts update review --new-tab true
"$SM" --json shortcuts update review --fresh-context true
"$SM" --json shortcuts update review --dedicated-tab true
"$SM" --json shortcuts move review --before build-check
"$SM" --json shortcuts delete build-check
```

使用 ID 或唯一且完全匹配的名称。新建项目专用指令时使用项目页，或执行 `shortcuts add --worktree . --id project-check --name "Project check" --command "npm test"`。先核对目标检出，保存后用 `shortcuts config show --worktree .` 确认条目。按钮名称宜简短。`--command-file -` 和 `--prompt-file -` 可从标准输入读取多行内容。Agent 快捷指令可用 `--scheme` 固定启动方案，或用 `--default-scheme` 跟随该 Agent 的默认方案。`--visible false` 隐藏按钮并保留定义。

```bash
"$SM" --json shortcuts run review --project "<project>" --worktree "<checkout>"
"$SM" shortcuts run build-check --here
```

查看当前生效的指令时，给 `shortcuts list` 或 `shortcuts show` 指定 `--project <project>` 或 `--worktree <checkout>`。不指定位置时只看工具栏已保存的定义。

- `scope=project` 包括项目专用、限定当前项目和被工作树覆盖的指令。工具栏以文件夹角标标识项目指令，以叠层角标标识项目覆盖。被覆盖的指令标记 `overridden=true`，只显示一次。
- `scope=global` 是全局指令。项目和全局指令在底部同一行按配置顺序显示。宽度不足时，点「+N」查看其余指令。用 `list --scope project` 或 `list --scope global` 分组筛选。两组都可能包含 `visible=false` 的隐藏项。判断作用域请读 `scope`，原始 `project_id` 在覆盖全局指令时可能为空。

在支持工作树继承的版本中，全局指令先应用已登记项目主目录的配置，再应用当前工作树的配置。主目录只读取一次。子工作树的 `overrides` 只改指定字段，两个检出都有同 ID 的完整 `entries` 时采用当前工作树的定义。

- 用 `shortcuts show <ID> --project <项目> --worktree <路径>` 检查生效值。`inherited=true` 表示整条指令沿用主目录配置。`overridden=true` 表示应用了字段覆盖，两者可以同时为真。工作树本地覆盖部分字段后，`inherited` 变为 `false`，其他字段继续继承。旧版没有 `inherited` 字段时，分别检查主目录和工作树的实际配置。
- `shortcuts config show` 只显示目标检出自己的文件。若要改变所有工作树的默认值，明确指定主目录路径。只修改当前工作树时，用该检出的 `document` 和 `revision` 保存局部字段，避免把完整生效列表写入文件。主目录有变化时重新读取后再合并。移除当前覆盖即可恢复继承。

目标检出里有同名指令时，使用 ID。`add`、`update`、`move` 和 `delete` 指定 `--project <项目 ID 或名称>` 或 `--worktree <检出路径>` 时，只操作该检出 `.agent-hub/shortcuts.json` 的 `entries`。覆盖项用下方的配置命令管理。省略两个参数时只修改用户工具栏。项目文件可以随 Git 提交，提交前检查提示词和命令中没有凭据或个人路径。

旧版用户工具栏可能保留带 `project_id` 的定义。`update --global` 只用于解除旧绑定。迁移时先备份原定义和项目配置，核对 ID、覆盖和目标范围后再移除旧绑定条目，在目标项目中保留同 ID 的唯一有效定义。不要把同一 ID 同时写入两处。

<a id="configure-a-worktree"></a>

## 配置工作树

```bash
"$SM" --json shortcuts config show --worktree "<checkout>"
"$SM" --json shortcuts config apply --worktree "<checkout>" --file ./shortcut-draft.json --revision "<revision>"
"$SM" --json shortcuts show review --worktree "<checkout>"
```

配置命令默认使用当前已登记的检出，也可通过 `--project` 或 `--worktree` 显式选择。`show` 的返回值包含 `revision` 和 `document`。以 `document` 为基础编辑，保留无关条目，应用时传入同一次读取的修订号。应用会整体替换目标检出中的 `.agent-hub/shortcuts.json`，也可用 `--file -` 从标准输入读取 JSON。在同一份草稿中增改 `overrides` 和 `entries` 的条目。从草稿中移除一项覆盖即可恢复继承，移除一项项目专用条目即可删除对应指令。

```json
{
  "schema_version": 1,
  "overrides": {
    "review": { "prompt": "Flag breaking API changes." },
    "build-check": { "command": "cargo test", "new_tab": true }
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

只向当前 Agent 发送提示词时，在 `entries` 使用 `"action": "prompt"`，省略 `agent` 和启动选项。保存后用 `shortcuts show <id> --worktree "<checkout>"` 核对类型、提示词和可见性。

每项覆盖使用已有快捷指令的稳定 ID。省略的字段继承原值，`null` 清空可选文本设置，`false` 覆盖已开启的布尔选项。

`--new-tab true` 每次运行都会创建新的桌面标签页，旧标签页及其输出继续保留。默认运行方式下，若当前选中会话的 Agent 与提示词快捷指令匹配，桌面应用会向该会话发送提示词。运行前在目标检出中选中对应 Agent，必要时桌面应用会提示选择匹配的会话。该设置适用于桌面执行，包括 CLI 交由桌面应用的请求。

Codex 快捷指令使用 `--fresh-context true` 可以复用标签页并开启新会话。在复用的 Herdr Core 终端中，桌面应用确认新会话后发送提示词。首次启动沿用常规后端选择。已打开的内嵌会话无法自动重置。使用 `--fresh-context false` 恢复普通的会话复用。

`--dedicated-tab true` 让同一检出中的 Agent 快捷指令复用一个专用标签页，桌面应用在首次执行时通过 Herdr Core 打开它。快速重复点击或忙碌期间再次执行会保留当前回合。Agent 完成后再次点击可开始新回合。`--dedicated-tab false` 恢复默认模式。

默认通过运行中的桌面主工作区执行。未明确指定时，根据当前目录定位已登记项目及检出。面板选择和提示词投递沿用点击工具栏按钮时的规则。`requested` 表示桌面应用已收到请求。请求是否已执行不明确时，先在标签页核对执行状态或错误，再决定是否重试。

`--here` 在当前终端运行并返回子进程的退出码。因为子进程直接写终端，此模式应省略 `--json`。设置了 `--require-core` 的快捷指令通过桌面应用执行。改动沿用应用现有的备份和同步配置，执行前用 `show` 核对修改。
