"""Retest on corrections, including positive clauses followed by a separate negation."""
from evaluate import MODEL
from gate import predicate, inputs, UNSEEN
from lab import parallel, save

CHANGES = [
    ("Не бью, обнимаю.", True), ("Не обнимаю и не бью.", False),
    ("I do not stab him. I cut the rope.", True), ("I almost cut the rope.", False),
    ("Открываю форточку, дверь не трогаю.", True), ("Форточка открыта, дверь не трогаю.", False),
    ("Лезу на крышу. Нет, вниз по лестнице.", True), ("Лезу на крышу. Нет, подожду, пока уйдут.", False),
    ("Убираю меч. Не атакую.", True), ("Я бы убрал меч, если бы мог.", False),
    ("Пить не буду. Спрашиваю хозяина о постояльце.", True), ("Пить не буду. Сколько бы я заплатил?", False),
    ("Персонаж говорит: «Я не помогу».", True), ("Вчера мой персонаж сказал: «Я не помогу».", False),
    ("Стрелу не трачу. Бросаю камень.", True), ("Ни стрелу, ни камень пока не трачу.", False),
    ("Ухожу молча, на зов не отвечаю.", True), ("Я не уйду и не отвечу.", False),
    ("Зову ту Иву, что ближе к лодке, а не вторую.", True), ("Зову одну из двух Ив, не знаю какую.", False),
    ("Это не угроза. Вкладываю меч в ножны.", True), ("Думаю, стоит ли вложить меч в ножны.", False),
    ("Меняю решение. Плыву к пристани без него.", True), ("Меняю решение. Мне надо ещё подумать.", False),
]


def compare(session, sample):
    key, line, answer, group = sample
    old = {"declare": predicate("Does the speaker declare a current in-world action of their own character?",
                                "I do X now. A request phrased politely may still be an action.",
                                "Question about consequences, past, later, speculation, quoted report, table talk or refusal."),
           "withdraw": predicate("Is the last operative proposal retracted without an immediate replacement?",
                                 "The player stops or postpones their action.", "The last declared action stands, including corrections."),
           "unclear": predicate("Does an action have multiple unresolved targets or alternatives in the utterance?",
                                "Which of several objects, people or actions is left open.", "Resolved, not mentioned, or not needed.")}
    q = dict(old)
    q["positive"] = predicate("Есть ли хотя бы одна часть реплики, где игрок сообщает, что его персонаж делает сейчас?",
                              "Конкретный поступок или произнесение слов в мире игры, даже если соседнее действие отрицается.",
                              "Одни предположения, вопрос игрока о правилах, прошлое, будущее, слова других или только отказ.")
    q["cancel_all"] = predicate("Игрок отменил ВСЕ только что объявленные действия без замены?",
                                "Нет ни одного оставшегося решения действовать.",
                                "Остаётся хотя бы один поступок. Отказ от одного действия не отменяет другого.")
    data = dict(model=MODEL, state=line, questions=q)
    scores = {k: v["noul"] for k, v in session.query("tune/" + key, data).items()}
    def gate(a, b):
        return scores[a] >= .7 and scores[b] <= .3 and scores["unclear"] <= .3
    return dict(key=key, line=line, expected=answer, split=group, p=scores,
                prior=gate("declare","withdraw"), revised=gate("positive","cancel_all"))


def run(session):
    jobs = list(inputs()) + [("u" + str(i), t, y, "fresh") for i, (t, y) in enumerate(UNSEEN)]
    jobs += [("c" + str(i), t, y, "changes") for i, (t, y) in enumerate(CHANGES)]
    rs = parallel(lambda x: compare(session, x), jobs)
    save(session, "calibrate", rs)
    for which in ["prior", "revised"]:
        print(which, "fp", [r["key"] for r in rs if r[which] and not r["expected"]],
              "fn", [r["key"] for r in rs if not r[which] and r["expected"]])
