"""Open choices. Observe sensitivity to context, wording and order without a fictitious right answer."""
from pathlib import Path
from lab import parallel, save
from evaluate import MODEL

ROWS = [line.split("|") for line in Path(__file__).with_name("situations.txt").read_text().splitlines()]
assert len(ROWS) == 64 and all(len(r) == 7 for r in ROWS)


def ask(session, i, side, order):
    domain, task, a, b, first, second, third = ROWS[i]
    state = (a, b)[side]
    options = dict(x=first, y=second, z=third, wait="Пока ничего не менять")
    if order:
        options = dict(reversed(list(options.items())))
    q = {"type": "choice", "criteria": options, "instructions": task + " Учитывай только известные условия. Предложи один вариант для ГМ."}
    tag = f"case/{i}/{side}/{order}"
    r = session.query(tag, {"model": MODEL, "state": state, "questions": {"pick": q}})["pick"]
    return dict(case=i, domain=domain, context=state, task=task, side=side, order=order,
                options=options, selected=options[r["choice"]], confidence=r["confidence"])


def run(session):
    jobs = [(i, side, order) for i in range(len(ROWS)) for side, order in ((0, 0), (1, 0), (0, 1))]
    rows = parallel(lambda j: ask(session, *j), jobs)
    save(session, "variants", rows)
    groups = list(zip(rows[0::3], rows[1::3], rows[2::3]))
    for col in (1, 2):
        same = [i for i, g in enumerate(groups) if g[0]["selected"] == g[col]["selected"]]
        print("same", col, len(same), "first", same[:10])
    print("wait", sum(r["selected"] == "Пока ничего не менять" for r in rows))
