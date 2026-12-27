"""Replay the same 25 checks over the phone's framed JVM transport. No network AI or fixed dice.

Usage: python3 -B campaign-tides-stream.py DIST NEW_OUTPUT
Keep each result, including missing random triggers. Use campaign-tides.py separately for fresh JVM per command.
"""
import json
import os
import runpy
import sys
import threading
from http.server import HTTPServer
from pathlib import Path

here = Path(__file__).parent
tides = runpy.run_path(str(here / "campaign-tides.py"))
Table = runpy.run_path(str(here / "campaign-table-bots.py"))["Table"]


class StreamTides(tides["Tides"]):
    def __init__(self, home, root, env, model):
        super().__init__(home, root, env, model)
        self.transport = Table(home, root, env, model)
        self.report = {}

    def call(self, payload, expected=200):
        return self.transport.call(payload, expected)

    def resume(self, replay=None):
        # Read the personal receipt in a fresh process, not the process that just answered.
        if replay and replay.get("input", {}).get("line", {}).get("words") == tides["HIRE_QUESTION"]:
            self.transport.restart()
        super().resume(replay)

    def mark(self, step, status, result):
        if step == 19:
            self.transport.restart()
            self.resume()
        super().mark(step, status, result)


def main():
    if not __debug__ or len(sys.argv) != 3:
        raise SystemExit("Usage: python3 -B campaign-tides-stream.py DIST NEW_OUTPUT")
    home, root = map(lambda arg: Path(arg).resolve(), sys.argv[1:])
    root.mkdir(mode=0o700, exist_ok=False)
    with HTTPServer(("127.0.0.1", 0), tides["Provider"]) as model:
        model.calls, model.place_memory, model.witness_reviews = [], [], []
        env = {k: v for k, v in os.environ.items() if not k.startswith("AETHERION_")}
        env.update(AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-tides",
                   AETHERION_STORY_METRICS="1", AETHERION_RECALL="0", TABLE_BOTS_STREAM="1")
        p = StreamTides(home, root, env, model)
        threading.Thread(target=model.serve_forever, daemon=True).start()
        try:
            tides["first"](p)
            tides["conflict"](p)
            p.transport.restart()
            tides["second"](p)
        finally:
            model.shutdown()
            p.transport.restart()
        samples = [line for path in sorted(root.glob("jvm-stream-*.stderr"))
                   for line in path.read_text().splitlines() if line.startswith("STORY_METRICS ")]
        assert len(samples) == len(model.calls)
        assert p.transport.process_count >= 4
        assert sorted(p.report) == list(range(1, 26))
        steps = [{k: row[k] for k in ("step", "status", "revision", "calls", "result")}
                 for _, row in sorted(p.report.items())]
        data = dict(provider="SCRIPTED", playerController="SCRIPTED", scope="PACKAGED_JVM_STREAM",
                    processes=p.transport.process_count, steps=steps, calls=len(samples))
        (root / "stream-report.json").write_text(json.dumps(data, indent=2) + "\n")
        print("Passed", sum(step["status"] == "PASS" for step in steps), "of", len(steps),
              "steps in", p.transport.process_count, "JVMs")


if __name__ == "__main__":
    main()
