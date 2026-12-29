"""Offline stream-budget and live-verifier reporting checks; no JVM or model."""
import io
import json
import runpy
import struct
import subprocess
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import MagicMock, Mock, patch


HERE = Path(__file__).parent
bots = runpy.run_path(str(HERE / "campaign-table-bots.py"))
live = runpy.run_path(str(HERE / "campaign-personal-choice.py"))
Table = bots["Table"]


class ClockedStream:
    def __init__(self, events):
        self.now = 0.0
        self.events = list(events)
        self.available = bytearray()
        self.waits = []

    def select(self, readers, _writers, _errors, timeout):
        self.waits.append(timeout)
        if self.available:
            return readers, [], []
        if self.events and self.events[0][0] <= self.now + timeout:
            self.now, data = self.events.pop(0)
            self.available.extend(data)
            return readers, [], []
        self.now += timeout
        return [], [], []

    def read(self, _fd, size):
        data = bytes(self.available[:size])
        del self.available[:size]
        return data


def response_events(header_at, body_at, *, sequence=1, size=None, status=200):
    body = json.dumps(dict(status=status, view=None)).encode()
    header = struct.pack(">II", sequence, len(body) if size is None else size)
    return [(header_at, header), (body_at, body)]


class CampaignStreamTimeoutTest(unittest.TestCase):
    def call_stream(self, events, budget=None, expected=200):
        table = Table(Path("unused"), Path("unused"), {"TABLE_BOTS_STREAM": "1"}, None,
                      **({} if budget is None else {"stream_timeout_seconds": budget}))
        table.process = SimpleNamespace(stdin=Mock(), stdout=Mock())
        table.sequence = 0
        clock = ClockedStream(events)
        with patch.object(bots["time"], "monotonic", side_effect=lambda: clock.now), \
                patch.object(bots["select"], "select", side_effect=clock.select), \
                patch.object(bots["os"], "read", side_effect=clock.read), \
                patch.object(bots["subprocess"], "Popen", side_effect=AssertionError("no process")):
            response = table.call({"verb": "SPEAK"}, expected)
        return response, clock

    def test_russian_world_uses_the_same_compact_utf8_request_as_a_phone(self):
        payload = {"verb": "CREATE", "input": {"worldTerms": {"appearances": {
            str(index): "Свет маяка дрожит на лезвии клинка. " * 3 for index in range(120)
        }}}}
        self.assertGreater(len(json.dumps(payload).encode()), 65536)
        body = Table.request_bytes(payload)
        self.assertLess(len(body), 65536)
        self.assertIn("Свет маяка".encode(), body)
        self.assertEqual(json.loads(body), payload)
        with self.assertRaisesRegex(ValueError, "65536"):
            Table.request_bytes({"words": "ж" * 32768})

    def test_live_119_second_turn_passes_under_500_second_response_budget(self):
        response, clock = self.call_stream(response_events(65, 119), 500)
        self.assertEqual(response["status"], 200)
        self.assertEqual(clock.now, 119)
        self.assertEqual(clock.waits, [500, 435])

    def test_live_body_has_only_the_time_left_after_its_header(self):
        with self.assertRaisesRegex(AssertionError, "stream timeout"):
            self.call_stream(response_events(499, 501), 500)

    def test_live_partial_body_cannot_extend_the_total_deadline(self):
        events = response_events(100, 400)
        at, body = events.pop()
        events += [(at, body[:3]), (499, body[3:6]), (501, body[6:])]
        with self.assertRaisesRegex(AssertionError, "stream timeout"):
            self.call_stream(events, 500)

    def test_scripted_default_keeps_60_seconds_including_exact_boundary(self):
        self.assertEqual(self.call_stream(response_events(1, 59.9))[1].now, 59.9)
        for header_at, body_at in [(60, 60), (1, 60), (65, 119), (59, 118)]:
            with self.subTest(header_at=header_at, body_at=body_at), \
                    self.assertRaisesRegex(AssertionError, "stream timeout"):
                self.call_stream(response_events(header_at, body_at))

    def test_status_sequence_size_and_eof_checks_remain_enforced(self):
        self.call_stream(response_events(1, 2, status=503), expected=503)
        for events in [response_events(1, 2, sequence=2), response_events(1, 2, size=0),
                       response_events(1, 2, size=262145), response_events(1, 2, status=503),
                       [(1, b"")]]:
            with self.subTest(events=events), self.assertRaises(AssertionError):
                self.call_stream(events)

    def test_invalid_budgets_are_rejected(self):
        for budget in [0, -1, float("nan"), float("inf")]:
            with self.subTest(budget=budget), self.assertRaises(AssertionError):
                Table(None, None, {}, None, stream_timeout_seconds=budget)

    def test_non_stream_keeps_the_existing_cli_path(self):
        table = Table(None, None, {}, None)
        with patch.object(bots["Probe"], "call", return_value={"status": 200}) as call:
            self.assertEqual(table.call({}), {"status": 200})
        call.assert_called_once_with({}, 200)


class CampaignLiveReportingTest(unittest.TestCase):
    def test_speak_elapsed_excludes_replay_and_survives_request_failure(self):
        execute = live["execute"]
        for failed in [False, True]:
            clock, timings = ClockedStream([]), []
            p = SimpleNamespace(folder=Path("unused"))
            command = {"verb": "SPEAK"}

            def step(*_args, **_kwargs):
                clock.now = 119 if not failed else 500
                if failed:
                    raise AssertionError("stream timeout")
                return command

            p.step = step
            states = [([], {"base": {"receipts": []}}),
                      (["accepted"], {"base": {"receipts": ["receipt"]}})]
            with self.subTest(failed=failed), \
                    patch.dict(execute.__globals__, stored=Mock(side_effect=states), replay=Mock()), \
                    patch.object(live["time"], "monotonic", side_effect=lambda: clock.now):
                args = (p, "SPEAK", {}, [])
                inputs = dict(speech_timings=timings, line={"seat": "p1", "kind": "FREE"})
                if failed:
                    with self.assertRaisesRegex(AssertionError, "stream timeout"):
                        execute(*args, **inputs)
                else:
                    self.assertIs(execute(*args, **inputs), command)
            self.assertEqual(timings, [dict(seat="p1", kind="FREE", elapsedSeconds=clock.now,
                                           responseReceived=not failed)])

    def test_shutdown_timeout_cannot_replace_the_primary_stream_failure(self):
        sample = live["sample"]
        folder, source_folder = MagicMock(), MagicMock()
        source_folder.__truediv__.return_value.read_text.return_value = json.dumps(
            {"cue": live["PROFILES"]["meeting"]["key"]})
        process = Mock()
        process.call.side_effect = AssertionError("stream timeout")
        process.restart.side_effect = subprocess.TimeoutExpired("owned-child", 15)
        writes = []
        with patch.dict(sample.__globals__, digest=Mock(return_value="unchanged"),
                        copy_database=Mock(), Table=Mock(return_value=process),
                        write=lambda path, data: writes.append((path, data))):
            row = sample(None, folder, source_folder, "meeting", {}, "refusal", None, 500)
        self.assertEqual(row["technical"]["error"], "AssertionError: stream timeout")
        self.assertIn("TimeoutExpired", row["technical"]["shutdownError"])
        self.assertEqual(row["technical"]["status"], "FAIL")
        self.assertTrue(row["technical"]["sourceUnchanged"])
        self.assertEqual(len(writes), 2)

    def test_restart_stops_only_its_owned_child_and_preserves_shutdown_failure(self):
        for needs_kill in [False, True]:
            table = Table(None, None, {}, None)
            process = Mock()
            failure = subprocess.TimeoutExpired("owned-child", 15)
            process.wait.side_effect = [failure, failure, -9] if needs_kill else [failure, -15]
            process.poll.return_value = -9 if needs_kill else -15
            table.process, table.stderr = process, io.BytesIO()
            with self.subTest(needs_kill=needs_kill), self.assertRaises(subprocess.TimeoutExpired):
                table.restart()
            process.terminate.assert_called_once_with()
            self.assertEqual(process.kill.call_count, int(needs_kill))
            process.stdin.close.assert_called_once_with()
            process.stdout.close.assert_called_once_with()
            self.assertIsNone(table.process)
            self.assertTrue(table.stderr.closed)


if __name__ == "__main__":
    unittest.main()
