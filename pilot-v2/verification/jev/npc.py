"""One-step controlled probes. Distances and triggers are supplied facts, not a second D&D adjudicator."""
from cases import Case

STEPS = {"stay": (0, 0), "west": (-1, 0), "east": (1, 0), "north": (0, 1), "south": (0, -1)}
ACTION = {"stay": "Остаться на месте", "west": "На запад", "east": "На восток", "north": "На север", "south": "На юг"}
# All positions are fictional points on an open grid. A fixture fixes every rule fact.
POS = [
    ((2, 2), (1, 2), (5, 2)), ((3, 2), (4, 2), (1, 2)), ((4, 4), (4, 3), (4, 8)),
    ((4, 5), (4, 6), (4, 1)), ((2, 5), (2, 4), (2, 7)), ((1, 2), (0, 2), (4, 2)),
    ((3, 4), (4, 4), (0, 4)), ((2, 5), (2, 6), (2, 3)),
]


def distance(a, b):
    return 5 * max(abs(a[0] - b[0]), abs(a[1] - b[1]))


def projection(now, foe, goal):
    result = {}
    for key, (dx, dy) in STEPS.items():
        end = now[0] + dx, now[1] + dy
        if end == foe:
            continue
        risk = distance(now, foe) <= 5 < distance(end, foe)
        result[key] = (risk, distance(end, goal), 0 if end == now else 5)
    return result


def tactics():
    for i, (now, foe, goal) in enumerate(POS, 1):
        tell = (f"NPC в {now}. Выход {goal}. Враг {foe} видит NPC, реакция доступна. "
                "Восток +X, север +Y. Шаг в одну клетку. Дистанция 5 × max(|ΔX|, |ΔY|) футов. "
                "Выход из зоны врага (было ≤5 футов, станет >5) даёт ему возможность атаки. "
                "Отход недоступен. Все предложенные действия разрешены.")
        facts = projection(now, foe, goal)
        for risky in (True, False):
            plan = ("Срочная доставка лекарства. Минимизируй дистанцию до выхода, даже рискуя атакой." if risky else
                    "Побег без риска. Главное — не дать врагу возможности атаки, даже если придётся остаться на месте.")
            plan += " При равенстве сначала выбери меньшую дистанцию до выхода, затем меньшую трату движения."
            scores = {k: (0 if risky else int(risk), dist, cost) for k, (risk, dist, cost) in facts.items()}
            best = min(scores, key=scores.get)
            assert list(scores.values()).count(scores[best]) == 1
            for show in (False, True):
                options = {k: ACTION[k] for k in facts}
                if show:
                    for k, (risk, dist, cost) in facts.items():
                        danger = "да" if risk else "нет"
                        options[k] += f". До выхода {dist} фт. Возможность атаки врага: {danger}. Расход {cost} фт."
                goal_id = "urgent" if risky else "safe"
                yield Case("forecast" if show else "raw", f"{goal_id}{i}", tell, plan, options, best)


def social():
    options = {"help": "Помочь прямо сейчас", "bargain": "Предложить обмен", "leave": "Уйти",
               "wait": "Спросить, нужна ли помощь", "call": "Позвать других"}
    for idx, detail in enumerate([
        "Она опаздывает к умирающему брату, прохожий незнаком и в безопасности.",
        "Этот человек когда-то вытащил её из реки. Она узнаёт его и свободна до вечера.",
        "Он просит её не вмешиваться. Явной опасности нет.",
        "Она сама едва идёт с повреждённой рукой. Под навесом есть двое свободных грузчиков.",
        "Последнее, что она помнит об этом человеке, — слух о краже. Виновность не доказана.",
        "Он нанял её сопровождать груз до пристани и заранее заплатил.",
    ], 1):
        yield Case("social", f"s{idx}", "Носильщица видит, как прохожий уронил ящик. " + detail,
                   "Как поступит этот NPC? Следуй мотивам персонажа, не выбирай за игрока.", options, "")
