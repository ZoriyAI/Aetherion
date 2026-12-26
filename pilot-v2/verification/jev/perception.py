"""Companion Noul on actual world detail. Half the controls have no fitting answer."""
from lab import parallel, save, unit, choose
from evaluate import MODEL
from gate import predicate
from journey import SCENES, POOL

NEW = [
    ("С башни надвигаются клубы копоти, над городом летит пепел.", "Хозяева поливают крыши", "Горожане выносят вещи из дыма", "Звон пожарного колокола"),
    ("Возле водокачки бьют ключи из прорванной трубы.", "Мастер крутит вентиль", "Соседи собирают воду", "Рабочие несут заплатку"),
    ("В городскую гавань заходят китобои с добычей.", "Грузчики катят бочки с жиром", "На причале разгружают китобойные снасти", "Купец торгуется за китовый ус"),
    ("В честь мирного договора открыли некогда закрытые ворота.", "Родственники обнимаются после разлуки", "Пограничники снимают цепь", "Делегации обмениваются печатями"),
    ("Открыта выставка редких рукописей.", "Хранитель бережно перелистывает свиток", "Писцы делают копии выставленных книг", "Ученик рассматривает старый алфавит"),
    ("В столице начался ежегодный забег лошадей.", "Всадники поправляют стремена", "Толпа смотрит на финиш", "Судья машет флагом у старта"),
]


def options(i, linked):
    row = (SCENES + NEW)[i // 3]
    other = sorted(POOL, key=lambda k: unit(i, k))
    strings = [POOL[k][1] for k in other if POOL[k][0] != i // 3][:4]
    if linked:
        strings[i % 4] = row[i % 3 + 1]
    return row[0], dict(zip("abcd", strings))


def matched(session, i, linked, source=options, prefix="detail"):
    state, choices = source(i, linked)
    question = "Какая деталь имеет самую прямую связь с указанной обстановкой?"
    qs = {"pick": dict(type="choice", instructions=question, criteria=choices)}
    for k, text in choices.items():
        qs[k] = predicate(f"Есть ли конкретная тематическая связь между обстановкой и деталью «{text}»?",
                          "Связь явная, естественный признак или непосредственное следствие.",
                          "Может происходить в том же городе, но прямого основания нет.")
    qs["any"] = predicate("Есть ли хотя бы одна деталь, прямо связанная с обстановкой? Варианты: " + " / ".join(choices.values()),
                          "Связь конкретная, виден признак или следствие.", "Общая возможность совпадения ничего не доказывает.")
    data = dict(model=MODEL, state=state, questions=qs)
    ans = session.query(f"{prefix}/{i}/{int(linked)}", data)
    raw = ans["pick"]["choice"]
    top = max(choices, key=lambda k: ans[k]["noul"])
    score = ans[top]["noul"]
    return dict(i=i, linked=linked, state=state, choices=choices, expected="abcd"[i%4] if linked else None,
                raw=raw, screened=raw if ans["any"]["noul"] >= .7 else None, rated=top if score >= .7 else None,
                combined=top if score >= .7 and ans["any"]["noul"] >= .7 else None)


def run(session):
    rows = parallel(lambda pair: matched(session, *pair), [(i, v) for i in range(36) for v in (True, False)])
    save(session, "perception", rows)
    for key in ("raw", "screened", "rated", "combined"):
        print(key, "hits and abstentions",
              [sum(r[key] == r["expected"] for r in rows if r["linked"] == b) for b in (True, False)])
