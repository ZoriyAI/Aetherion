"""Synthetic players read their phone projection and can only send a real transcript."""
import re

QUESTIONS = {
    "turn": ("Какой один ход ты делаешь сейчас? FREE означает слово герою или жителю, поступок или вопрос "
             "внутри мира. QUESTION адресован только ведущему вне игры. Его никто не слышит, "
             "житель на него не отвечает и твой герой при этом ничего не делает. "
             "Действуй по текущим обстоятельствам, учитывай уже полученные ответы. "
             "Скажи это как за столом. Одна короткая фраза по-русски, от 4 до 10 слов. "
             "Говори прямо от себя. Обращайся к собеседнику на ты или вы. "
             "Если спрашиваешь, задай сам вопрос. Если действуешь, скажи, что делаешь, в настоящем времени. "
             "Не отдавай указания за тебя спросить или предложить. Без ремарок и латиницы.",
             {"kind": ["FREE", "QUESTION"], "words": None}),
    "rephrase": ("Диктовка исказила твой замысел. Произнеси его другими простыми словами короче, "
                 "в одной фразе на русском. Скажи то же, что intended, целиком, с глаголом. "
                 "Учитывай ошибку в heard, избегай трудного слова. При неверном имени назови занятие адресата. "
                 "Сохрани смысл, отрицания и количество. Не отвечай на реплику. "
                 "Верни всю новую фразу для микрофона.", {"words": None}),
    "review": ("Сравни замысел и текст диктовки. ACCEPT только при сохранении смысла, имён, предметов, "
               "количества, намерения и адресата. Иная формулировка допустима, если смысл полностью совпадает. "
               "При сомнении или искажении смысла REPEAT. "
               "Ты не можешь редактировать текст.", {"choice": ["REPEAT", "ACCEPT"]}),
    "proposal": ("Подтверди только собственный замысел, если согласен с предложением.",
                 {"choice": ["CONFIRM", "CANCEL"]}),
    "walk": ("На твоём экране предложение пройти в другое место всей группой. "
             "Изучи направление, расстояние, время и свою текущую цель. "
             "CONFIRM — я согласен идти вместе. CANCEL — я хочу остаться. "
             "Первый запрос сам по себе не означает согласия. Решай только за себя.",
             {"choice": ["CONFIRM", "CANCEL"]}),
    "restart": ("Три записи не подошли. Ведущий ничего не получил. Сам реши, закончить попытку "
                "(STOP, words пусто) или убрать черновик и продиктовать заново (REDICTATE). "
                "В этом случае в words скажи от первого лица новую короткую фразу, до восьми простых слов, "
                "с тем же типом обращения. Можешь передумать, но не придумывай ответ за другого.",
                {"choice": ["REDICTATE", "STOP"], "words": None}),
    "clarify": ("Ведущий уточняет твоё действие. Либо откажись от заявки (CANCEL), либо "
                "коротко ответь на вопрос (EXPLAIN, по-русски в words).",
                {"choice": ["EXPLAIN", "CANCEL"], "words": None}),
    "decision": ("Оцени прошедшие события со стороны своего героя. Выбери, чего лично хочешь сейчас. "
                 "CONTINUE — продолжить игру, PAUSE — сохранить её до следующего вечера, "
                 "PROPOSE — предложить завершить историю на уже случившемся. "
                 "sharedTurnsRemaining — сколько ещё ходов на всех до конца встречи. "
                 "Это не развязка. Если нужен ещё вечер, история может остаться открытой. "
                 "Не решай за другого участника. Не выдумывай развязку. "
                 "После выбора в reason коротко поясни его на основе уже известного.",
                 {"choice": ["CONTINUE", "PAUSE", "PROPOSE"], "reason": None}),
    "confirm": ("Прочитай общую память на экране и реши, хочешь ли лично завершить историю здесь. "
                "SIGN — моё согласие, DECLINE — отказ, в том числе если хочешь лишь прерваться. "
                "Не считай чужую подпись обязательством. При согласии можешь оставить свои короткие "
                "публичные слова на русском, до 120 знаков без новых событий. Иначе оставь words пустыми.",
                {"choice": ["DECLINE", "SIGN"], "words": None}),
}


def project(view, seat):
    """Read the revealed projection afresh, including after a restart. Never load a save for the model."""
    if view.get("phase") != "PLAY" or view.get("seat") != seat or "finale" in view:
        raise ValueError("No personal screen for this seat")
    company = view["company"]
    hero = next(h for h in company["heroes"] if h["seat"] == seat)
    keys = ("seat", "people", "world", "recent", "minute", "decisions", "answer",
            "pending", "lastRoll", "growth", "runtime", "continuity", "stats")
    return dict({k: view[k] for k in keys if k in view and view[k] is not None},
                me=hero, premise=company.get("premise"),
                identity=company["worldTerms"]["portraits"][hero["basis"]])


def tokens(line):
    return re.findall(r"\w+", line.casefold().replace("ё", "е"))


def russian_line(line):
    """Only the synthetic RU speaker is constrained. Real player text is never filtered here."""
    letters = [c for c in line if c.isalpha()]
    return bool(letters) and all("а" <= c <= "я" or c == "ё" for c in "".join(letters).lower())


PROTECTED = frozenset((
    "не нет ни без никогда нельзя ноль один одна одно одного одной два две двух три трех четыре четырех "
    "пять пяти шесть шести семь семи восемь восьми девять девяти десять десяти сто тысяча"
).split())


def critical(words):
    return [w for w in words if w in PROTECTED or w.isnumeric()]


def dictate(source, hear, vote, record, rephrase=None, restart=None, repeat_verbatim=False):
    try:
        return _record_draft(source, hear, vote, record, rephrase, 0, repeat_verbatim)
    except UnclearSpeech as rejected:
        if not restart:
            raise
        change = restart(dict(draft=source, heard=rejected.last))
        new = " ".join(change["words"].split())
        if change["choice"] != "REDICTATE" or not russian_line(new) or len(new) > 160 or not new.isprintable():
            raise
    record(draftDiscarded=True)
    return _record_draft(new, hear, vote, record, rephrase, 3, repeat_verbatim)


class UnclearSpeech(RuntimeError):
    def __init__(self, last):
        super().__init__("UNCLEAR_SPEECH")
        self.last = last


def _record_draft(source, hear, vote, record, rephrase, offset, repeat_verbatim):
    first = source
    original = expected = tokens(source)
    if not russian_line(source) or len(source) > 400 or not source.isprintable():
        raise ValueError("INVALID_SYNTHETIC_UTTERANCE")
    for attempt in range(1, 4):
        text = hear(source, attempt + offset).strip()
        actual = tokens(text)
        choice = "REPEAT"
        if actual and len(text) <= 400 and text.isprintable() and critical(actual) == critical(expected):
            if actual == original:
                choice = "EXACT"
            else:
                choice = vote(dict(intended=first, heard=text))
                if choice not in ("REPEAT", "ACCEPT"):
                    raise ValueError("INVALID_REVIEW")
        record(recording=attempt + offset, firstIntent=first, intended=source, recognized=text, review=choice)
        if choice != "REPEAT":
            return text, actual == expected
        if attempt < 3 and rephrase and (attempt != 1 or not repeat_verbatim):
            candidate = " ".join(rephrase(dict(intended=first, lastAttempt=source, heard=text)).split())
            revised = tokens(candidate)
            if (russian_line(candidate) and len(revised) >= min(3, len(original)) and len(candidate) <= 160
                    and candidate.isprintable() and critical(original) == critical(revised)):
                source, expected = candidate, revised
    raise UnclearSpeech(text)


def walk(table, ask, record, replay):
    """The next player may refuse even when the speaker has confirmed."""
    route = table.view["activity"]
    start = table.view["minute"]
    starter = table.view["seat"]
    assert route["kind"] == "WALK" and route["starter"] == starter
    assert route["from"] == table.view["world"]["place"] and route["to"] != route["from"]
    assert route.get("pace") in ("SLOW", "NORMAL", "FAST")
    assert type(route.get("feet")) is int and route["feet"] > 0
    assert type(route.get("minutes")) is int and route["minutes"] >= 0
    assert type(route.get("seconds")) is int and 0 <= route["seconds"] < 60
    # Kotlin owns speed and distance. Audit settlement from the duration shown to every voter.
    duration = route["minutes"] * 60 + route["seconds"]
    assert duration > 0
    order = [starter] + [h["seat"] for h in table.view["company"]["heroes"] if h["seat"] != starter]
    for index, seat in enumerate(order):
        state = project(table.view, seat)
        assert table.view["activity"] == route and table.view["minute"] == start
        assert table.view["world"]["place"] == route["from"]
        if index:
            assert not state.get("pending")
        choice = ask(seat, "walk", dict(state, route=route))["choice"]
        assert choice in ("CONFIRM", "CANCEL")
        command = table.step(choice)
        replay(command)
        record(seat=seat, travelVote=choice, revision=table.view["revision"])
        last = choice == "CANCEL" or index == len(order)-1
        next_seat = starter if last else order[index+1]
        if next_seat != seat:
            assert table.view == dict(phase="HANDOFF", seat=next_seat, revision=table.view["revision"])
            table.handoffs += 1
            command = table.step("REVEAL")
            replay(command)
        assert table.view["phase"] == "PLAY" and table.view["seat"] == next_seat
        if last:
            break
    arrived = choice == "CONFIRM"
    assert not table.view.get("activity") and not table.view.get("pending")
    # The spoken table starts at CREATE. No clock remainder is sent to a player during handoff.
    previous = getattr(table, "travel_seconds", 0)
    elapsed, carry = divmod(previous + (duration if arrived else 0), 60)
    assert table.view["minute"] == start + elapsed
    table.travel_seconds = carry
    assert table.view["world"]["place"] == route["to" if arrived else "from"]
    record(travelled=arrived, minutes=table.view["minute"]-start, revision=table.view["revision"])
    return command


def ending(table, ask, record, replay, voice, dictate_words):
    """One proposal, then one independent choice on each real CLOSE view. No automatic signatures."""
    seat = table.view["seat"]
    decision = ask(seat, "decision", project(table.view, seat))
    record(decision=decision, seat=seat, revision=table.view["revision"])
    if decision["choice"] in ("PAUSE", "CONTINUE"):
        return decision["choice"]
    assert decision["choice"] == "PROPOSE"
    replay(table.step("FINALE", decision="PROPOSE"))
    seen = []
    while True:
        seat = table.view["seat"]
        screen = table.view["finale"]
        assert screen["stage"] == "CLOSE" and screen["signed"] == seen and seat not in seen
        assert voice()["parts"] == 0
        reply = ask(seat, "confirm", dict(seat=seat, finale=screen))
        choice = reply["choice"]
        assert choice in ("DECLINE", "SIGN")
        public = ""
        if choice == "SIGN" and reply["words"].strip():
            public = dictate_words(seat, reply["words"].strip())
            assert 0 < len(public.encode("utf-16-le")) // 2 <= 200
        command = table.step("FINALE", decision=choice, **({"words": public} if choice == "SIGN" else {}))
        replay(command)
        record(seat=seat, confirmation=choice, words=public, revision=table.view["revision"])
        if choice == "DECLINE":
            assert not table.view.get("finale") and table.view["seat"] == seat
            return "CONTINUE"
        seen.append(seat)
        if table.view["phase"] != "HANDOFF":
            break
        assert set(table.view) == {"revision", "seat", "phase"}
        table.handoffs += 1
        replay(table.step("REVEAL"))
    assert table.view["finale"]["stage"] == "CLOSED"
    assert table.view["finale"]["signed"] == seen
    record(finaleVoice=voice())
    return "CLOSED"
