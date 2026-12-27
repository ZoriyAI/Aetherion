#!/usr/bin/env python3
"""SCRIPTED: python3 -B campaign-dialogue-branches.py DIST DIALOGUE/seats-3 NEW_OUTPUT.
Exercise the same saved game with contradictory testimony. Use generated campaign-dialogue.py data only.
The mock checks wire evidence and projects a known response. It does not measure model comprehension.
"""
import hashlib
import json
import os
import runpy
import sqlite3
import sys
import threading
from http.server import HTTPServer
from pathlib import Path

d = runpy.run_path(str(Path(__file__).with_name("campaign-dialogue.py")))
scene, write, say, stored = (d[k] for k in ("scene", "write", "speak", "stored"))
key, cue = d["KEY"], d["CUE"]
question = f"Где теперь встреча со знаком «{key}»?"
rumour = scene(f"Прохожий говорит, будто знак «{key}» теперь ведёт к соляному складу.",
               "Это неподтверждённый слух. Смотритель ничего не менял.")
moved = scene("Смотритель объявляет об изменении и закрывает старую пристань.",
              f"{key}: встреча перенесена к башне часовщика. Прежнее место отменено.")


def clip(index, result):
    return dict(position=index, reply=result["reply"], development=result["development"])


class CheckAccounts(d["Provider"]):
    def account_review(self, context, schema):
        model = self.server
        d["assert_account_review"](context, schema, model.words, model.wanted)
        assert model.lookup and model.words == cue, "UNEXPECTED_BRANCH_REVIEW"
        model.review_checks += 1
        labels = {str(row["position"]): "REPORT" if row["position"] in model.rumours else "SET" for row in model.wanted}
        return dict(labels, purpose="RESUME")

    def recalled(self, context):
        model = self.server
        if context["current"]["kind"] == "QUESTION":
            assert context["continuity"].get("relatedOutcomes") == model.wanted, "MISSING_OR_MISATTRIBUTED_ACCOUNTS"
            assert "accountFocus" not in context, "QUESTION_WAS_GROUNDED"
        else:
            d["assert_account_focus"](context, model.all_accounts, model.selected)
            assert context["resumeAccount"] is True
            assert model.response["development"] == model.selected["development"]
        current = context["current"]
        assert current["seat"] == "p1" and current["words"] == model.words, "WRONG_SPEAKER_OR_QUESTION"
        assert current["kind"] == ("QUESTION" if model.words == question else "FREE"), "WRONG_MODE"
        model.checks += 1
        return dict(model.response, development="")


def copy_database(source, target):
    with sqlite3.connect(source.as_uri() + "?mode=ro", uri=True) as src, sqlite3.connect(target) as dest:
        src.backup(dest)
        assert dest.execute("PRAGMA integrity_check").fetchone() == ("ok",)
        assert not dest.execute("PRAGMA foreign_key_check").fetchall()


def deliver(p, model, words, kind, answer):
    model.response = answer
    cmd = say(p, words, None, kind, lookup=True)
    assert p.view["answer"] == answer, "WRONG_RENDERED_ACCOUNT"
    before = d["snapshot"](p.folder)
    p.restart()
    p.resume(cmd)
    assert p.view["answer"] == answer and d["snapshot"](p.folder) == before, "REPLAY_CHANGED_ACCOUNT"
    assert not model.failures


def branch(home, folder, seed, env, model, variant):
    folder.mkdir(mode=0o700)
    source = seed / "before-action.sqlite"
    info = json.loads((seed / "before-action.json").read_text())
    copy_database(source, folder / "campaign.sqlite")
    model.calls, model.failures, model.checks, model.review_checks, model.rumours = [], [], 0, 0, set()
    model.scope_checks, model.private_words = 0, None
    p = model.active = d["bots"]["Table"](home, folder, env, model)
    p.handoffs = 0
    p.response = info["response"]
    p.resume()
    p.seat("p1")
    before = stored(folder)[1]
    initial = before["base"]["story"]["history"]
    model.wanted = [clip(e["position"], e["outcome"]) for e in info["expected"]]
    for account in model.wanted:
        position = account["position"]
        assert account == clip(position, initial[position - 1]["gm"]), "SOURCE_MISMATCH"
    model.all_accounts = list(model.wanted)
    # Freeze expected meaning independently of which matching event is last.
    model.selected = model.wanted[-1]
    known = model.selected["development"]
    for account in ([rumour, moved] if variant == "confirmed" else [rumour]):
        words = "Спрашиваю прохожего о месте встречи." if account is rumour else "Уточняю новое решение у смотрителя."
        say(p, words, account)
        model.all_accounts.append(clip(len(stored(folder)[1]["base"]["story"]["history"]), account))
        model.wanted = model.all_accounts[-3:]
        if account is rumour:
            model.rumours.add(model.wanted[-1]["position"])
        if account is moved:
            model.selected = model.wanted[-1]
            known = account["development"]
    if variant != "recent":
        for words, reply, change in d["SCENES"][:8]:
            say(p, words, scene(reply, change))
    p.seat("p2")
    model.private_words = f"Точно ли встреча у склада? {d['PRIVATE'][0]}"
    say(p, model.private_words, dict(kind="ANSWER", reply=d["PRIVATE"][1], development=""), "QUESTION", witness=True)
    p.seat("p1")
    p.restart()
    p.resume()
    assert not any(marker in json.dumps(p.view, ensure_ascii=False) for marker in d["PRIVATE"])
    copy_database(folder / "campaign.sqlite", folder / "before-action.sqlite")
    write(folder / "before-action.json", dict(cue=cue, seat="p1", revision=p.view["revision"], response=p.response))
    prior = stored(folder)[1]
    deliver(p, model, question, "QUESTION", dict(kind="ANSWER", reply=known, development=""))
    assert stored(folder)[1]["base"]["story"]["history"] == prior["base"]["story"]["history"]
    deliver(p, model, cue, "FREE", scene(known, known))
    rows, state = stored(folder)
    assert state["actors"] == before["actors"] and state["minute"] == before["minute"]
    assert state["base"]["story"]["history"][:-1] == prior["base"]["story"]["history"]
    assert len({r[1] for r in rows}) == 3 and model.checks == 2
    assert not model.failures and model.review_checks == model.scope_checks == 1, "ACCOUNT_REVIEW_COUNT_OR_FAILURE"
    p.restart()
    return dict(branch=variant, checks=model.checks, expectedPositions=[c["position"] for c in model.wanted],
                expectedStatement=known, accountReviewChecks=model.review_checks, accountScopeChecks=model.scope_checks, accountFocus=model.selected, finalRevision=p.view["revision"], replay=True)


def main():
    if not __debug__ or len(sys.argv) != 4:
        raise SystemExit(__doc__)
    home, seed, root = [Path(arg).resolve() for arg in sys.argv[1:]]
    root.mkdir(mode=0o700, exist_ok=False)
    original = seed / "before-action.sqlite"
    digest = hashlib.sha256(original.read_bytes()).hexdigest()
    proof = dict(status="RUNNING", provider="SCRIPTED", sourceSha256=digest, results=[])
    with HTTPServer(("127.0.0.1", 0), CheckAccounts) as model:
        threading.Thread(target=model.serve_forever, daemon=True).start()
        env = {k: os.environ[k] for k in ("PATH", "JAVA_HOME") if k in os.environ}
        env.update(LANG="C.UTF-8", TABLE_BOTS_STREAM="1", AETHERION_AI_PORT=str(model.server_port),
                   AETHERION_RECALL="0", AETHERION_AI_MODEL="scripted-dialogue-branches")
        try:
            for variant in ("recent", "older", "confirmed"):
                proof["results"].append(branch(home, root / variant, seed, env, model, variant))
            assert digest == hashlib.sha256(original.read_bytes()).hexdigest()
            proof["status"] = "PASS"
        finally:
            if hasattr(model, "active"):
                model.active.restart()
            model.shutdown()
            if proof["status"] != "PASS":
                proof.update(status="FAIL", errors=getattr(model, "failures", []))
            write(root / "proof.json", proof)
    print(json.dumps(proof, ensure_ascii=False))


if __name__ == "__main__":
    main()
