"""Regression checks for Core delivery and reconciliation without starting an Agent."""
import runpy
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
        runtime = Path(__file__).with_name("hc_execution.py")
        module = runpy.run_path(runtime, init_globals={
            "HerdrError": ExecutionError,
            "save_state": lambda state, path=None: self.saved.append(dict(state)),
            "STATE_DIR": self.cwd,
        })
        self.run = module["run"]
        self.config = {"launch": {}, "execution": {"wait_timeout_seconds": 0}}
        self.state = {
            "backend": "hc", "core_id": "example-core", "cwd": str(self.cwd),
            "token": "token", "phase": "submitted", "baseline_turn": 0,
        }
        self.calls = []

    def scenario(self, op, **args):
        self.calls.append(op)
        if op == "status":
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
        def send(bridge, op, **args):
            if op == "start":
                self.calls.append(op)
                raise ExecutionError("connection lost")
            return self.scenario(op, **args)

        with patch.dict(self.run.__globals__, {"bridge_call": send}):
            with self.assertRaises(ExecutionError):
                self.run("bridge", {}, self.config, "codex", [],
                         "prompt", self.cwd, "task", {})
            pending = self.saved[-1]
            self.assertEqual(pending["phase"], "submitted")
            self.assertEqual(self.run("bridge", pending, self.config, "codex", [],
                                      "prompt", self.cwd, "task", {"reconcile_only": True}), 0)
        self.assertEqual(self.calls, ["status", "start", "status", "find", "read"])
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


if __name__ == "__main__":
    unittest.main()
