# 工作流编排技术方案

设计草案。以 AIWorker 为例说明独立工作流模块如何复用自动化任务。当前仅有[交互原型](../prototypes/workflows/README.md)，尚未接入真实任务。

## Agent 与工作流

一个 Agent 负责一类工作，多条流程各自触发。

涉及多台机器或多个 Agent 时，从工单查看当前责任人、实际执行机器与下一步。成员分工、跨机交接和异常处理见 [AIWorker 多机协作设计](agent-collaboration.md)。

**职责** Agent 保存名称、职责、可用工具和默认执行环境。AIWorker 管理工单处理。每条流程可以有自己的 Agent 或纯脚本执行器。

**上下文** 成员关系用 agentProfileId 与 workflowId 关联。长期记忆只保留可审阅的规则和经验，单次对话按流程隔离。工单、执行锁和回执以业务系统与本机记录为准。

**工作边界** 允许的项目、设备和写入操作取既有授权与流程策略的交集。对话、记忆和导入文件不能扩大权限。

## 会话与画布

对话改草稿，节点与连线同步更新。

**统一定义** 工作流保存稳定节点 ID、类型、参数、输入输出和条件边。画布位置、对话与运行记录分开保存，移动节点不影响执行顺序。

**修改方式** 会话提交目标流程、所选节点、基础修订号和修改指令。将指令转换为结构化修改，校验目标、出口和环路后整体应用。冲突时展示差异，不覆盖新修订。

**创建入口** 可在工作区新建，也计划支持通过 CLI 创建工作流。两者共用校验规则。新建、导入和编辑均不自动启用计划。

## 调度与执行

沿用原任务包和调度器，一次执行绑定一份修订。

**唯一日程** 通过 taskId 引用已有自动化任务。config/task.json 保存日程。触发节点展示和编辑该日程，保存时检查版本并读回。复用 core::automation 与原有系统调度，不在前端增加计时器。

**执行规则** 固定流程修订、输入与授权。按依赖检查就绪节点，条件只走命中的出口，汇合只等实际进入的分支。审批前保存检查点。首期串行，资源互相隔离后才允许并发。

**执行适配** Agent 与 Skill 走 core::agent_execution，优先 Herdr Core。普通脚本用受限工作目录和参数数组执行。MCP 只调用明确授权的工具。模型输出不能直接作为系统命令。

## 记录与恢复

由工单追到运行，再定位到节点和回执。

**关联方式** 项目与工单 ID 关联多次运行。每次运行用 taskId、runId、workflowRevision、nodeId 和 attempt 定位。看板聚合回执，只展示可核验的状态。

**存储边界** 沿用任务包 .local/runs/ 与 .local/state/。原始日志、绑定、检查点和凭据不随工作流导出。可备份内容只包含流程定义和声明的资源。

**异常处理** 明确失败才按预算重试。超时、回执缺失或提交结果不明先读回原执行，禁止重复派单。巡检只报告异常。MR 已提交、已合入和工单已关闭分别记录。

## 接口与核验示例

### 编辑

`agentProfileId · workflowId · baseRevision · operations`

会话和画布提交同一组节点或连线操作。基础版本过期时保留草稿，返回冲突明细。

### 执行

`taskId · runId · workflowRevision · nodeId · attempt`

原任务负责触发。运行固定定义版本，已受理的外部操作保留回执。后续编辑只影响新的运行。

### 追踪

`projectId · issueId · runId · receiptId · status`

从工单定位多个运行，按节点回执还原进度。等待外部报告只标记等待，缺回执且需核对才提示用户。

以示例工单 #1416 为例，远端任务停下但回执缺失时，保留原执行锁，将工单标记为待核验。按原运行 ID 查询结果、MR 和工单评论。只有归属、版本与回执一致，才归档并释放锁。信息冲突则继续等待人工核对，不重新派单。

## 迁移顺序

1. **先只读归组** 按稳定任务 ID 关联现有五条自动化，核对触发时间、负责人、设备和历史。旧任务继续运行，避免重复注册。

2. **再验证定义** 将已知脚本包装为步骤，人工确认输入输出和异常边界。无法解析的脚本保留为单一节点。用历史样本对比选单、分支和回执。

3. **逐条接入** 按任务切换执行入口，保留原包与旧修订。回读注册状态、确认只有一个调度来源。回退时恢复旧入口，未决运行仍按原版本核对。

## Orca 参考

[事项状态](https://github.com/stablyai/orca/blob/7edf159ecbcda247a064398c75aa17f7fefe9f32/src/shared/bots/items/bot-items.ts) 区分等待外部结果和需要人处理。看板保留业务阶段，仅把需要人工介入的工单放进筛选。

[自动化归属](https://github.com/stablyai/orca/blob/7edf159ecbcda247a064398c75aa17f7fefe9f32/src/shared/bots/automations/bot-automation-rows.ts) 按 Bot 关联自动化及最近运行。现有任务包继续管理日程和执行记录。

[侧栏提醒](https://github.com/stablyai/orca/blob/7edf159ecbcda247a064398c75aa17f7fefe9f32/src/renderer/src/components/bots/needs-you/bot-sidebar-attention.ts) 侧栏汇总需要关注的工作。工单完成以业务回执为准，终端空闲不代表成功。

参考 [Orca Bots](https://orca.dev/docs/bots)、[自动化管理](../architecture/automation.md)、[通用 Agent 启动](../architecture/agent-launch.md)。
