"""Managed Herdr Core runs, using the shared AgentHub CLI transport and checkpoint."""
import json
import re
import subprocess
import time
import uuid
from functools import partial
from pathlib import Path


DEFAULT_SESSION = "default"
SERVICE_SESSION = "agent-core"
POLL_INTERVAL = 2
MAX_POLL_RETRIES = 2


class BridgeFailure(HerdrError):
    """The CLI exited without confirming the request."""


def bridge_call(bridge, op, *, session, retry_deadline=None, **args):
    # An older bridge must reject the envelope instead of ignoring the session.
    encoded = json.dumps({"session": session, "request": {"op": op, **args}}, ensure_ascii=False)
    timeout = 20
    if retry_deadline is not None:
        timeout = min(timeout, retry_deadline - time.monotonic())
        if timeout <= 0:
            raise HerdrError("已到原 Herdr Core 等待期限，保留原任务回执。")
    result = subprocess.run(
        [bridge, "--json", "agents", "launch", "core-request"],
        input=encoded, capture_output=True, text=True, encoding="utf-8", timeout=timeout,
    )
    if retry_deadline is not None and time.monotonic() >= retry_deadline:
        raise HerdrError("已到原 Herdr Core 等待期限，保留原任务回执。")
    if result.returncode:
        raise BridgeFailure(f"Herdr Core 请求结果未确认（{op}，退出码 {result.returncode}），保留原任务回执。")
    response = json.loads(result.stdout)
    if response.get("error"):
        raise HerdrError(response["error"]["message"])
    return response["result"]


def resolve_terminal(call, state):
    records = call("find", token=state["token"])["terminals"]
    records = [row for row in records if row.get("labels", {}).get("agenthub.run") == state["token"]]
    if len(records) != 1:
        raise HerdrError("无法唯一确认原 Herdr Core 启动结果，保留原任务回执。")
    row = records[0]
    if state.get("address") and row["address"] != state["address"]:
        raise HerdrError("原 Herdr Core 终端地址发生变化。")
    if state.get("identity") and row["identity"] != state["identity"]:
        raise HerdrError("原 Herdr Core 终端身份发生变化。")
    if (not row.get("identity") or row.get("keep") is not False
            or row["labels"].get("agenthub.checkout") != state["cwd"]):
        raise HerdrError("无法核实原 Herdr Core 终端的项目归属。")
    if not state.get("address") or not state.get("identity"):
        state.update(address=row["address"], pane=row["address"], identity=row["identity"])
        save_state(state)
    return row


def terminal_status(row):
    status = row.get("status")
    return status.get("state") if isinstance(status, dict) and row.get("reported") is True else None


def poll_turn(call, state, row, deadline):
    """Retry only observation. A failed read must revalidate the original turn too."""
    reading_turn = None
    for attempt in range(MAX_POLL_RETRIES + 1):
        try:
            query = partial(call, retry_deadline=deadline) if attempt else call
            if attempt and current_core_id(query) != state["core_id"]:
                raise HerdrError("原 Herdr Core 发生变化，保留原任务回执。")
            if row is None:
                row = resolve_terminal(query, state)
            ready = (row.get("state") == "live" and terminal_status(row) in ("idle", "done")
                     and (row.get("turn") or 0) > state["baseline_turn"])
            if reading_turn is not None and (not ready or row.get("turn") != reading_turn):
                raise HerdrError("读取期间原 Herdr Core 回合发生变化，保留原任务回执。")
            if not ready:
                return row, None
            reading_turn = row["turn"]
            return row, query("read", terminal=state["address"])
        except (BridgeFailure, subprocess.TimeoutExpired) as error:
            if attempt == MAX_POLL_RETRIES or time.monotonic() + POLL_INTERVAL >= deadline:
                raise
            reason = "Herdr Core 查询超时。" if isinstance(error, subprocess.TimeoutExpired) else str(error)
            print(f"{reason} 将重新核对原回合（{attempt + 1}/{MAX_POLL_RETRIES}）。", flush=True)
            time.sleep(POLL_INTERVAL)
            if time.monotonic() >= deadline:
                raise
            row = None


def collect(call, state, row, timeout, observe_only):
    deadline = time.monotonic() + (0 if observe_only else timeout)
    while True:
        row, output = poll_turn(call, state, row, deadline)
        status = terminal_status(row)
        if row.get("state") != "live" or status in ("blocked", "error"):
            state["phase"] = "attention"
            save_state(state)
            print("Herdr Core 终端已退出、报错或等待确认。", flush=True)
            return 1
        if output is not None:
            print(output.get("text", ""), flush=True)
            state.update(phase="completed", completion_seq=row["turn"])
            if state.get("continuation"):
                state["continuation"]["status"] = "submitted"
            save_state(state)
            return 0
        if observe_only or time.monotonic() >= deadline:
            print("原 Herdr Core 回合尚无完成证据，保留终端，不重复发起。", flush=True)
            return 1
        time.sleep(POLL_INTERVAL)
        row = None


def send(call, state, row, prompt, continuation_id=None):
    if row.get("state") != "live" or terminal_status(row) != "idle":
        raise HerdrError("原 Agent 未就绪，保留终端。")
    turn = row.get("turn") or 0
    previous = dict(state)
    state.update(phase="submitted", baseline_turn=turn)
    if continuation_id:
        state["continuation"] = {"id": continuation_id, "status": "uncertain"}
    else:
        state.pop("continuation", None)
    save_state(state)
    try:
        reply = call("send", terminal=state["address"], identity=state["identity"],
                     cwd=state["cwd"], turn=turn, prompt=prompt)
    except HerdrError as error:
        if str(error) in (
            f"{state['address']} is done, not idle",
            "Agent identity, working directory or foreground status changed; no continuation was sent",
        ):
            state.clear()
            state.update(previous)
            if continuation_id:
                state["continuation"] = {"id": continuation_id, "status": "not_sent"}
            save_state(state)
        raise
    if continuation_id and reply.get("started") is True:
        state["continuation"]["status"] = "submitted"
        save_state(state)


def reconcile_rejection(path, state, row):
    receipt = state.get("continuation", {})
    turn = state.get("completion_seq")
    if (state.get("phase") != "submitted" or receipt.get("status") != "uncertain"
            or not receipt.get("id") or type(turn) is not int
            or turn != state.get("baseline_turn") or turn != row.get("turn")
            or row.get("state") != "live" or terminal_status(row) not in ("idle", "done")):
        raise HerdrError("原回合或续作回执已变化，不能认定未送达。")
    try:
        with Path(path).open("rb") as stream:
            data = stream.read(262145)
        if len(data) > 262144:
            raise ValueError("oversized worker log")
        lines = data.decode("utf-8").splitlines()
    except (OSError, ValueError) as error:
        raise HerdrError("无法读取原续作拒绝记录。") from error
    expected = (f"Herdr 任务未完成：{state['address']} is done, not idle。"
                "保留现有会话，不自动重发或回答审批。")
    for index, line in enumerate(lines[1:-1], 1):
        if line != expected:
            continue
        try:
            begin, end = [json.loads(entry.removeprefix("AGENT_PROMPT_AUDIT "))
                          for entry in (lines[index - 1], lines[index + 1])]
        except ValueError:
            continue
        if (isinstance(begin, dict) and isinstance(end, dict)
                and begin.get("operation") == end.get("operation") == "continue"
                and begin.get("continuation_id") == end.get("continuation_id") == receipt["id"]
                and re.fullmatch(r"[0-9a-f]{64}", str(begin.get("digest", "")))
                and begin["digest"] == end.get("digest") and begin.get("type") == "submit"
                and end.get("type") == "result" and end.get("cli_exit_code") == 1
                and end.get("continuation_status") == "uncertain"):
            state.update(phase="completed", continuation={**receipt, "status": "not_sent"})
            save_state(state)
            print("已核实原续作被 Core 拒绝；只更新回执，未发送输入。", flush=True)
            return 0
    raise HerdrError("日志未证明该续作被 Core 明确拒绝，保留原回执。")


def checkpoint_session(checkpoint):
    return checkpoint.get("session", DEFAULT_SESSION)


def retire_previous(call, state, previous, request):
    """Leave one pane per task: stop the accepted previous run and drop finished history."""
    accepted = previous if (previous.get("phase") == "completed"
                            and previous.get("core_id") == state["core_id"]
                            and checkpoint_session(previous) == state["session"]) else None
    try:
        retired = call("retire", terminal=state["address"], token=state["token"], cwd=state["cwd"],
                       config_file=request.get("config_file"), previous=accepted)
    except (HerdrError, OSError, ValueError, subprocess.TimeoutExpired) as error:
        print(f"未能整理上次 Herdr Core 面板：{error}；保留原面板。", flush=True)
        return
    removed = len(retired.get("removed", []))
    if removed:
        print(f"已收起上次任务面板，清理 {removed} 个已结束终端；本任务保持一个面板。", flush=True)


def settle_completed(call, previous, core_id, cwd, session):
    """Archive a completed receipt whose terminal can no longer be reused here.

    A completed run has no pending work. When the Core or checkout changed, or Core no longer
    lists its terminal, the receipt is archived so the next scheduled run can start.
    Returns the receipt that stays current and the archive path, if any.
    """
    if previous.get("phase") != "completed":
        return previous, None
    same_place = (checkpoint_session(previous) == session
                  and previous.get("core_id") == core_id and previous.get("cwd") == str(cwd))
    if same_place and any(row.get("labels", {}).get("agenthub.run") == previous["token"]
                          for row in call("find", token=previous["token"])["terminals"]):
        return previous, None
    archive = STATE_DIR / ("previous-agent-" + uuid.uuid4().hex + ".json")
    save_state(previous, archive)
    print("上次 Herdr Core 回合已完成，" + ("其终端已不存在" if same_place else "Core 或检出已变化")
          + "；归档原回执后新建任务。", flush=True)
    return {}, archive


def current_core_id(call, prepare=False):
    core_id = call("prepare" if prepare else "status").get("core", {}).get("id")
    if not core_id:
        raise HerdrError("Herdr Core 没有返回可核实的身份。")
    return core_id


def run(bridge, previous, config, kind, arguments, prompt, cwd, title, request):
    continuation = request.get("continuation_prompt", "")
    continuation_id = request.get("continuation_id", "")
    observe_only = request.get("reconcile_only", False)
    recovery = request.get("recover_closed", False)
    timeout = config["execution"]["wait_timeout_seconds"]
    migrated = None
    if previous.get("backend") != "hc":
        if observe_only:
            return 1 if continuation else 0
        if previous:
            if previous.get("phase") != "completed":
                raise HerdrError("原后端任务仍未完成。")
            migrated = STATE_DIR / ("previous-agent-" + uuid.uuid4().hex + ".json")
            save_state(previous, migrated)
        previous = {}
    # Only an explicit new run may prepare a missing service session.
    resume = previous and (previous.get("phase") != "completed" or observe_only
                           or continuation or recovery or request.get("rejection_log"))
    destination = DEFAULT_SESSION if request.get("desktop_session") else SERVICE_SESSION
    session = checkpoint_session(previous) if resume else destination

    def call(op, **args):
        return bridge_call(bridge, op, session=session, **args)

    core_id = current_core_id(call, prepare=not resume and session == SERVICE_SESSION)
    accepted = previous
    if previous and not resume:
        previous, archived = settle_completed(call, previous, core_id, cwd, session)
        migrated = archived or migrated
    if previous:
        if previous.get("core_id") != core_id or previous.get("cwd") != str(cwd):
            raise HerdrError("原 Herdr Core 或项目发生变化，保留原任务回执。")
        row = resolve_terminal(call, previous)
        if request.get("rejection_log"):
            return reconcile_rejection(request["rejection_log"], previous, row)
        if recovery:
            if (row.get("state") != "finished" or request.get("recovery_pane")
                    or previous.get("phase") != "completed"
                    or previous.get("continuation", {}).get("status") == "uncertain"):
                raise HerdrError("需要已确认结束的 Core 终端和已完成的原回合，才能恢复。")
            if previous.get("recovery", {}).get("id") == continuation_id:
                raise HerdrError("同一恢复操作已尝试，保留原任务回执。")
            archive = STATE_DIR / ("closed-agent-" + uuid.uuid4().hex + ".json")
            save_state(previous, archive)
            prompt = continuation
        elif continuation:
            if previous.get("continuation", {}).get("id") == continuation_id:
                print("同一续作已尝试，保留原终端，不重复投递。", flush=True)
                return 0
            if previous.get("phase") != "completed":
                raise HerdrError("原 Agent 回合未确认完成，不能投递续作。")
            send(call, previous, row, continuation, continuation_id)
            return 0
        elif previous.get("phase") != "completed":
            # Observation of a recovered receipt never resubmits the saved task.
            return collect(call, previous, row, timeout, observe_only)
        elif observe_only:
            return 0
        elif (row.get("state") == "live" and terminal_status(row) in ("idle", "done")
                and time.time() - previous.get("agent_started_at", 0) < config["execution"].get("session_reuse_seconds", 0)):
            send(call, previous, row, prompt)
            return collect(call, previous, row, timeout, False)
    elif observe_only:
        return 1 if continuation else 0

    # Only recovery can reach a new launch after checking a legacy terminal.
    if session != destination:
        session = destination
        core_id = current_core_id(call, prepare=session == SERVICE_SESSION)
    state = {
        "backend": "hc", "core_id": core_id, "cwd": str(cwd), "session": session,
        "token": str(uuid.uuid4()), "phase": "submitted", "prompt_attempted": True,
        "baseline_turn": 0, "agent_started_at": int(time.time()),
    }
    if migrated:
        state["previous_checkpoint"] = str(migrated)
    if recovery:
        state["recovery"] = {"id": continuation_id, "previous_checkpoint": str(archive)}
    save_state(state)
    started = call(
        "start", cwd=str(cwd), token=state["token"], title=title,
        agent=kind, scheme=config["launch"].get("scheme_id"),
        expected_plan=config["launch"].get("_expected_plan"),
        arguments=arguments, prompt=prompt, config_file=request.get("config_file"),
    )
    state["address"] = started["address"]
    save_state(state)
    row = resolve_terminal(call, state)
    if recovery:
        return 0
    retire_previous(call, state, accepted, request)
    return collect(call, state, row, timeout, False)
