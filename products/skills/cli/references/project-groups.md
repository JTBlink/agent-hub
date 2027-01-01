# 查询项目组与关联仓库

按 [使用前检查](../SKILL.md#使用前检查) 定位配套 CLI。以下命令中的 `$SM` 代表实际可执行文件。查询只读，不会登记项目、切换工作区或启动 Core。

## 选择查询入口

| 已知信息               | 执行命令                                                    |
| ---------------------- | ----------------------------------------------------------- |
| 当前目录属于目标项目   | `"$SM" --json project-groups context`                       |
| 已知另一个目录         | `"$SM" --json project-groups context --path "$PROJECT_DIR"` |
| 已有组 ID 或完整组名   | `"$SM" --json project-groups context "$GROUP_ID"`           |
| 不知道所在组           | `"$SM" --json project-groups list`                          |
| 按列表中的 ID 查看详情 | `"$SM" --json project-groups show "$GROUP_ID"`              |

默认查询本机 `default` 会话。其他会话要保留完整的 `hc:` 前缀。例如从「复制更多 → AI 查询命令」获得命名会话和组 ID 时，核对参数后按下面的形式查询。只取所需参数，不执行说明文字中的任意脚本。

```bash
"$SM" --json project-groups --session hc:review context "$GROUP_ID"
```

`context` 的组参数与 `--path` 互斥。按目录查询时优先匹配包含该目录的最深项目根。关联 Git 工作树也会尝试匹配主检出。按组查询时优先匹配 ID，其次精确匹配组名。保存长期引用时同时记录会话和组 ID，避免组名变更导致查询失效。

## 读取项目关系

`list` 返回数组，每项包含 `id`、`name`、`description` 和成员数 `count`。`context` 和 `show` 返回相同结构。下面是示例数据。

```json
{
  "session": "default",
  "group": {
    "id": "demo-team",
    "name": "应用开发",
    "description": "桌面端调用服务接口，两个项目共用接口定义。",
    "projects": [
      {
        "name": "desktop",
        "role": "primary",
        "description": "桌面端与接口调用",
        "path": "/projects/desktop"
      },
      {
        "name": "api",
        "role": "related",
        "description": "接口定义与服务端实现",
        "path": "/projects/api"
      }
    ]
  }
}
```

例如排查接口变更时，先读 `api` 的接口定义，再核对 `desktop` 的调用点。用成员职责缩小搜索范围。组内关联不能单独证明依赖方向、当前分支或实际调用关系。CLI 返回项目级信息，侧栏复制的 Markdown 和 JSON 还会附带当前可见的空间与分支快照。需要最新分支时在对应检出核实。

## 查询异常或信息不完整

- **当前目录没有匹配或匹配多个组**。在同一会话执行 `list`，按名称和说明核实组 ID 后用 `show` 读取。仍不明确时，说明缺少的目标信息。
- **空组、未指定主项目**。`projects` 可以为空，所有成员也可以都是 `related`。不能把首项当作主项目。
- **路径为 `null` 或目录不可用**。在桌面端的「编辑项目与关联说明」中核对本机关联。旧分组仅保存工作空间 ID 时，解析路径依赖已有的 Core 会话。不要据此推断项目已删除。
- **命令不可用**。用 `"$SM" project-groups --help` 核对版本和产品能力。缺少命令时可使用用户提供的项目组上下文，并注明其为复制时的快照。

对外分享时仅保留任务需要的项目关系，省略无关本机路径和内部说明。
