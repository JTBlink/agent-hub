# Orca Bot 与 Multica Agent 的跨机器协作

本笔记依据 Orca `b9eca65` 和 Multica `fa5d470` 的本地源码。前者追踪一条群消息如何到达多个会话，后者追踪一项 Issue 如何分派、执行和交接。未运行跨机器实验。

## Orca 如何把群消息送到不同机器

**身份与归属** [Bot 记录](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/shared/bots/core/bot-record-schemas.ts#L199-L210)分别保存 ID、名称、主目录工作区与使用的 Agent，`hostId` 限定为本机。[会话规则](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/main/bots/turns/bot-preamble.ts#L112-L138)将职责和工作方式放在 `SOUL.md`，长期事实放在 `MEMORY.md`。跨机器群组[至少保留一个本机 Bot](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/main/bots/groups/bot-group-remote.ts#L67-L106)，远端成员由[环境 ID 和 Bot ID](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/shared/bots/groups/bot-group-mentions.ts#L161-L174)共同标识。

**选人与交接** 用户可以点名多位成员。没有点名时，[群回复模式](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/shared/bots/groups/bot-group-mentions.ts#L240-L305)决定由全员、指定成员或无人响应。Orca [先保存消息和各成员的执行轮次，再分别投递](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/main/bots/groups/bot-group-delivery.ts#L85-L130)。本机成员回复时提及同伴，可在原消息下触发新一轮。系统跳过已发过请求、暂停或被用户停止的成员，将[交接标记与新轮次一起写入事务](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/main/bots/groups/bot-group-mention-handoffs.ts#L32-L139)，重放同一结束事件不会再唤醒成员。

**跨机器投递** 远端成员收到[用户原文和带来源的群聊记录](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/main/bots/groups/bot-group-remote-question.ts#L35-L81)，图片不随信发送，本机路径会被遮蔽。[投递器](https://github.com/stablyai/orca/blob/b9eca653be9701251bca884799c78e8e793a6247/src/main/bots/groups/bot-group-remote.ts#L177-L247)按环境并行发送，同一环境内逐条投递到成员入群时的主会话。接收前明确拒绝记为 `failed`，可能已接收但回执丢失记为 `unknown`。这条路径不自动重发，仍可通过原会话接收回复。

## Multica 如何把 Issue 分给多个 Agent

**身份与机器** [工作区 Agent](https://github.com/multica-ai/multica/blob/fa5d470ae40a082d952b50e843287906566785a6/server/pkg/db/queries/agent.sql#L55-L69)保存所有者、指令、模型、权限模式、并发上限和绑定的运行时 ID。一台机器上的[守护进程可以为多个运行时批量领任务](https://github.com/multica-ai/multica/blob/fa5d470ae40a082d952b50e843287906566785a6/server/internal/daemon/client.go#L287-L312)。Agent 改绑后，服务端[拒绝旧运行时的领取请求，并检查 Agent 的剩余并发额度](https://github.com/multica-ai/multica/blob/fa5d470ae40a082d952b50e843287906566785a6/server/internal/service/task.go#L3487-L3554)。

**并行与交接** [小队负责人的提示词](https://github.com/multica-ai/multica/blob/fa5d470ae40a082d952b50e843287906566785a6/server/internal/handler/squad_briefing.go#L33-L79)要求按技能选择成员，用一条 Issue 评论按名册格式提及一人或多人，记录决定后结束本轮。这是对负责人的操作要求。实际[领取查询](https://github.com/multica-ai/multica/blob/fa5d470ae40a082d952b50e843287906566785a6/server/pkg/db/queries/agent.sql#L760-L810)按优先级和入队时间选取任务，检查运行时心跳，并限制同一 Agent 在同一 Issue 或会话上的并发。不同 Agent 可分别领取任务。若按子 Issue 分阶段，启用 [`child_done` 规则](https://github.com/multica-ai/multica/blob/fa5d470ae40a082d952b50e843287906566785a6/server/internal/service/issue_wakeup_system.go#L22-L52)后，阶段结束或全部关闭会通知父项当前负责人。小队由队长接手，人类成员收到收件箱通知。默认指令要求负责人检查依赖和取消项后再推进。

**重投与重试** [重投原任务](https://github.com/multica-ai/multica/blob/fa5d470ae40a082d952b50e843287906566785a6/server/pkg/db/queries/agent.sql#L871-L914)要求任务仍在 `dispatched`、未确认启动、已过恢复窗口且没有有效准备租约。执行失败后，[自动重试](https://github.com/multica-ai/multica/blob/fa5d470ae40a082d952b50e843287906566785a6/server/internal/service/task.go#L5224-L5303)另受失败原因和次数限制。运行时离线需等心跳恢复，服务商网络中断有专门的重试间隔，编译错误不在自动重试范围内。
