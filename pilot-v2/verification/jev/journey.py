"""Repeated decisions in one port. Topic labels are withheld from Jev."""
from lab import parallel, save, unit, choose
from evaluate import MODEL

SCENES = [
    ("Река вышла из берегов, нижние улицы затоплены.", "Подмыло настил", "Лодочник предлагает переправу", "Семья сушит тюки на крыше"),
    ("Сегодня ярмарка пряностей, на площади толпа.", "Купец ищет весовщика", "Жонглёр собирает зрителей", "Пахнет корицей у палаток"),
    ("В городе голодная зима. Лёд сковал каналы.", "У печки делят похлёбку", "Слышен треск льда", "За хворост спорят соседи"),
    ("Отряд городской стражи ищет беглых контрабандистов.", "Проверяют клейма на мешках", "На стене свежий розыскной лист", "Патруль сверяет приметы"),
    ("Сезон гнездования морских птиц на складах.", "Чайки пикируют у крыш", "Перья забили водосток", "Птенец пищит на балке"),
    ("Горожане готовят праздник речных огней. Вечером процессия.", "Подмастерье несёт гирлянды", "Хор репетирует у лестницы", "Мастер собирает фонарики"),
]
POOL = {f"v{(i * 7 + 5) % 18:02d}": (i // 3, SCENES[i // 3][1 + i % 3]) for i in range(18)}
WORLDS = [(i, (i + 3) % 6) for i in range(6)]
TICKS = 24


def offered(history, method):
    keys = sorted(POOL)
    if method == "rotating":
        keys = [k for k in keys if k not in history[-2:]]
    return {k: POOL[k][1] for k in keys}


def draw(session, method, wid, tick, history, theme, options):
    seed = f"port/{wid}/{tick}"
    u = unit(seed, "draw")
    if method == "uniform":
        return choose(dict.fromkeys(options, 1), u)
    state = "Обычный день в портовом городе. Сейчас: " + SCENES[theme][0]
    state += " Последние наблюдения по порядку, самое новое в конце: "
    state += " | ".join(POOL[k][1] for k in history[-3:]) or "пусто"
    question = "Выбери наиболее уместную деталь городской жизни с учётом текущего положения. Игрок ничего не обязан делать."
    data = {"model": MODEL, "state": state, "questions": {"pick": {
        "type": "choice", "instructions": question, "criteria": options}}}
    pick = session.query(f"port/{method}/{wid}/{tick}", data)["pick"]
    if method in ("top", "rotating"):
        return pick["choice"]
    if method == "mixed":
        weights = {k: .8 * pick["probabilities"][k] + .2 / len(options) for k in options}
        return choose(weights, u)
    raise ValueError(method)


def path(session, method, wid, topics):
    history, rows = [], []
    for tick in range(TICKS):
        topic = topics[tick // (TICKS // 2)]
        # Chance gate is local. No draw or request for a quiet turn.
        if unit(f"port/{wid}/{tick}", "gate") >= .55:
            rows.append(dict(tick=tick, event=None))
            continue
        options = offered(history, method)
        event = draw(session, method, wid, tick, history, topic, options)
        rows.append(dict(tick=tick, event=event, relevant=POOL[event][0] == topic,
                         repeat=event in history[-2:], subject=topic))
        history.append(event)
    return dict(world=wid, method=method, rows=rows)


def report(paths):
    for method in sorted(set(p["method"] for p in paths)):
        matched = [p for p in paths if p["method"] == method]
        events = [r for p in matched for r in p["rows"] if r["event"]]
        unique = [len({r["event"] for r in p["rows"] if r["event"]}) for p in matched]
        print(method, len(events), "theme", sum(r["relevant"] for r in events),
              "repeat", sum(r["repeat"] for r in events), "unique", unique, flush=True)


def exercise(session, methods, name):
    jobs = [(m, w, s) for m in methods for w, s in enumerate(WORLDS)]
    paths = parallel(lambda job: path(session, *job), jobs)
    save(session, name, paths)
    report(paths)


def run(session):
    exercise(session, ["uniform", "top", "mixed"], "journey")
