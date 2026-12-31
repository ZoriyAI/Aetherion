#!/usr/bin/env python3
"""Three synthetic players, real loopback Architect and GM, packed JVM and fresh SQLite.

python3 -B campaign-three-live.py DIST NEW_OUTPUT [--own-goal [PREMISE.txt] | --long-recap [PREMISE.txt] | --jev]
--long-recap uses three lengthy declarations, reopens the game and asks about actions and results.
The optional UTF-8 premise replaces the setting for the same six refusals and free play.
Keep sand for drawing and the weaver Савва for the scripted follow-up. Use synthetic data.
Set AETHERION_AI_PORT and AETHERION_AI_MODEL. Review the actual prose in review.jsonl.
--jev explicitly permits sending two synthetic direct addresses to OpenRouter through
the production adapter. Set AETHERION_JEV_CONFIG to an absolute private resolved profile.
Runs without --jev do not inherit the provider configuration.
This checks choices, persistence and votes. It cannot certify narration or device usability.
"""
import hashlib
import json
import os
import re
import runpy
import sqlite3
import sys
from collections import Counter
from pathlib import Path
from types import SimpleNamespace

live = runpy.run_path(str(Path(__file__).with_name("campaign-table-live.py")))
growth = runpy.run_path(str(Path(__file__).with_name("campaign-growth.py")))
bots, metrics, stored = (live[k] for k in ("bots", "metrics", "stored"))
HEROES = {"p1": ("Нина", "BARBARIAN"), "p2": ("Тимур", "ROGUE"), "p3": ("Даша", "CLERIC")}
WORLD = (
    "Небольшой город на сваях в устье реки. На рассвете прилив отступил и открыл мостовую "
    "давно затопленной улицы. На сухом причале стоят трое героев и смотрительница маяка Ульяна. "
    "У неё в руках связка медных ключей. Вдали звонит затопленная колокольня. "
    "Встречаем утро вместе, у каждого свой выбор. Никто ещё не спускался с причала."
)
TURNS = (
    ("p1", "DECLINE", "Я пока не берусь за предложенное дело. Остаюсь на причале."),
    ("p2", "FREE", "Поднимаю ладонь в знак приветствия и спрашиваю смотрительницу, давно ли она здесь служит."),
    ("p3", "QUESTION", "Что нам уже видно с причала и кто рядом с нами?"),
    ("p3", "FREE", "Говорю товарищам, что хочу услышать звон ещё раз. Стою спокойно и слушаю."),
    ("p1", "QUESTION", "Где мы остановились? От чего я отказалась и что решили за меня остальные?"),
    ("p2", "FREE", "Говорю вслух, что пока останусь на причале и не пойду на мостовую."),
    ("p1", "FREE", "Здороваюсь с Ульяной и прошу рассказать, зачем ей столько ключей."),
)

OTHER_WORLD = (
    "Город внутри пустой горы. Дома подвешены к своду на канатах. Свет здесь дают грибы. "
    "На общей площадке есть сухой песок, пространство для рисунка, лавки и печь. "
    "У печи сидит пожилой ткач Савва. Свободный вечер. У людей есть собственные дела."
)
OWN_GOAL = tuple(
    (seat, "DECLINE", words, offer)
    for seat in HEROES
    for offer, words in (("CENTRAL", "В это дело не вступаю."), ("SIDE", "Этим делом тоже заниматься не буду."))
) + (
    ("p1", "FREE", "Я хочу научить соседей новой игре. Пальцем черчу на песке три кольца, одно внутри другого."),
    ("p2", "FREE", "Объясняю товарищам правило своей игры: нужно угадать, какое кольцо я выберу. Жду их реакции."),
    ("p3", "FREE", "Отвечаю товарищам вслух: я выбираю внутреннее кольцо."),
    ("p1", "QUESTION", "Что мы затеяли сами и что успели сделать до перерыва?"),
    ("p2", "FREE", "Я сообщаю Даше, что она угадала, и прошу Савву придумать для нашей игры своё правило."),
)


LONG_RECAP = OWN_GOAL[:6] + (
    ("p1", "FREE", "Предлагаю соседям попробовать игру с тремя кольцами. На свободном участке сухого песка медленно провожу пальцем три круга, один внутри другого. Жду отклика."),
    ("p2", "FREE", "Не касаясь рисунка, указываю на три кольца. Объясняю товарищам первое правило: нужно угадать, какое из трёх колец я выберу. Жду их ответа."),
    ("p3", "FREE", "Вслух отвечаю Тимуру, что выбираю внутреннее кольцо, самое маленькое из трёх на песке. Показываю на него пальцем, стараясь не нарушить рисунок."),
    ("p1", "QUESTION", "Что каждый из нас заявил перед перерывом и что в итоге на самом деле произошло после каждой заявки?"),
    OWN_GOAL[-1],
)


def jev_calls(folder):
    return [line for path in sorted(folder.glob("jvm-stream-*.stderr"))
            for line in path.read_text().splitlines() if line.startswith("JEV_METRIC ")]


def reopen(p, cmd=None):
    before = stored(p.folder), metrics(p.folder), jev_calls(p.folder)
    p.restart()
    p.resume(cmd)
    assert before == (stored(p.folder), metrics(p.folder), jev_calls(p.folder)), "replay changed the world or called a model"


def join(p, premise):
    p.handoffs = 0
    heroes = [dict(seat=seat, character=name, basis=basis, skin=None) for seat, (name, basis) in HEROES.items()]
    p.step("CREATE", starter="p1", heroes=heroes, premise=premise, worldTerms={"locale": "RU", "names": {}})
    assert p.view["phase"] == "DRAFT"
    p.step("ACCEPT")
    for seat, (_, basis) in HEROES.items():
        p.seat(seat)
        sheet = dict(bots["SHEET"], classSkills=growth["CLASS_SKILLS"][basis], armor=None, shield=False,
                     order="PROTECTOR" if basis == "CLERIC" else "NONE",
                     expertise=["PERCEPTION", "INVESTIGATION"] if basis == "ROGUE" else [])
        if p.view["spellOptions"]:
            sheet["spells"] = [p.view["spellOptions"][0]]
        p.step("SHEET", **sheet)
    assert len(stored(p.folder)[1]["actors"]) == 3


def turn(p, log, decisions, seat, kind, words, thread=None):
    p.seat(seat)
    if kind == "DECLINE":
        thread = thread or "CENTRAL"
        decisions.setdefault(seat, {})[thread] = kind
    cmd = p.say(words, kind, thread)
    view = p.view
    print(json.dumps(dict(seat=seat, kind=kind, rev=view["revision"], words=words,
                          answer=view.get("answer"), decisions=view.get("decisions"),
                          place=view.get("world", {}).get("place")), ensure_ascii=False), file=log, flush=True)
    assert view["decisions"] == decisions, "A choice must belong to exactly one player and one offer"
    if view.get("plan"):
        reopen(p, cmd)
        cmd = p.step("ROLL")
    if p.view.get("pending") or p.view.get("activity"):
        raise RuntimeError("Open decision. Review the last turn. The probe will not guess a player response.")
    p.resume(cmd)
    return cmd


def refusal_observations(review):
    """Flag repeated delivery within a streak. Never treat lexical variety as semantic acceptance."""
    samples = []
    for row in map(json.loads, review.read_text(encoding="utf-8").splitlines()):
        if row.get("kind") != "DECLINE":
            continue
        answer = row["answer"]
        assert answer["kind"] == "SCENE"
        reply, detail = (re.findall(r"\w+", answer[field].casefold()) for field in ("reply", "development"))
        assert reply and detail
        samples.append((reply, detail))
    starts = Counter(reply[0] for reply, _ in samples)
    phrases = Counter()
    for reply, detail in samples:
        phrases.update({tuple(words[i:i + 4]) for words in (reply, detail) for i in range(len(words) - 3)})
    return dict(observations=len(samples), mostCommonOpenerCount=max(starts.values(), default=0),
                repeatedFourWordPhrases=sum(count > 1 for count in phrases.values()),
                maxWords=max((len(reply) + len(detail) for reply, detail in samples), default=0))


def pass_vote(p):
    assert p.view == dict(phase="HANDOFF", revision=p.view["revision"], seat=p.view["seat"])
    reopen(p)
    p.step("REVEAL")
    p.handoffs += 1


def decline_first_ending(p):
    before = stored(p.folder)[1]
    p.step("FINALE", decision="PROPOSE")
    first = p.view["seat"]
    p.step("FINALE", decision="SIGN", words="Я готова завершить вечер.")
    pass_vote(p)
    second = p.view["seat"]
    assert first != second and p.view["finale"]["signed"] == [first]
    reopen(p, p.step("FINALE", decision="DECLINE"))
    assert p.view["seat"] == second and p.view.get("finale") is None and p.view["canFinish"]
    after = stored(p.folder)[1]
    assert (before["actors"], before["minute"], before["base"]["story"]) == (
        after["actors"], after["minute"], after["base"]["story"])
    return second


def close(p, memories):
    assert p.view["canFinish"]
    p.step("FINALE", decision="PROPOSE")
    votes, signatures = [], []
    for i in range(3):
        seat = p.view["seat"]
        assert seat not in votes and p.view["finale"]["signed"] == votes
        assert p.view["finale"]["words"] == signatures
        votes.append(seat)
        text = memories[seat]
        signatures.append(dict(seat=seat, text=text))
        cmd = p.step("FINALE", decision="SIGN", words=text)
        if i < 2:
            pass_vote(p)
    assert set(votes) == set(HEROES) and p.view["finale"]["stage"] == "CLOSED"
    reopen(p, cmd)
    assert p.view["finale"]["stage"] == "CLOSED"
    assert p.view["finale"]["words"] == signatures and p.view["finale"]["signed"] == votes
    return votes


def main():
    options = sys.argv[3:]
    independent = bool(options) and options[0] in ("--own-goal", "--long-recap")
    custom = len(options) == 2 and independent and not options[1].startswith("-")
    if not __debug__ or len(sys.argv) < 3 or (not custom and options not in ([], ["--own-goal"], ["--long-recap"], ["--jev"])):
        raise SystemExit(__doc__)
    home, out = (Path(arg).resolve() for arg in sys.argv[1:3])
    long_recap = options[:1] == ["--long-recap"]
    jev = options == ["--jev"]
    premise, turns, pause = (OTHER_WORLD, OWN_GOAL, 8) if independent else (WORLD, TURNS, 3)
    if long_recap:
        turns = LONG_RECAP
    if custom:
        premise = Path(options[1]).read_text(encoding="utf-8").strip()
        if not premise:
            raise SystemExit("Empty premise")
    memories = ({"p1": "Мы придумали игру.", "p2": "Я запомню ответ Даши.", "p3": "Я выбрала внутреннее кольцо."}
                if independent else {"p1": "Запомню этот рассвет.", "p2": "Мне запомнились ключи.", "p3": "Я запомню голос колокола."})
    env = {k: os.environ[k] for k in ("JAVA_HOME", "PATH", "AETHERION_AI_PORT", "AETHERION_AI_MODEL",
                                      "AETHERION_AI_KEY_FILE") if k in os.environ}
    assert 1 <= int(env["AETHERION_AI_PORT"]) <= 65535 and env["AETHERION_AI_MODEL"].strip()
    if jev:
        profile = Path(os.environ["AETHERION_JEV_CONFIG"])
        assert profile.is_absolute() and profile.is_file()
        env["AETHERION_JEV_CONFIG"] = str(profile)
    env.update(LANG="C.UTF-8", LC_ALL="C.UTF-8", TABLE_BOTS_STREAM="1", AETHERION_STORY_METRICS="1",
               AETHERION_RECALL=os.environ.get("AETHERION_RECALL", "1"))
    out.mkdir(mode=0o700)
    p = bots["Table"](home, out, env, SimpleNamespace(calls=[]), stream_timeout_seconds=360)
    result = dict(status="INCOMPLETE", scope="PACKAGED_JVM_STREAM", players="SCRIPTED", provider="CONFIGURED_LOOPBACK",
                  model=env["AETHERION_AI_MODEL"], semanticReview="REQUIRED", humanAcceptance=False)
    try:
        join(p, premise)
        if jev:
            person = p.view["world"]["person"]
            turns = list(turns)
            turns[1] = ("p2", "FREE", f"{person}, хочу обсудить, что вам сейчас нужно. Пока ничего не обещаю.")
            turns[-1] = ("p1", "FREE", f"{person}, я от своего решения не отступаю. Какая у вас есть другая возможность?")
        decisions = {}
        with (out / "review.jsonl").open("x", encoding="utf-8") as log:
            print(json.dumps(dict(opening=p.view["world"]), ensure_ascii=False), file=log)
            for i, data in enumerate(turns):
                cmd = turn(p, log, decisions, *data)
                if i == pause:
                    reopen(p, cmd)
                    reopen(p, p.step("CONTINUE"))
                    assert p.view["decisions"] == decisions
        result["choices"] = decisions
        if independent:
            result["refusalDelivery"] = refusal_observations(out / "review.jsonl")
            assert result["refusalDelivery"]["observations"] == len(HEROES) * 2
        result["scenario"] = options[0][2:] if independent else "pier"
        result["declinedBy"] = decline_first_ending(p)
        result["votes"] = close(p, memories)
        rows, state = stored(out)
        assert len({row[0] for row in rows}) == 1 and len({row[1] for row in rows}) == 2
        assert [row[2:6] for row in rows] == p.events
        assert state["base"]["story"]["group"]["premise"] == premise
        assert {"ARCHITECT", "GM"} <= {m["role"] for m in metrics(out) if m["completed"]}
        calls = jev_calls(out)
        result["jevAttempts"] = len(calls)
        result["jevResponses"] = sum("outcome=success " in c for c in calls)
        if jev:
            assert 1 <= len(calls) <= 2, "Check eligibility, adapter wiring and receipt replay"
        else:
            assert not calls, "Unexpected Jev call without opt-in"
        connection = sqlite3.connect((out / "campaign.sqlite").as_uri() + "?mode=ro", uri=True)
        try:
            assert connection.execute("PRAGMA integrity_check").fetchall() == [("ok",)]
            assert connection.execute("PRAGMA foreign_key_check").fetchall() == []
        finally:
            connection.close()
        result.update(status="PROTOCOL_PASS", events=len(rows), handoffs=p.handoffs, sessions=2, seats=3,
                      gameId=rows[0][0], finale="CLOSED",
                      reviewSha256=hashlib.sha256((out / "review.jsonl").read_bytes()).hexdigest(),
                      jars={p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted((home / "lib").glob("*.jar"))})
    finally:
        p.restart()
        result["metrics"] = metrics(out)
        (out / "proof.json").write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        print(result["status"])


if __name__ == "__main__":
    main()
