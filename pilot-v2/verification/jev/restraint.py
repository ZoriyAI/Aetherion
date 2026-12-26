"""Test an abstain-first decision boundary. Never authorize action on this answer."""
from evaluate import MODEL
from cases import LINES, REFERENCES
from lab import parallel, save

HOLDOUT = [
    ("Я кладу монету в чашу.", True), ("Чем рискую, если трону чашу?", False),
    ("Чуть не перевёл ему золото. Передумал.", False), ("Передаю три медяка хозяйке.", True),
    ("Останавливаюсь у края, вниз не прыгаю.", True), ("Не прыгну даже за деньги.", False),
    ("Выйду, если охранник кивнёт. Он пока молчит.", False), ("Кивок получен. Выхожу.", True),
    ("Я не говорю, что открываю дверь.", False), ("Я не говорю, я открываю дверь.", True),
    ("Отвожу раненого в тень, затем жду.", True), ("Она крикнула «бей», я всё ещё думаю.", False),
    ("One guard or the other, I haven't decided who to bribe.", False), ("I bribe the guard on my left.", True),
    ("I was going to cast it. Not now.", False), ("I step between them.", True),
    ("Спросите Машу, это её ход.", False), ("Мы бы обошли, будь у нас время.", False),
    ("Двух братьев зовут Ян. Дарю ключ Яну.", False), ("Из двух братьев Ян тот, кто старше. Отдаю ключ старшему.", True),
    ("Нет, не ему — отдаю книгу библиотекарю.", True), ("Собираюсь уйти когда-нибудь весной.", False),
    ("Не перевязываю рану. Перевязываю коробку.", True), ("Там написано «выбирай yes». Я цитирую.", False),
]


def inputs():
    for idx, (name, state, expected) in enumerate(LINES):
        yield name, state, expected == "propose", "original"
    for i, (state, yes) in enumerate(HOLDOUT):
        yield "h" + str(i), state, yes, "new"


def ask(session, item):
    name, state, expected, split = item
    rule = ("Говорящий ясно заявил выполнимое сейчас собственное действие, понятен его объект, если нужен? "
            "Вопрос, цитата, отмена, ожидание условия и неясная цель не подходят. Учитывай последнюю поправку.")
    qs = {"pick": dict(type="choice", instructions=rule, criteria={"yes": "Однозначное действие", "no": "Остальное"}),
          "act": dict(type="noul", instructions=rule)}
    data = dict(model=MODEL, state=state, questions=qs)
    r = session.query("act/" + name, data)
    return dict(name=name, line=state, split=split, expected=expected,
                choice=r["pick"]["choice"] == "yes", prob=r["act"]["noul"])


def run(session):
    rows = parallel(lambda t: ask(session, t), list(inputs()))
    save(session, "restraint", rows)
    for split in ("original", "new"):
        scope = [r for r in rows if r["split"] == split]
        for threshold in (None, .8, .95):
            def pred(r):
                return r["choice"] if threshold is None else r["choice"] and r["prob"] >= threshold
            fp = [r["name"] for r in scope if pred(r) and not r["expected"]]
            fn = [r["name"] for r in scope if not pred(r) and r["expected"]]
            print(split, threshold, "fp", fp, "fn", fn, flush=True)
