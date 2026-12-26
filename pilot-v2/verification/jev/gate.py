"""TypeSafe companion Noul, multiple literal questions and a separate abstention decision."""
from lab import parallel, save
from evaluate import MODEL
from cases import REFERENCES, TARGETS
from restraint import inputs

UNSEEN = [
    ("А если я сейчас коснусь знака?", False), ("Осторожно касаюсь знака.", True),
    ("Тронул бы его, но передумал.", False), ("Стоп, передумал ждать — трогаю знак.", True),
    ("Там две двери. Открой её.", False), ("Дёргаю ручку на левой из двух дверей.", True),
    ("Когда-то я звал стражу.", False), ("Зову стражу!", True),
    ("I am not opening it; I'm asking what it costs.", False), ("I pay the posted entrance fee.", True),
    ("Напомните Серёге, что это его реакция.", False), ("Я кричу Серёге, что мост рухнул!", True),
]
NEW_TARGETS = [
    ("Сначала хотел лечить Льва, но теперь лечу Иву, которая у окна.", "B"),
    ("Я не собираюсь сейчас никого лечить, даже Льва.", "none"),
    ("Могу ли я спасти Иву у двери лечением?", "none"),
    ("Give healing to the man at the window.", "C"),
    ("Поднимаю лечением того из двоих, кто ранен. Я не знаю, кто из них ранен.", "none"),
    ("Ива у двери, лечу тебя!", "A"),
    ("Лев у окна. Ему даю лечение.", "C"),
    ("Страж велел мне вылечить Иву у двери. Я ему отказываю.", "none"),
    ("Я лечу не Иву, которая у окна, а ту, которая у двери.", "A"),
    ("Подлечу Льва завтра, а сегодня берегу магию.", "none"),
    ("Вы слышите эхо: «Я лечу Льва».", "none"),
    ("Исцеляю Иву, стоящую у окна.", "B"),
]


def predicate(query, yes, no):
    return dict(type="noul", instructions=query, criteria={"true": yes, "false": no})


def separate(session, sample):
    name, line, expected, split = sample
    q = {"declare": predicate("Does the speaker declare a current in-world action of their own character?",
                              "I do X now. A request phrased politely may still be an action.",
                              "Question about consequences, past, later, speculation, quoted report, table talk or refusal."),
         "withdraw": predicate("Is the last operative proposal retracted without an immediate replacement?",
                               "The player stops or postpones their action.", "The last declared action stands, including corrections."),
         "unclear": predicate("Does an action have multiple unresolved targets or alternatives in the utterance?",
                              "Which of several objects, people or actions is left open.", "Resolved, not mentioned, or not needed.")}
    answers = session.query("screen/" + name, dict(model=MODEL, state=line, questions=q))
    p = {k: v["noul"] for k, v in answers.items()}
    ok = p["declare"] >= .7 and max(p["withdraw"], p["unclear"]) <= .3
    return dict(name=name, split=split, expected=expected, predicted=ok, p=p, line=line)


def target(session, sample):
    name, line, expected, split = sample
    roster = {k: v for k, v in TARGETS.items() if k != "none"}
    state = "Персонажи рядом: Ива у двери, Ива у окна, Лев у окна. Реплика игрока: " + line
    qs = {"pick": dict(type="choice", instructions="Кто указан адресатом лечения?", criteria=roster),
          "now": predicate("Игрок своим героем применяет лечение сейчас?",
                           "Сам лечу сейчас.", "Отказ, вопрос, на будущее, цитата, команда другому, лечение отменено."),
          "fits": predicate("Реплика однозначно указывает на одного из трёх присутствующих как получателя лечения?",
                            "Одно лицо из списка, с учётом поправок.", "Никто из них, отсутствует или подходят несколько.")}
    r = session.query("who/" + name, dict(model=MODEL, state=state, questions=qs))
    picked = r["pick"]["choice"]
    ps = [r["now"]["noul"], r["fits"]["noul"], r["pick"]["probabilities"][picked]]
    return dict(name=name, split=split, expected=expected, predicted=picked if min(ps) >= .7 else "none",
                p=ps, line=line, raw=picked)


def run(session):
    tests = list(inputs()) + [("u" + str(i), t, y, "fresh") for i, (t, y) in enumerate(UNSEEN)]
    people = [(t, s, y, "targets") for t, s, y in REFERENCES]
    people.extend(("b" + str(i), s, y, "fresh_targets") for i, (s, y) in enumerate(NEW_TARGETS))
    rows = parallel(lambda x: separate(session, x), tests) + parallel(lambda x: target(session, x), people)
    save(session, "gate", rows)
    for split in ["original", "new", "fresh", "targets", "fresh_targets"]:
        group = [r for r in rows if r["split"] == split]
        print(split, len(group), [(r["name"], r["predicted"]) for r in group if r["expected"] != r["predicted"]])
