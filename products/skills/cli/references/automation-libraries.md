# 自动化公共库

用已定位的配套 CLI 查看 `automations libraries --help`。命令缺失时升级对应应用和 CLI。Git 备份工作树中的自动化目录会重新生成，公共库使用下列管理命令维护。

公共库位于 `~/.agent-hub/automations/_shared/<name>/`。其 `library.json` 声明 `schema_version` 为 `1`、小写名称、SemVer 版本以及相对文件路径。库目录保留当前版本。Python 包需包含 `__init__.py`，并声明相对导入涉及的全部源文件。凭据、`.local`、环境目录、输出和日志留在私有运行目录中。CLI 仅接受符合大小限制的普通文件，会拒绝链接和私有路径。

```bash
"$SM" --json automations libraries import --path ./code-host --preview
"$SM" --json automations libraries import --path ./code-host
"$SM" --json automations libraries list
"$SM" --json automations libraries resolve code-host
"$SM" --json automations libraries import --path ./code-host --revision <current-revision>
"$SM" --json automations libraries backups
"$SM" --json automations libraries restore code-host
"$SM" --json automations libraries restore code-host --apply
```

更新和删除时使用从当前库读取的修订号。更新替换已声明的内容，保留私有状态，并在检测到未知本地文件时拒绝操作。通过 CLI 维护库目录，以便检查正在运行的任务和现有引用。删除还需要 `--yes`，有已安装任务或任务备份引用该库时会被拒绝。

将 `{"kind":"library","name":"code-host"}` 加入任务草稿现有的 `package_options.dependencies`，再传入修订号，使用 `automations edit` 保存。保留任务的其他内容、调度、启用状态和业务状态。缺少公共库会阻塞运行环境准备。

Python 任务适配器用 `automations libraries runtime` 定位运行时，通过 `runpy` 加载返回的模块，再调用 `load("code-host", resolved_cli)`。该函数提供经验证的内存源码快照，无需将公共库复制到每项任务。任务特定的筛选、授权、回调、配额和命名空间放在任务中，继续复用现有的 Agent 执行和 `TaskState` 服务。

库定义和任务一起纳入自动 Git 备份。使用 `libraries backups` 和实际 Git 提交确认备份结果。Git 拉取保留任务的启用状态和本地库。显式恢复任务备份时，会先恢复缺失的已声明公共库。已有库内容不同时，需显式使用修订号恢复。私有运行数据和未决执行历史留在原设备。
