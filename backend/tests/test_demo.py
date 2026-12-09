import json
import tempfile
import unittest
from dataclasses import replace
from pathlib import Path

from anywhere.context import CompletionCondition
from anywhere.contracts import Status
from anywhere.diagnostics import RunLog, percentile
from anywhere.orchestrator import STEP_NODES, run_demo
from anywhere.simulation import Simulation, fixture_proposal


class WrongField(Simulation):
    def type_text(self, text):
        self._focus = "other"
        super().type_text(text)


class WrongText(Simulation):
    def type_text(self, text):
        super().type_text(text + "!")


class FinalReadChanged(Simulation):
    def read_state(self):
        state = super().read_state()
        if self._sequence == 5:
            return replace(state, fields=(("editor", "changed"),))
        return state


class FinalReadMissing(Simulation):
    def read_state(self):
        return None if self._sequence == 5 else super().read_state()


class DemoTests(unittest.TestCase):
    def run_case(self, **kwargs):
        with tempfile.TemporaryDirectory() as directory:
            with RunLog(Path(directory)) as log:
                result = run_demo(log, "test", **kwargs)
            data = log.path.read_text(encoding="utf-8")
        return result, [json.loads(line) for line in data.splitlines()], data

    def test_logs_each_node_without_content(self):
        seen = []

        def propose(context, observation):
            seen.append((context.step, context.latest_observation_id, len(context.recent_verified)))
            return fixture_proposal(context, observation)

        result, events, raw = self.run_case(
            propose=propose, condition=CompletionCondition("editor", "PRIVATE-DRAFT-387")
        )
        self.assertEqual(result.status, Status.PASS)
        self.assertIsNone(result.first_issue)
        self.assertEqual([event["node"] for event in events], [*STEP_NODES, *STEP_NODES, "verify_final", "task_result"])
        self.assertEqual(seen, [(1, "test-obs-1", 0), (2, "test-obs-3", 1)])
        first_map = events[4]
        self.assertEqual(first_map["details"]["screen_point"], [320, 440])
        self.assertEqual(first_map["details"]["padding"], [0, 100, 0, 100])
        self.assertEqual(events[12]["status"], "skipped")
        self.assertEqual(events[-2]["observation_id"], "test-obs-5")
        self.assertTrue(all(event["elapsed_ms"] >= 0 and event["task_id"] == "test" for event in events))
        self.assertNotIn("PRIVATE-DRAFT-387", raw)
        self.assertNotIn("expected_text", raw)

    def test_invalid_reply_stops_before_execution_and_is_not_logged(self):
        result, events, raw = self.run_case(propose=lambda *_: "PRIVATE-RAW-PROPOSAL-27")
        self.assertEqual((result.first_issue, result.reason), ("parse", "malformed_output"))
        self.assertNotIn("PRIVATE-RAW-PROPOSAL-27", raw)
        self.assertTrue(all(event["status"] == "skipped" for event in events if event["node"] == "execute_sim"))

    def test_older_observation_is_rejected(self):
        environment = Simulation("test")

        def propose(context, observation):
            environment.observe()
            return fixture_proposal(context, observation)

        result, _, _ = self.run_case(environment=environment, propose=propose)
        self.assertEqual((result.first_issue, result.reason), ("precheck", "stale_observation"))
        self.assertIsNone(environment.read_state().focused_field)

    def test_geometry_change_during_proposal_is_rejected(self):
        for change in ({"origin": (55, 60)}, {"dpi": (144, 144)}, {"capture_size": (1400, 900)}):
            with self.subTest(change=change):
                environment = Simulation("test")

                def propose(context, observation):
                    environment.geometry = replace(environment.geometry, **change)
                    return fixture_proposal(context, observation)

                result, _, _ = self.run_case(environment=environment, propose=propose)
                self.assertEqual(result.reason, "observation_geometry_or_window_changed")
                self.assertIsNone(environment.read_state().focused_field)

    def test_task_window_cannot_change_between_steps(self):
        class ChangedTarget(Simulation):
            def observe(self):
                if self._sequence == 2:
                    self.window_id = "other-window"
                return super().observe()

        environment = ChangedTarget("test")
        result, _, _ = self.run_case(environment=environment)
        self.assertEqual((result.first_issue, result.reason), ("precheck", "task_window_changed"))
        self.assertEqual(dict(environment.read_state().fields)["editor"], "")

    def test_wrong_field_and_wrong_text_cannot_pass(self):
        for environment_type, reason in ((WrongField, "focused_field_mismatch"), (WrongText, "target_text_mismatch")):
            with self.subTest(reason=reason):
                result, _, _ = self.run_case(environment=environment_type("test"))
                self.assertEqual((result.status, result.first_issue, result.reason), (Status.FAIL, "verify_step", reason))

    def test_final_verification_reads_state_again(self):
        result, events, _ = self.run_case(environment=FinalReadChanged("test"))
        self.assertEqual((result.status, result.first_issue), (Status.FAIL, "verify_final"))
        self.assertEqual(events[-3]["status"], "pass")

    def test_missing_evidence_is_not_success(self):
        result, _, _ = self.run_case(environment=FinalReadMissing("test"))
        self.assertEqual((result.status, result.first_issue), (Status.UNKNOWN, "verify_final"))

    def test_percentiles_keep_small_and_large_samples(self):
        samples = list(range(1, 21))
        self.assertEqual((percentile(samples, 0.50), percentile(samples, 0.95)), (10, 19))
        self.assertIsNone(percentile([], 0.95))
