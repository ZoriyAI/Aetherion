"""Synthetic object/route simulation, separate from Pilot and its production state.
No scripted scenes. A capability, a reachable provider and stock unlock a route.
"""
from collections import deque
from lab import save, parallel
from evaluate import MODEL

GOALS = [
    ("кузнец", "обслужить заказы после пожара", "горн", "приезжая мастерская", "ученик"),
    ("фельдшер", "лечить пострадавших после шторма", "бинты", "госпиталь", "сельская община"),
    ("штурман", "вывести корабль после поломки", "компас", "порт", "обсерватория"),
    ("агроном", "восстановить урожай", "семена", "питомник", "хранилище"),
    ("архивист", "восстановить записи после затопления", "чернила", "мастерская", "автор рукописи"),
    ("механик", "дать свет подземному городу", "генератор", "рудник", "ремонтное депо"),
]
# Local integer node keys. Graph is private. Text labels only render surviving candidates.
EDGES = [(0, 1), (1, 2), (0, 3), (3, 4), (4, 2)]
PLACES = ["дом", "мост", "площадь", "лес", "мельница"]


def paths(edges, start):
    routes, queue = {start: [start]}, deque([start])
    while queue:
        u = queue.popleft()
        for a, b in edges:
            if u not in (a, b):
                continue
            v = b if a == u else a
            if v not in routes:
                routes[v] = routes[u] + [v]
                queue.append(v)
    return routes


def world(index, variant):
    actor, need, kind, seller, friend = GOALS[index]
    return dict(actor=actor, need=need, kind=kind, at=0, coins=2, owned=[], time=0, history=[],
                edges=list(EDGES) if variant == "open" else list(EDGES[2:]),
                sources=[dict(id=21, holder=seller, node=2, price=2, available=variant != "gone"),
                         dict(id=22, holder=friend, node=4, price=0, available=variant != "empty"),
                         dict(id=23, holder="герой, отказавшийся от участия", node=0, price=0, available=True)],
                excluded=[23], known=[21, 22, 23])


def candidates(w):
    result = {}
    routes = paths(w["edges"], w["at"])
    for src in w["sources"]:
        dest, item = src["node"], src["id"]
        if item in w["excluded"] or item not in w["known"] or not src["available"]:
            continue
        if dest not in routes or src["price"] > w["coins"] or w["owned"]:
            continue
        path = routes[dest]
        # Intention is to approach a provider; world advances by one edge only.
        verb = "получить" if len(path) == 1 else "двигаться к источнику"
        label = (f"{verb}: {w['kind']}, источник — {src['holder']}. "
                 f"До получения {len(path)} такт(а), цена {src['price']}.")
        result["k" + str(item)] = (label, path[1] if len(path) > 1 else dest, item)
    result["idle"] = ("Оставить всё как есть на этот такт", w["at"], None)
    return result


def advance(w, picked, revision):
    if revision != w["time"] or picked not in candidates(w):
        raise ValueError("stale or unavailable")
    _, dest, item = candidates(w)[picked]
    if dest != w["at"]:
        w["at"] = dest
    elif item is not None:
        src = next(s for s in w["sources"] if item == s["id"])
        src["available"] = False
        w["coins"] -= src["price"]
        w["owned"].append(item)
    w["history"].append(picked)
    w["time"] += 1


def navigate(session, w, tag, policy):
    trace = []
    for tick in range(6):
        if w["owned"]:
            break
        candidates_now = candidates(w)
        options = {k: facts[0] for k, facts in candidates_now.items()}
        key = "idle"
        if len(options) > 1:
            state = (f"{w['actor']}, цель — {w['need']}. Нужен ресурс: {w['kind']}. "
                     f"До срока {6-tick} тактов, денег {w['coins']}. Последние планы {w['history'][-2:]}.")
            if policy == "urgent":
                state += " Каждый такт промедления опасен. Приоритет — скорость, при равенстве экономь."
            else:
                state += " Важно сберечь деньги на зиму. Успей в срок, предпочитай бесплатную помощь."
            q = dict(type="choice", criteria=options, instructions="Какой доступный план лучше для самостоятельной цели жителя?")
            data = dict(model=MODEL, state=state, questions={"pick": q})
            key = session.query(f"{tag}/{tick}", data)["pick"]["choice"]
        start = w["at"]
        advance(w, key, tick)
        trace.append(dict(tick=tick, options=options, choice=key, start=start, end=w["at"],
                          coins=w["coins"], owned=list(w["owned"])))
    return trace


def play(session, i, variant, policy):
    w = world(i, variant)
    trace = navigate(session, w, f"actor/{i}/{variant}/{policy}", policy)
    return dict(i=i, variant=variant, policy=policy, trace=trace, owned=w["owned"], ticks=w["time"])


def run(session):
    jobs = [(i, v, p) for i in range(6) for v in ("open", "broken", "gone") for p in ("urgent", "frugal")]
    rows = parallel(lambda task: play(session, *task), jobs)
    save(session, "followthrough", rows)
    for v in ("open", "broken", "gone"):
        for p in ("urgent", "frugal"):
            rs = [r for r in rows if r["variant"] == v and r["policy"] == p]
            print(v, p, [(r["owned"], r["ticks"]) for r in rs])
