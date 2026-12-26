"""Regression checks for Core delivery and reconciliation without starting an Agent.

Run by `cargo test` (agent_execution tests) or directly with `python3 <this file>`.
"""
import runpy
import subprocess
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


class ExecutionError(RuntimeError):
    pass


class CoreExecution(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.cwd = Path(self.directory.name)
        self.saved = []
        runtime = Path(__file__).resolve().parents[1] / "hc_execution.py"
        module = runpy.run_path(runtime, init_globals={
            "HerdrError": ExecutionError,
            "save_state": lambda state, path=None: self.saved.append(dict(state)),
            "STATE_DIR": self.cwd,
        })
        self.run = module["run"]
        self.config = {"launch": {}, "execution": {"wait_timeout_seconds": 0}}
        self.state = {
            "backend": "hc", "core_id": "example-core", "session": "agent-core", "cwd": str(self.cwd),
            "token": "token", "phase": "submitted", "baseline_turn": 0,
        }
        self.calls = []

    def scenario(self, op, **args):
        self.calls.append(op)
        if op in ("status", "prepare"):
            return {"core": {"id": "example-core"}}
        if op == "find":
            return {"terminals": [{
                "address": "t1", "identity": "example-process", "state": "live",
                "keep": False, "reported": True, "turn": 2,
                "status": {"state": "done"},
                "labels": {"agenthub.run": args["token"], "agenthub.checkout": str(self.cwd)},
            }]}
        if op == "read":
            return {"text": "output"}
        raise AssertionError(op)

    def run_polling(self, failures, *, replacement=None, timeout=60, timed_out=False):
        self.config["execution"]["wait_timeout_seconds"] = timeout

        def bridge(argv, *, input, **kwargs):
            envelope = json.loads(input)
            self.assertEqual(envelope["session"], self.state["session"])
            request = envelope["request"]
            op = request.pop("op")
            if op == "find":
                self.assertEqual(request["token"], self.state["token"])
            result = self.scenario(op, **request)
            if op == "find" and self.calls.count("find") == 1:
                result["terminals"][0]["status"]["state"] = "running"
            elif failures and failures[0] == op:
                failures.pop(0)
                if timed_out:
                    raise subprocess.TimeoutExpired(argv, 20)
                return subprocess.CompletedProcess(argv, 1, "", "private diagnostic")
            elif replacement == "core" and op == "status" and self.calls.count("status") > 1:
                result["core"]["id"] = "replacement"
            elif replacement == "terminal" and op == "find":
                result["terminals"][0]["identity"] = "replacement"
            elif replacement == "turn" and op == "find" and "read" in self.calls:
                result["terminals"][0]["turn"] += 1
            return subprocess.CompletedProcess(argv, 0, json.dumps({"result": result}), "")

        with patch("subprocess.run", side_effect=bridge), patch("time.sleep"):
            return self.run("bridge", self.state, self.config, "codex", [],
                            "prompt", self.cwd, "task", {})

    def test_poll_failure_recovers_the_same_turn_without_resubmitting(self):
        self.assertEqual(self.run_polling(["find"]), 0)
        self.assertEqual(self.calls, ["status", "find", "find", "status", "find", "read"])
        self.assertEqual(self.saved[-1]["phase"], "completed")
        self.assertEqual(self.saved[-1]["completion_seq"], 2)

    def test_failed_read_rechecks_ownership_before_collecting_output(self):
        self.assertEqual(self.run_polling(["read"]), 0)
        self.assertEqual(self.calls[-4:], ["read", "status", "find", "read"])
        self.assertEqual(self.saved[-1]["completion_seq"], 2)

    def test_timeout_during_poll_and_revalidation_still_checks_core(self):
        self.assertEqual(self.run_polling(["find", "status"], timed_out=True), 0)
        self.assertEqual(self.calls[-4:], ["status", "status", "find", "read"])
        self.assertEqual(self.saved[-1]["phase"], "completed")

    def test_retry_refuses_a_replaced_core(self):
        with self.assertRaisesRegex(ExecutionError, "Core 发生变化"):
            self.run_polling(["find"], replacement="core")
        self.assertEqual(self.calls[-1], "status")
        self.assertEqual(self.saved[-1]["phase"], "submitted")

    def test_retry_refuses_a_replaced_terminal(self):
        with self.assertRaisesRegex(ExecutionError, "身份发生变化"):
            self.run_polling(["find"], replacement="terminal")
        self.assertNotIn("read", self.calls)
        self.assertEqual(self.saved[-1]["phase"], "submitted")

    def test_retry_does_not_collect_a_later_turn(self):
        with self.assertRaisesRegex(ExecutionError, "回合发生变化"):
            self.run_polling(["read"], replacement="turn")
        self.assertEqual(self.calls.count("read"), 1)
        self.assertEqual(self.saved[-1]["phase"], "submitted")

    def test_persistent_poll_failure_preserves_receipt_after_two_retries(self):
        with self.assertRaisesRegex(ExecutionError, "find.*退出码 1"):
            self.run_polling(["find"] * 3)
        self.assertEqual(self.calls.count("find"), 4)
        self.assertEqual(self.saved[-1]["phase"], "submitted")

    def test_retry_does_not_extend_original_wait(self):
        with self.assertRaisesRegex(ExecutionError, "未确认"):
            self.run_polling(["read"], timeout=1)
        self.assertEqual(self.calls, ["status", "find", "find", "read"])
        self.assertEqual(self.saved[-1]["phase"], "submitted")

    def test_retry_stops_when_status_consumes_the_remaining_budget(self):
        clock = [0]
        original = self.scenario

        def slow_status(op, **args):
            result = original(op, **args)
            if op == "status" and self.calls.count("status") == 2:
                clock[0] = 4
            return result

        with patch.object(self, "scenario", slow_status), patch("time.monotonic", side_effect=lambda: clock[0]):
            with self.assertRaisesRegex(ExecutionError, "等待期限"):
                self.run_polling(["find"], timeout=3)
        self.assertEqual(self.calls, ["status", "find", "find", "status"])
        self.assertEqual(self.saved[-1]["phase"], "submitted")

    def test_recovers_launch_receipt_and_reads_the_original_turn(self):
        with patch.dict(self.run.__globals__, {
            "bridge_call": lambda bridge, op, **args: self.scenario(op, **args),
        }):
            result = self.run("bridge", self.state, self.config, "codex", [],
                              "prompt", self.cwd, "task", {"reconcile_only": True})
        self.assertEqual(result, 0)
        self.assertEqual(self.calls, ["status", "find", "read"])
        self.assertEqual(self.saved[-1]["phase"], "completed")
        self.assertEqual(self.saved[-1]["address"], "t1")

    def test_unconfirmed_launch_reconciles_without_starting_twice(self):
        config_file = str(self.cwd / "agent.json")

        def send(bridge, op, **args):
            if op == "start":
                self.assertEqual(args["config_file"], config_file)
                self.calls.append(op)
                raise ExecutionError("connection lost")
            return self.scenario(op, **args)

        with patch.dict(self.run.__globals__, {"bridge_call": send}):
            with self.assertRaises(ExecutionError):
                self.run("bridge", {}, self.config, "codex", [],
                         "prompt", self.cwd, "task", {"config_file": config_file})
            pending = self.saved[-1]
            self.assertEqual(pending["phase"], "submitted")
            self.assertEqual(self.run("bridge", pending, self.config, "codex", [],
                                      "prompt", self.cwd, "task", {"reconcile_only": True}), 0)
        self.assertEqual(self.calls, ["prepare", "start", "status", "find", "read"])
        self.assertEqual(self.saved[-1]["phase"], "completed")

    def test_rejects_reused_terminal_identity_before_continuing(self):
        self.state.update(identity="old-process", phase="completed")
        with patch.dict(self.run.__globals__, {
            "bridge_call": lambda bridge, op, **args: self.scenario(op, **args),
        }):
            with self.assertRaises(ExecutionError):
                self.run("bridge", self.state, self.config, "codex", [],
                         "prompt", self.cwd, "task", {
                             "reconcile_only": True, "continuation_prompt": "continue",
                             "continuation_id": "request",
                         })
        self.assertEqual(self.calls, ["status", "find"])
        self.assertEqual(self.saved, [])

    def test_explicit_idle_guard_rejection_leaves_the_previous_turn_reusable(self):
        self.state.update(address="t1", identity="example-process", phase="completed", completion_seq=2)

        def send(bridge, op, **args):
            if op == "send":
                raise ExecutionError("t1 is done, not idle")
            answer = self.scenario(op, **args)
            if op == "find":
                answer["terminals"][0]["status"]["state"] = "idle"
            return answer

        with patch.dict(self.run.__globals__, {"bridge_call": send}):
            with self.assertRaisesRegex(ExecutionError, "not idle"):
                self.run("bridge", self.state, self.config, "codex", [],
                         "prompt", self.cwd, "task", {
                             "reconcile_only": True, "continuation_prompt": "continue",
                             "continuation_id": "batch",
                         })
        self.assertEqual(self.saved[-1]["phase"], "completed")
        self.assertEqual(self.saved[-1]["continuation"], {"id": "batch", "status": "not_sent"})

    def test_reconciles_a_historical_rejection_with_matching_audit_and_unchanged_turn(self):
        self.state.update(address="t1", identity="example-process", baseline_turn=2, completion_seq=2,
                          continuation={"id": "batch", "status": "uncertain"})
        audit = {"operation": "continue", "continuation_id": "batch", "digest": "a" * 64}
        log = self.cwd / "worker.log"
        log.write_text("\n".join([
            "AGENT_PROMPT_AUDIT " + json.dumps(dict(audit, type="submit")),
            "Herdr 任务未完成：t1 is done, not idle。保留现有会话，不自动重发或回答审批。",
            "AGENT_PROMPT_AUDIT " + json.dumps(dict(audit, type="result", cli_exit_code=1,
                                                    continuation_status="uncertain")),
        ]), encoding="utf-8")
        with patch.dict(self.run.__globals__, {"bridge_call": lambda bridge, op, **args: self.scenario(op, **args)}):
            self.assertEqual(self.run("bridge", self.state, self.config, "codex", [],
                                      "prompt", self.cwd, "task",
                                      {"reconcile_only": True, "rejection_log": str(log)}), 0)
        self.assertEqual(self.calls, ["status", "find"])
        self.assertEqual(self.saved[-1]["continuation"]["status"], "not_sent")

    def test_transport_failure_after_send_keeps_delivery_uncertain(self):
        self.state.update(address="t1", identity="example-process", phase="completed", completion_seq=2)

        def send(bridge, op, **args):
            if op == "send":
                raise ExecutionError("reply unavailable")
            answer = self.scenario(op, **args)
            if op == "find":
                answer["terminals"][0]["status"]["state"] = "idle"
            return answer

        with patch.dict(self.run.__globals__, {"bridge_call": send}):
            with self.assertRaisesRegex(ExecutionError, "reply unavailable"):
                self.run("bridge", self.state, self.config, "codex", [],
                         "prompt", self.cwd, "task", {
                             "reconcile_only": True, "continuation_prompt": "continue",
                             "continuation_id": "batch",
                         })
        self.assertEqual(self.saved[-1]["phase"], "submitted")
        self.assertEqual(self.saved[-1]["continuation"]["status"], "uncertain")

    def test_new_run_retires_the_accepted_previous_run_and_tolerates_failure(self):
        previous = {**self.state, "phase": "completed", "address": "t0", "identity": "old",
                    "completion_seq": 1, "agent_started_at": 0}
        retired = []

        def send(bridge, op, **args):
            if op == "find" and args["token"] == "token":
                self.calls.append(op)
                return {"terminals": [{
                    "address": "t0", "identity": "old", "state": "finished", "keep": False,
                    "labels": {"agenthub.run": "token", "agenthub.checkout": str(self.cwd)},
                }]}
            if op == "start":
                self.calls.append(op)
                return {"address": "t1"}
            if op == "retire":
                self.calls.append(op)
                retired.append(args)
                if len(retired) == 2:
                    raise ExecutionError("layout busy")
                if len(retired) == 3:
                    raise subprocess.TimeoutExpired("agent-hub-cli", 20)
                return {"removed": ["t0"]}
            return self.scenario(op, **args)

        with patch.dict(self.run.__globals__, {"bridge_call": send}):
            for _ in range(3):
                self.assertEqual(self.run("bridge", previous, self.config, "codex", [], "prompt",
                                          self.cwd, "task", {"config_file": "agent.json"}), 0)
        self.assertEqual(retired[0]["terminal"], "t1")
        self.assertEqual(retired[0]["previous"]["address"], "t0")
        self.assertEqual(retired[0]["config_file"], "agent.json")
        self.assertNotEqual(retired[0]["token"], "token")
        self.assertEqual(self.saved[-1]["phase"], "completed")

    def start_fresh(self, previous, terminals):
        """Run a scheduled execution and record the Core calls it makes."""
        retired = []

        def send(bridge, op, **args):
            if op == "find" and args["token"] == "token":
                self.calls.append(op)
                return {"terminals": terminals}
            if op == "start":
                self.calls.append(op)
                return {"address": "t1"}
            if op == "retire":
                self.calls.append(op)
                retired.append(args)
                return {"removed": []}
            return self.scenario(op, **args)

        with patch.dict(self.run.__globals__, {"bridge_call": send}):
            result = self.run("bridge", previous, self.config, "codex", [], "prompt",
                              self.cwd, "task", {"config_file": "agent.json"})
        return result, retired

    def test_empty_reconciliation_never_prepares_a_core(self):
        with patch.dict(self.run.__globals__, {"bridge_call": lambda *_a, **_k: self.fail("unexpected Core request")}):
            self.assertEqual(self.run("bridge", {}, self.config, "codex", [], "prompt", self.cwd,
                                      "task", {"reconcile_only": True}), 0)

    def test_desktop_installation_stays_on_default(self):
        def desktop(bridge, op, **args):
            self.assertEqual(args.pop("session"), "default")
            if op == "start":
                return {"address": "t1"}
            if op == "retire":
                return {}
            return self.scenario(op, **args)
        with patch.dict(self.run.__globals__, {"bridge_call": desktop}):
            self.assertEqual(self.run("bridge", {}, self.config, "codex", [], "prompt", self.cwd,
                                      "install", {"desktop_session": True}), 0)
        self.assertEqual(self.saved[-1]["session"], "default")

    def test_new_task_uses_service_session_and_never_retires_a_default_terminal(self):
        previous = {**self.state, "session": "default", "phase": "completed",
                    "core_id": "desktop-core", "address": "t1", "identity": "old"}
        for receipt in ({}, previous):
            with self.subTest(legacy=bool(receipt)):
                result, retired = self.start_fresh(receipt, [])
                self.assertEqual(result, 0)
                self.assertEqual(self.saved[-1]["session"], "agent-core")
                self.assertIsNone(retired[0]["previous"])

    def test_pending_legacy_task_is_read_only_in_its_original_session(self):
        for session in ("default", None):
            state = dict(self.state)
            state.pop("session")
            if session:
                state["session"] = session
            def read(bridge, op, **args):
                self.assertEqual(args.pop("session"), "default")
                return self.scenario(op, **args)
            with patch.dict(self.run.__globals__, {"bridge_call": read}):
                self.assertEqual(self.run("bridge", state, self.config, "codex", [], "prompt",
                                          self.cwd, "task", {}), 0)
        self.assertEqual(self.calls, ["status", "find", "read"] * 2)

    def test_recovery_checks_old_terminal_before_creating_service_replacement(self):
        previous = {**self.state, "session": "default", "phase": "completed",
                    "address": "t1", "identity": "example-process"}
        calls = []

        def recover(bridge, op, **args):
            session = args.pop("session")
            calls.append((session, op))
            if op == "start":
                return {"address": "t1"}
            response = self.scenario(op, **args)
            if op == "find" and session == "default":
                response["terminals"][0]["state"] = "finished"
            if op == "prepare" and session == "agent-core":
                response["core"]["id"] = "service-core"
            return response

        with patch.dict(self.run.__globals__, {"bridge_call": recover}):
            self.assertEqual(self.run("bridge", previous, self.config, "codex", [], "prompt",
                                      self.cwd, "task", {"reconcile_only": True, "recover_closed": True,
                                                        "continuation_prompt": "resume", "continuation_id": "new"}), 0)
        self.assertEqual(calls, [("default", "status"), ("default", "find"),
                                 ("agent-core", "prepare"), ("agent-core", "start"), ("agent-core", "find")])
        self.assertEqual(self.saved[-1]["core_id"], "service-core")

    def test_service_failure_does_not_fall_back_to_the_desktop(self):
        def unavailable(bridge, op, **args):
            self.assertEqual((op, args["session"]), ("prepare", "agent-core"))
            raise ExecutionError("unavailable")

        with patch.dict(self.run.__globals__, {"bridge_call": unavailable}):
            with self.assertRaisesRegex(ExecutionError, "unavailable"):
                self.run("bridge", {}, self.config, "codex", [], "prompt", self.cwd, "task", {})
        self.assertEqual(self.saved, [])

    def test_completed_run_in_another_checkout_is_archived_and_retired(self):
        previous = {**self.state, "phase": "completed", "cwd": str(self.cwd / "worktree"),
                    "address": "t0", "identity": "old", "completion_seq": 1}
        result, retired = self.start_fresh(previous, [])
        self.assertEqual(result, 0)
        self.assertEqual(self.calls, ["prepare", "start", "find", "retire", "read"])
        archive = self.saved[0]
        self.assertEqual(archive["cwd"], str(self.cwd / "worktree"))
        current = self.saved[-1]
        self.assertEqual(current["cwd"], str(self.cwd))
        self.assertTrue(current["previous_checkpoint"].startswith(str(self.cwd / "previous-agent-")))
        self.assertEqual(retired[0]["previous"]["address"], "t0")

    def test_completed_run_from_another_core_is_archived(self):
        previous = {**self.state, "phase": "completed", "core_id": "replaced-core"}
        result, _ = self.start_fresh(previous, [])
        self.assertEqual(result, 0)
        self.assertIn("start", self.calls)
        self.assertEqual(self.saved[0]["core_id"], "replaced-core")

    def test_completed_run_whose_terminal_is_gone_is_archived(self):
        previous = {**self.state, "phase": "completed", "address": "t0", "identity": "old"}
        result, _ = self.start_fresh(previous, [])
        self.assertEqual(result, 0)
        self.assertEqual(self.calls[:3], ["prepare", "find", "start"])
        self.assertEqual(self.saved[0]["address"], "t0")
        self.assertIn("previous_checkpoint", self.saved[-1])

    def test_unfinished_run_in_another_checkout_still_blocks(self):
        previous = {**self.state, "cwd": str(self.cwd / "worktree")}
        with patch.dict(self.run.__globals__, {
            "bridge_call": lambda bridge, op, **args: self.scenario(op, **args),
        }):
            with self.assertRaisesRegex(ExecutionError, "发生变化"):
                self.run("bridge", previous, self.config, "codex", [], "prompt",
                         self.cwd, "task", {"config_file": "agent.json"})
        self.assertEqual(self.calls, ["status"])
        self.assertEqual(self.saved, [])

    def test_completed_observation_stops_before_terminal_lookup_on_identity_mismatch(self):
        def observe(bridge, op, **args):
            self.assertEqual(args.pop("session"), self.state["session"])
            return self.scenario(op, **args)

        for mismatch in ({"cwd": str(self.cwd / "worktree")}, {"core_id": "replaced-core"}):
            with self.subTest(mismatch=mismatch), patch.dict(self.run.__globals__, {"bridge_call": observe}):
                self.calls.clear()
                previous = {**self.state, "phase": "completed", **mismatch}
                with self.assertRaises(ExecutionError):
                    self.run("bridge", previous, self.config, "codex", [], "prompt",
                             self.cwd, "task", {"reconcile_only": True, "desktop_session": True})
                self.assertEqual(self.calls, ["status"])
                self.assertEqual(self.saved, [])


if __name__ == "__main__":
    unittest.main()
