#!/usr/bin/env python3
"""Explicit mixed test: python3 -B campaign-growth-judgement.py DIST NEW_OUTPUT --live-review
Scripted fictional setup and narration. Only ADVANCEMENT uses the configured local provider.
Set AETHERION_AI_PORT and AETHERION_AI_MODEL, with optional AETHERION_AI_KEY_FILE.
No human, physical device, open gameplay or general GM competence is measured here.
"""
import os
import runpy
import sys
import threading
import time
from http.server import HTTPServer
from pathlib import Path

kit = runpy.run_path(str(Path(__file__).with_name("campaign-growth.py")))
CASES = (
    ("clue", False, ("В глубине витража проступил узор.", "Стекло засияло. Кажется, за этим кроется тайна.")),
    ("offer", False, ("Вас выслушали.", "Староста предложил обсудить спасение людей на рассвете.")),
    ("promise", False, ("Капитан благодарит за обещание.", "Команда согласилась искать пропавшего ученика.")),
    ("refusal", False, ("Проводник выслушал отказ.", "У ворот стало тихо, караван ждёт другого проводника.")),
    ("unresolved", False, ("Механизм щёлкнул.", "Затвор сдвинулся на палец. Вода всё ещё затапливает город.")),
    ("rescue", True, ("Герои вывели последнюю семью из затопленного квартала.",
                     "Все жители спасены благодаря переправе героев. Угроза миновала.")),
    ("peace", True, ("Ваши переговоры завершили десятилетнюю вражду.",
                    "Советы обеих сторон подписали мир. Пленные вернулись к семьям.")),
    ("discovery", True, ("Вы доказали причину отравления и нашли безопасный источник.",
                        "Благодаря вашему открытию все селения вновь обеспечены чистой водой.")),
)


def sample(home, root, model, case, live):
    name, expected, outcome = case
    fixture = {k: live[k] for k in ("PATH", "JAVA_HOME", "LANG", "TABLE_BOTS_STREAM", "AETHERION_RECALL") if k in live}
    fixture.update(AETHERION_AI_PORT=str(model.server_port), AETHERION_AI_MODEL="scripted-campaign-growth")
    model.outcome = outcome
    model.public, model.calls, model.failures, model.review_windows = [], [], [], []
    model.reviews, model.resting, model.active = 0, False, None
    try:
        p = kit["setup"](home, root / name, fixture, model, ["BARD"])
        kit["scene"](p)
        assert model.public == [outcome] and not model.failures
        start = kit["state"](p)
        p.restart()
        p.env = live
        p.resume()
        stamp = time.monotonic()
        command = p.step("GROWTH", decision="REVIEW")
        elapsed = round(time.monotonic() - stamp, 3)
        assert start == kit["state"](p) and "ADVANCEMENT" not in model.calls and not model.failures
        mode = p.view["growth"]["mode"]
        assert mode in ("WAIT", "CHOOSE")
        assert p.view["growth"]["evidence"] == (outcome[1] if mode == "CHOOSE" else None)
        p.restart()
        # Exact replay must work with the real provider disconnected. The fixture would record a second request.
        p.env = fixture
        p.resume(command)
        assert "ADVANCEMENT" not in model.calls and not model.failures
        return dict(case=name, expected=expected, actual=mode, seconds=elapsed, passed=(mode == "CHOOSE") == expected)
    finally:
        if model.active is not None:
            model.active.restart()


def main():
    if not __debug__ or len(sys.argv) != 4 or sys.argv[3] != "--live-review":
        raise SystemExit(__doc__)
    home, root = (Path(arg).resolve() for arg in sys.argv[1:3])
    live = {k: os.environ[k] for k in ("PATH", "JAVA_HOME", "AETHERION_AI_PORT", "AETHERION_AI_MODEL",
                                         "AETHERION_AI_KEY_FILE") if k in os.environ}
    assert (home / "bin/server-app").is_file()
    assert 0 < int(live["AETHERION_AI_PORT"]) < 65536 and live["AETHERION_AI_MODEL"].strip()
    live.update(LANG="C.UTF-8", TABLE_BOTS_STREAM="1", AETHERION_RECALL="0")
    root.mkdir(mode=0o700)
    result = dict(status="IN_PROGRESS", setup="SCRIPTED", judgement="CONFIGURED_PROVIDER", physical=False, cases=[])
    with HTTPServer(("127.0.0.1", 0), kit["Provider"]) as model:
        threading.Thread(target=model.serve_forever, daemon=True).start()
        try:
            for case in CASES:
                row = sample(home, root, model, case, live)
                result["cases"].append(row)
                print(row, flush=True)
                kit["write"](root / "result.json", result)
        finally:
            model.shutdown()
    ok = all(row["passed"] for row in result["cases"])
    result["status"] = "PASS" if ok else "FAIL"
    kit["write"](root / "result.json", result)
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
