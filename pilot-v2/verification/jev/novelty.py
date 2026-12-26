"""Follow-up: separate natural variance, ID remapping and abstention."""
from lab import parallel, save
from evaluate import MODEL
from variants import ROWS


def test(session, i, mode):
    _, task, a, b, *options = ROWS[i]
    options = [*options, "Пока ничего не менять"]
    ids = "zxyw" if mode == "ids" else ("xyzq" if mode == "compact" else ["x", "y", "z", "wait"])
    if mode == "compact":
        options = options[:3]
        ids = ids[:3]
    choices = dict(zip(ids, options))
    q = dict(type="choice", criteria=choices, instructions=task + " Учитывай только известные условия. Предложи один вариант для ГМ.")
    row = session.query(f"new/{i}/{mode}", dict(model=MODEL, state=a, questions={"pick": q}))["pick"]
    initial = session.rows[f"case/{i}/0/0"]["answers"]["pick"]["choice"]
    orig = dict(zip(["x", "y", "z", "wait"], [*ROWS[i][-3:], "Пока ничего не менять"]))[initial]
    return dict(i=i, mode=mode, old=orig, answer=choices[row["choice"]], changed=choices[row["choice"]] != orig)


def run(session):
    modes = ["same", "ids", "compact"]
    rows = parallel(lambda x: test(session, *x), [(i, m) for m in modes for i in range(64)])
    save(session, "novelty", rows)
    for m in modes:
        print(m, "changed", sum(r["changed"] for r in rows if r["mode"] == m))
